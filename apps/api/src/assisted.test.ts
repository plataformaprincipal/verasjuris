import { CSRF_HEADER, SESSION_COOKIE } from "@verasjuris/security";
import {
  assistedDeadlines,
  assistedRequests,
  notifications,
  partnerCases,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { LocalPrivateStorageProvider } from "@verasjuris/storage";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { notifyAssistedDeadlines } from "./modules/assisted/service.js";
import { call, registerVerified, setMarketplace } from "./test-helpers.js";

// biome-ignore lint/suspicious/noExplicitAny: respostas heterogêneas nos testes.
type Json = Record<string, any>;

describe("Assistido, consultas e parceiros", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let client: string;
  let lawyer: string;
  let lawyerId: string;
  let rival: string;
  let orgId: string;
  let requestId: string;
  let caseId: string;
  const base = (suffix: string) => `/v1/organizations/${orgId}/assisted${suffix}`;
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    await setMarketplace(database.db, { mode: "catalog", legal: true });
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://localhost:3000",
      isProduction: false,
      email,
      storage: new LocalPrivateStorageProvider(join(tmpdir(), `vj-assistido-${Date.now()}`)),
      appEncryptionKey: "chave-de-teste",
    });
    const register = async (address: string, displayName: string) => {
      const session = await registerVerified(app, email, { displayName, email: address });
      const me = await call(app, "GET", "/v1/auth/session", undefined, session);
      return { session, id: me.json<Json>().account.user.id as string };
    };
    const main = await register("maria@exemplo.com", "Maria Silva");
    client = main.session;
    ({ session: lawyer, id: lawyerId } = await register("adv@exemplo.com", "Carlos Lima"));
    ({ session: rival } = await register("rival@exemplo.com", "Rita Dias"));
    const org = await call(app, "POST", "/v1/organizations", { name: "Espaço Maria" }, client);
    orgId = org.json<Json>().organization.id;
    await database.db
      .insert(platformStaff)
      .values({ userId: main.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("prepara o pedido do INSS com respostas cifradas", async () => {
    const guides = await call(app, "GET", base("/guides"), undefined, client);
    expect(guides.json<Json>().items).toHaveLength(44);
    const created = await call(
      app,
      "POST",
      base("/requests"),
      { guideKey: "inss", serviceKey: "incapacidade", actingAs: "self" },
      client,
    );
    expect(created.statusCode, created.body).toBe(201);
    requestId = created.json<Json>().request.id;
    const answers = { nome: "Maria Silva", atividade: "costureira", dias: "60" };
    const saved = await call(
      app,
      "PATCH",
      base(`/requests/${requestId}`),
      { answers, documents: [{ key: "atestado", done: true, documentId: null }] },
      client,
    );
    expect(saved.json<Json>().request, saved.body).toMatchObject({ answers, status: "preparing" });
    const [row] = await database.db.select().from(assistedRequests);
    expect(JSON.stringify(row)).not.toContain("costureira");
    const outsider = await call(app, "GET", base(`/requests/${requestId}`), undefined, lawyer);
    expect([403, 404]).toContain(outsider.statusCode);
  });

  it("registra protocolo, prazos, exigência e avisa antes de vencer", async () => {
    const file = (protocolDate: string) =>
      call(
        app,
        "POST",
        base(`/requests/${requestId}/protocol`),
        { protocolNumber: "123456789", protocolDate },
        client,
      );
    expect((await file(day(5))).statusCode).toBe(400);
    const filed = await file(day(0));
    expect(filed.json<Json>().request, filed.body).toMatchObject({
      status: "filed",
      deadlines: [{ actor: "agency", label: "Tempo médio de resposta do INSS" }],
    });
    expect((await file(day(0))).statusCode).toBe(409);

    const required = await call(
      app,
      "POST",
      base(`/requests/${requestId}/requirements`),
      { description: "Enviar atestado legível", receivedOn: day(-28), dueOn: day(2) },
      client,
    );
    expect(required.json<Json>().request.status, required.body).toBe("requirement");
    expect(await notifyAssistedDeadlines(database.db)).toBe(1);
    expect(await notifyAssistedDeadlines(database.db)).toBe(0);
    const [notice] = await database.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, "assisted.deadline"));
    expect(notice!.title).toContain("vence em 2 dia(s)");
    const pending = required
      .json<Json>()
      .request.deadlines.find((item: Json) => item.actor === "party");
    const done = await call(
      app,
      "POST",
      base(`/requests/${requestId}/deadlines/${pending.id}/done`),
      {},
      client,
    );
    expect(done.json<Json>().request.status).toBe("filed");
    expect(
      (await call(app, "DELETE", base(`/requests/${requestId}`), undefined, client)).statusCode,
    ).toBe(409);
  });

  it("conta dias corridos e úteis a partir da notificação", async () => {
    const created = await call(
      app,
      "POST",
      base("/requests"),
      { guideKey: "crps", serviceKey: "recurso_ordinario", actingAs: "self" },
      client,
    );
    const { id } = created.json<Json>().request;
    const res = await call(
      app,
      "POST",
      base(`/requests/${id}/requirements`),
      { description: "Apresentar o recurso", receivedOn: "2026-11-03", days: 30 },
      client,
    );
    // 03/12/2026 é quinta-feira útil.
    expect(res.json<Json>().request, res.body).toMatchObject({
      status: "preparing",
      deadlines: [{ dueOn: "2026-12-03" }],
    });
    const removed = await call(app, "DELETE", base(`/requests/${id}`), undefined, client);
    expect(removed.statusCode).toBe(200);
    expect(await database.db.$count(assistedDeadlines, eq(assistedDeadlines.requestId, id))).toBe(
      0,
    );
  });

  it("parceiro só entra aprovado, com inscrição conferida", async () => {
    const application = {
      professionalName: "Carlos Lima",
      oabNumber: "12.345",
      oabState: "PB",
      areas: ["Previdenciário"],
      states: ["PB"],
      available: true,
    };
    for (const session of [lawyer, rival]) {
      const res = await call(app, "PUT", "/v1/partner", application, session);
      expect(res.json<Json>().partner, res.body).toMatchObject({
        status: "pending",
        oabNumber: "12345",
      });
    }
    const list = await call(app, "GET", "/v1/platform/partners", undefined, client);
    const items = list.json<Json>().items as Json[];
    expect(items).toHaveLength(2);
    const review = (userId: string, body: Json, session = client) =>
      call(app, "POST", `/v1/platform/partners/${userId}/review`, body, session);
    expect((await review(lawyerId, { action: "approve" })).statusCode).toBe(400);
    expect(
      (await review(lawyerId, { action: "approve", checkedAtCna: true }, lawyer)).statusCode,
    ).toBe(403);
    for (const item of items) {
      const ok = await review(item.userId, { action: "approve", checkedAtCna: true });
      expect(ok.json(), ok.body).toEqual({ status: "approved" });
    }
  });

  it("mostra só o resumo antes do aceite e abre o caso a um único advogado", async () => {
    const ask = (consent: boolean) =>
      call(
        app,
        "POST",
        base(`/requests/${requestId}/lawyer`),
        {
          area: "Previdenciário",
          state: "PB",
          summary: "Auxílio negado e preciso de ajuda com o recurso.",
          shareDocuments: true,
          consent,
        },
        client,
      );
    expect((await ask(false)).statusCode).toBe(400);
    const opened = await ask(true);
    expect(opened.json(), opened.body).toMatchObject({ invited: 2 });
    caseId = opened.json<Json>().caseId;
    expect((await ask(true)).statusCode).toBe(409);

    const panel = await call(app, "GET", "/v1/partner", undefined, lawyer);
    expect(panel.json<Json>().invitations).toHaveLength(1);
    expect(panel.body).not.toContain("Maria Silva");
    expect(panel.body).not.toContain("costureira");
    const early = await call(app, "GET", `/v1/partner/cases/${caseId}`, undefined, lawyer);
    expect(early.statusCode).toBe(404);

    const accept = (session: string) =>
      call(app, "POST", `/v1/partner/cases/${caseId}/accept`, {}, session);
    const results = await Promise.all([accept(lawyer), accept(rival)]);
    expect(results.map((item) => item.statusCode).sort()).toEqual([200, 409]);
    const winner = results.find((item) => item.statusCode === 200)!;
    expect(winner.json<Json>().case).toMatchObject({
      client: { name: "Maria Silva", email: "maria@exemplo.com" },
      answers: { atividade: "costureira" },
    });
    const loser = results[0] === winner ? rival : lawyer;
    const blocked = await call(app, "GET", `/v1/partner/cases/${caseId}`, undefined, loser);
    expect(blocked.statusCode).toBe(404);
    const seen = await call(app, "GET", base(`/requests/${requestId}`), undefined, client);
    expect(seen.json<Json>().request.lawyer).toMatchObject({
      status: "accepted",
      lawyer: { oabNumber: "12345", oabState: "PB" },
    });
  });

  it("honorário nunca tem comissão; mensalidade só liga com validação jurídica", async () => {
    const [row] = await database.db.select().from(partnerCases);
    expect(row).toMatchObject({ commissionBps: 0 });
    const winner = row!.partnerUserId === lawyerId ? lawyer : rival;
    const closed = await call(
      app,
      "POST",
      `/v1/partner/cases/${caseId}/close`,
      { feeCents: 100_000 },
      winner,
    );
    expect(closed.json(), closed.body).toEqual({ closed: true, commissionCents: 0 });
    expect(
      (await call(app, "GET", `/v1/partner/cases/${caseId}`, undefined, winner)).statusCode,
    ).toBe(404);

    const program = (body: Json) => call(app, "PUT", "/v1/platform/partners/program", body, client);
    const on = { mode: "monthly", monthlyCents: 12_990 };
    expect((await program({ ...on, mode: "commission" })).statusCode).toBe(400);
    expect((await program(on)).statusCode).toBe(400);
    const saved = await program({
      ...on,
      legalReviewer: "Dra. Teste, OAB/PB 1",
      legalReviewConfirmed: true,
    });
    expect(saved.json<Json>().program, saved.body).toMatchObject({ mode: "monthly" });
    const reopened = await call(
      app,
      "POST",
      base(`/requests/${requestId}/lawyer`),
      {
        area: "Previdenciário",
        state: "PB",
        summary: "Preciso de outro advogado para continuar o caso.",
        shareDocuments: false,
        consent: true,
      },
      client,
    );
    const { caseId: second } = reopened.json<Json>();
    const taken = await call(app, "POST", `/v1/partner/cases/${second}/accept`, {}, lawyer);
    expect(taken.json<Json>().case).toMatchObject({ answers: null, documents: [] });
    const paid = await call(
      app,
      "POST",
      `/v1/partner/cases/${second}/close`,
      { feeCents: 100_000 },
      lawyer,
    );
    expect(paid.json()).toEqual({ closed: true, commissionCents: 0 });
  });

  it("cliente retira o acesso do advogado quando quiser", async () => {
    const ask = await call(
      app,
      "POST",
      base(`/requests/${requestId}/lawyer`),
      {
        area: "Previdenciário",
        state: "PB",
        summary: "Terceira tentativa de encontrar um advogado.",
        shareDocuments: true,
        consent: true,
      },
      client,
    );
    const { caseId: third } = ask.json<Json>();
    await call(app, "POST", `/v1/partner/cases/${third}/accept`, {}, lawyer);
    const cancelled = await call(app, "POST", base(`/lawyer-cases/${third}/cancel`), {}, client);
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect(
      (await call(app, "GET", `/v1/partner/cases/${third}`, undefined, lawyer)).statusCode,
    ).toBe(404);
  });

  it("advogado autorizado dá entrada e devolve o protocolo ao cliente", async () => {
    const created = await call(
      app,
      "POST",
      base("/requests"),
      { guideKey: "inss", serviceKey: "aposentadoria", actingAs: "self" },
      client,
    );
    const { id } = created.json<Json>().request;
    const ask = (extra: Json) =>
      call(
        app,
        "POST",
        base(`/requests/${id}/lawyer`),
        {
          area: "Previdenciário",
          state: "PB",
          summary: "Quero me aposentar e prefiro que o advogado envie.",
          shareDocuments: true,
          consent: true,
          ...extra,
        },
        client,
      );
    expect((await ask({ authorizeFiling: true, shareDocuments: false })).statusCode).toBe(400);
    const file = (caseId: string, session: string, protocolDate = day(0)) => {
      const field = (name: string, value: string) =>
        `--vj\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
      return app.inject({
        method: "POST",
        url: `/v1/partner/cases/${caseId}/protocol`,
        headers: {
          cookie: `${SESSION_COOKIE}=${session}`,
          [CSRF_HEADER]: "1",
          "content-type": "multipart/form-data; boundary=vj",
        },
        payload: [
          field("protocolNumber", "987654321"),
          field("protocolDate", protocolDate),
          '--vj\r\nContent-Disposition: form-data; name="file"; filename="recibo.pdf"\r\n',
          "Content-Type: application/pdf\r\n\r\n%PDF-1.4\n%%EOF\r\n--vj--\r\n",
        ].join(""),
      });
    };

    // Sem autorização para dar entrada, o advogado só acompanha.
    const { caseId: first } = (await ask({})).json<Json>();
    await call(app, "POST", `/v1/partner/cases/${first}/accept`, {}, lawyer);
    expect((await file(first, lawyer)).statusCode).toBe(403);
    await call(app, "POST", base(`/lawyer-cases/${first}/cancel`), {}, client);

    const { caseId: second } = (await ask({ authorizeFiling: true })).json<Json>();
    await call(app, "POST", `/v1/partner/cases/${second}/accept`, {}, lawyer);
    expect((await file(second, rival)).statusCode).toBe(404);
    expect((await file(second, lawyer, day(5))).statusCode).toBe(400);
    const filed = await file(second, lawyer);
    expect(filed.statusCode, filed.body).toBe(200);
    expect((await file(second, lawyer)).statusCode).toBe(409);
    const seen = (await call(app, "GET", base(`/requests/${id}`), undefined, client)).json<Json>();
    expect(seen.request).toMatchObject({
      status: "filed",
      protocolNumber: "987654321",
      receiptDocumentId: expect.any(String),
      lawyer: { mayFile: true },
    });
    const told = await database.db
      .select()
      .from(notifications)
      .where(eq(notifications.title, "Seu pedido foi protocolado"));
    expect(told).toHaveLength(1);
  });

  it("Admin edita e pausa roteiro sem programar", async () => {
    const list = await call(app, "GET", "/v1/platform/assisted/guides", undefined, client);
    const { guide } = (list.json<Json>().items as Json[]).find((i) => i.guide.key === "ans")!;
    const save = (body: Json, session = client) =>
      call(app, "PUT", "/v1/platform/assisted/guides/ans", body, session);
    expect((await save({ active: true, guide }, lawyer)).statusCode).toBe(403);
    expect((await save({ active: true, guide: { ...guide, services: [] } })).statusCode).toBe(400);
    const edited = { ...guide, notices: ["Aviso novo do Admin."] };
    expect((await save({ active: true, guide: edited })).statusCode).toBe(200);
    const shown = await call(app, "GET", base("/guides"), undefined, client);
    expect(shown.body).toContain("Aviso novo do Admin.");
    await save({ active: false });
    const paused = await call(app, "GET", base("/guides"), undefined, client);
    expect(paused.json<Json>().items).toHaveLength(43);
    const restored = await call(
      app,
      "DELETE",
      "/v1/platform/assisted/guides/ans",
      undefined,
      client,
    );
    expect(restored.json<Json>().item).toMatchObject({ active: true, edited: false });
  });

  it("guarda a consulta feita no site oficial", async () => {
    const saved = await call(
      app,
      "POST",
      base("/lookups"),
      { sourceKey: "stf", term: "Tema 1102", resultUrl: "https://portal.stf.jus.br/x" },
      client,
    );
    expect(saved.statusCode, saved.body).toBe(201);
    const unsafe = await call(
      app,
      "POST",
      base("/lookups"),
      { sourceKey: "stf", term: "x y", resultUrl: "javascript:alert(1)" },
      client,
    );
    expect(unsafe.statusCode).toBe(400);
    const list = await call(app, "GET", base("/lookups"), undefined, client);
    expect(list.json<Json>().sources).toHaveLength(30);
    expect(list.json<Json>().items).toMatchObject([{ term: "Tema 1102" }]);
  });
});
