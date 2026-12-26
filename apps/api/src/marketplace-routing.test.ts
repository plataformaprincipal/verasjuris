import {
  marketplacePartners,
  marketplaceRoutings,
  marketplaceServiceCategories,
  partnerAccounts,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Json } from "./asaas.fixtures.js";
import { advanceRoutings } from "./modules/marketplace/routing.js";
import { call, registerVerified } from "./test-helpers.js";

type Person = { cookie: string; id: string };

describe("marketplace centralizado", () => {
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let client: Person;
  let ana: Person;
  let bia: Person;
  let admin: Person;
  let translation: string;
  let opinion: string;

  const as = async (
    who: Person,
    method: "GET" | "POST" | "PUT",
    path: string,
    body?: Json,
    expected = 0,
  ): Promise<Json> => {
    const res = await call(app, method, `/v1${path}`, body, who.cookie);
    if (expected) expect(res.statusCode, `${path}: ${res.body}`).toBe(expected);
    else expect(res.statusCode, `${path}: ${res.body}`).toBeLessThan(300);
    return res.json<Json>();
  };
  const ask = (categoryId: string, extra: Json = {}, expected = 201) =>
    as(
      client,
      "POST",
      "/marketplace/quotes",
      {
        categoryId,
        title: "Traduzir um contrato",
        description: "Contrato de trabalho em inglês, preciso em português.",
        ...extra,
      },
      expected,
    );
  const partner = (name: string, extra: Json = {}) => ({
    kind: "service",
    name,
    profession: "Tradutora",
    categoryIds: [translation],
    states: [],
    remote: true,
    capacity: 5,
    ...extra,
  });
  const offers = async (who: Person) => (await as(who, "GET", "/marketplace/desk")).offers;

  beforeAll(async () => {
    database = await createTestDatabase();
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
    });
    const person = async (name: string): Promise<Person> => {
      const cookie = await registerVerified(app, email, {
        displayName: `${name} Silva`,
        email: `${name.toLowerCase()}@exemplo.com`,
      });
      const session = await call(app, "GET", "/v1/auth/session", undefined, cookie);
      return { cookie, id: session.json<Json>().account.user.id };
    };
    [client, ana, bia, admin] = [
      await person("Clara"),
      await person("Ana"),
      await person("Bia"),
      await person("Adela"),
    ];
    await database.db
      .insert(platformStaff)
      .values({ userId: admin.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
    await as(client, "GET", "/marketplace/public/categories");
    const byKey = async (key: string) =>
      (await database.db.query.marketplaceServiceCategories.findFirst({
        where: eq(marketplaceServiceCategories.key, key),
      }))!.id;
    translation = await byKey("traducao");
    opinion = await byKey("parecer");
  }, 60_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("não há vitrine, perfil nem proposta avulsa", async () => {
    for (const path of ["public/catalog", "catalog", "professionals", "seller"]) {
      await as(client, "GET", `/marketplace/${path}`, undefined, 404);
    }
  });

  it("advocacia fica desligada até haver responsável jurídico", async () => {
    await ask(opinion, {}, 409);
    const settings = (await as(admin, "GET", "/platform/marketplace/routing")).settings;
    expect(settings).toMatchObject({ mode: "central", legal: false });
    await as(
      admin,
      "PUT",
      "/platform/marketplace/routing/settings",
      { ...settings, legal: true },
      400,
    );
    await as(ana, "PUT", "/marketplace/desk", partner("Ana", { categoryIds: [opinion] }), 400);
    await as(ana, "PUT", "/marketplace/desk", partner("Ana", { kind: "legal" }), 400);
    await as(
      ana,
      "PUT",
      "/marketplace/desk",
      partner("Ana", { kind: "legal", areaKeys: ["familia"] }),
      409,
    );
  });

  it("sem parceiro avisa o cliente e a equipe; aprovado, recebe na próxima rodada", async () => {
    const mine = await ask(translation, {
      answers: [{ question: "Quantas páginas?", answer: "Doze" }],
    });
    expect(mine.items[0]).toMatchObject({ routing: "no_partner" });
    expect(mine.items[0].protocol).toMatch(/^VJ-\d{4}-[0-9A-F]{8}$/);
    expect(mine.items[0].description).toContain("Doze");

    const desk = await as(ana, "PUT", "/marketplace/desk", partner("Ana Tradutora"));
    expect(desk.partner.status).toBe("pending");
    expect((await advanceRoutings({ db: database.db })).moved).toBe(0);
    await as(
      client,
      "POST",
      `/platform/marketplace/routing/partners/${ana.id}/review`,
      { action: "approve" },
      403,
    );
    await as(admin, "POST", `/platform/marketplace/routing/partners/${ana.id}/review`, {
      action: "approve",
    });
    expect((await advanceRoutings({ db: database.db })).moved).toBe(1);
    expect(await offers(ana)).toHaveLength(1);
  });

  it("recusa e prazo vencido passam ao próximo; aceite leva à proposta e ao contrato", async () => {
    await as(bia, "PUT", "/marketplace/desk", partner("Bia Tradutora"));
    await as(admin, "POST", `/platform/marketplace/routing/partners/${bia.id}/review`, {
      action: "approve",
    });
    const [first] = await offers(ana);
    // Quem não recebeu não responde nem envia proposta.
    await as(bia, "POST", `/marketplace/desk/offers/${first.id}/accept`, {}, 409);
    await as(ana, "POST", `/marketplace/desk/offers/${first.id}/decline`, { reason: "Sem agenda" });
    expect(await offers(ana)).toHaveLength(0);
    const [second] = await offers(bia);
    await database.db
      .update(marketplaceRoutings)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(marketplaceRoutings.id, second.id));
    await as(bia, "POST", `/marketplace/desk/offers/${second.id}/accept`, {}, 409);
    const round = await advanceRoutings({ db: database.db });
    expect(round).toMatchObject({ expired: 1, moved: 0 });

    // A equipe encaminha à mão e vê o histórico, sem o relato do cliente.
    const board = await as(admin, "GET", "/platform/marketplace/routing");
    const request = board.requests[0];
    expect(request.routingStatus).toBe("no_partner");
    expect(request.history.map((item: Json) => item.status)).toEqual(["declined", "expired"]);
    expect(JSON.stringify(board)).not.toContain("Contrato de trabalho em inglês");
    await as(admin, "POST", `/platform/marketplace/routing/requests/${request.id}/assign`, {
      partnerUserId: ana.id,
    });
    const quote = { amountCents: 20_000, message: "Tradução com uma revisão." };
    await as(ana, "POST", `/marketplace/quotes/${request.id}/proposals`, quote, 404);
    const [third] = await offers(ana);
    await as(ana, "POST", `/marketplace/desk/offers/${third.id}/accept`, {});
    expect((await as(ana, "GET", "/marketplace/opportunities")).items).toHaveLength(1);
    expect((await as(bia, "GET", "/marketplace/opportunities")).items).toHaveLength(0);
    await as(bia, "POST", `/marketplace/quotes/${request.id}/proposals`, quote, 404);
    await as(ana, "POST", `/marketplace/quotes/${request.id}/proposals`, quote, 201);
    const mine = (await as(client, "GET", "/marketplace/quotes")).items[0];
    expect(mine.proposals[0]).toMatchObject({
      professional: "Ana Tradutora",
      registration: "Tradutora",
    });
    const order = await as(
      client,
      "POST",
      `/marketplace/proposals/${mine.proposals[0].id}/accept`,
      {},
      201,
    );
    expect(order).toMatchObject({ role: "client", status: "pending_payment" });
  });

  it("capacidade, disponibilidade e bloqueio redistribuem", async () => {
    await as(ana, "PUT", "/marketplace/desk", partner("Ana Tradutora", { available: false }));
    await as(bia, "PUT", "/marketplace/desk", partner("Bia Tradutora", { capacity: 1 }));
    expect((await ask(translation)).items[0].routing).toBe("offered");
    expect((await ask(translation)).items[0].routing).toBe("no_partner");
    await as(ana, "PUT", "/marketplace/desk", partner("Ana Tradutora"));
    await as(admin, "POST", `/platform/marketplace/routing/partners/${bia.id}/review`, {
      action: "suspend",
      notes: "Reclamações repetidas",
    });
    expect(await offers(bia)).toHaveLength(0);
    await advanceRoutings({ db: database.db });
    expect(await offers(ana)).toHaveLength(2);
    await as(bia, "PUT", "/marketplace/desk", partner("Bia Tradutora"), 403);
  });

  it("com responsável jurídico, advocacia só vai a advogado com OAB conferida", async () => {
    const { settings } = await as(admin, "GET", "/platform/marketplace/routing");
    await as(admin, "PUT", "/platform/marketplace/routing/settings", {
      ...settings,
      legal: true,
      legalReviewer: "Dra. Teste, OAB/PB 1",
    });
    await ask(opinion, {}, 400);
    const asked = await ask(opinion, { areaKey: "familia" });
    expect(asked.items[0]).toMatchObject({ routing: "no_partner", area: "Família" });
    await database.db.insert(partnerAccounts).values({
      userId: bia.id,
      professionalName: "Bia Silva",
      areas: ["Cível"],
      states: ["PB"],
      oabNumber: "123",
      oabState: "PB",
      status: "approved",
    } as never);
    await database.db.delete(marketplacePartners).where(eq(marketplacePartners.userId, bia.id));
    const desk = await as(
      bia,
      "PUT",
      "/marketplace/desk",
      partner("Bia Silva", {
        kind: "legal",
        profession: "Advogada",
        categoryIds: [opinion],
        areaKeys: ["tributario"],
      }),
    );
    expect(desk.partner).toMatchObject({ status: "approved", registration: "OAB/PB 123" });
    // Caso de família não vai a quem só atua em tributário, nem pela mão do Admin.
    await advanceRoutings({ db: database.db });
    expect(await offers(bia)).toHaveLength(0);
    const board = await as(admin, "GET", "/platform/marketplace/routing");
    const waiting = board.requests.find((item: Json) => item.areaKey === "familia");
    await as(
      admin,
      "POST",
      `/platform/marketplace/routing/requests/${waiting.id}/assign`,
      { partnerUserId: bia.id },
      409,
    );
    await as(
      bia,
      "PUT",
      "/marketplace/desk",
      partner("Bia Silva", {
        kind: "legal",
        profession: "Advogada",
        categoryIds: [opinion],
        areaKeys: ["tributario", "familia"],
      }),
    );
    await advanceRoutings({ db: database.db });
    expect((await offers(bia))[0]).toMatchObject({ area: "Família" });
  });
});
