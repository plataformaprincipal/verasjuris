import { AsaasCommerce, AsaasPaymentProvider } from "@verasjuris/ai";
import {
  lawyerProfiles,
  marketplaceEngagements,
  marketplaceServiceCategories,
  partnerPayoutAccounts,
  organizationCommercialGrants,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { CSRF_HEADER } from "@verasjuris/security";
import { createMalwareScanner, LocalPrivateStorageProvider } from "@verasjuris/storage";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { fakeAsaas, type Json } from "./asaas.fixtures.js";
import { call, registerVerified, setMarketplace } from "./test-helpers.js";

const TOKEN = "token-de-teste-com-mais-de-32-letras";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
type Person = { cookie: string; id: string };

describe("marketplace entre contas diferentes", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  const { state, fetchImpl } = fakeAsaas();
  const options = { apiKey: "$aact_hmlg_x", environment: "sandbox" as const, webhookToken: TOKEN };
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let storageRoot: string;
  let client: Person;
  let lawyer: Person;
  let stranger: Person;
  let admin: Person;
  let categoryId: string;
  let openCategoryId: string;
  let serviceId: string;
  let events = 0;

  const as = async (
    who: Person,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: Json,
    expected?: number,
  ): Promise<Json> => {
    const res = await call(app, method, `/v1${path}`, body, who.cookie);
    if (expected) expect(res.statusCode, `${path}: ${res.body}`).toBe(expected);
    else expect(res.statusCode, `${path}: ${res.body}`).toBeLessThan(300);
    return res.json<Json>();
  };
  const upload = async (who: Person, data: Buffer, name = "foto.png") => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/media",
      headers: {
        [CSRF_HEADER]: "1",
        cookie: `vj_session=${who.cookie}`,
        "content-type": "multipart/form-data; boundary=xx",
      },
      payload: Buffer.concat([
        Buffer.from(
          `--xx\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        data,
        Buffer.from("\r\n--xx--\r\n"),
      ]),
    });
    return { status: res.statusCode, id: res.json<Json>().media?.id as string };
  };
  const media = async (who: Person | null, id: string) =>
    (await call(app, "GET", `/v1/media/${id}`, undefined, who?.cookie)).statusCode;
  const confirmLast = async () => {
    const charge = [...state.payments.values()].at(-1)!;
    events += 1;
    const res = await app.inject({
      method: "POST",
      url: "/v1/webhooks/payments/asaas",
      headers: { "asaas-access-token": TOKEN, "content-type": "application/json" },
      payload: {
        id: `evt_${events}`,
        event: "PAYMENT_RECEIVED",
        payment: { ...charge, status: "RECEIVED", netValue: Number(charge.value) - 1.99 },
      },
    });
    expect(res.statusCode, res.body).toBe(200);
  };
  const hire = async (amountCents: number) => {
    await as(client, "POST", "/marketplace/quotes", {
      serviceId,
      title: "Contrato de aluguel",
      description: "Preciso de um contrato de aluguel residencial simples.",
    });
    const { items } = await as(lawyer, "GET", "/marketplace/opportunities");
    await as(lawyer, "POST", `/marketplace/quotes/${items[0].id}/proposals`, {
      amountCents,
      message: "Inclui uma revisão do texto.",
      days: 5,
    });
    const mine = await as(client, "GET", "/marketplace/quotes");
    return as(client, "POST", `/marketplace/proposals/${mine.items[0].proposals[0].id}/accept`, {});
  };
  const pay = async (id: string) => {
    const order = await as(client, "POST", `/marketplace/orders/${id}/pay`, {
      paymentMethod: "pix",
      acceptPolicy: true,
      payerDocument: "529.982.247-25",
    });
    await confirmLast();
    return order;
  };

  beforeAll(async () => {
    storageRoot = await mkdtemp(join(tmpdir(), "vj-pedidos-"));
    database = await started;
    await seedReferenceData(database.db);
    await setMarketplace(database.db, { mode: "catalog", legal: true });
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
      storage: new LocalPrivateStorageProvider(storageRoot),
      malwareScanner: createMalwareScanner(),
      paymentProvider: new AsaasPaymentProvider({ ...options, fetchImpl }),
      asaas: new AsaasCommerce({ ...options, fetchImpl, wait: async () => {} }),
    });
    const person = async (name: string): Promise<Person> => {
      const cookie = await registerVerified(app, email, {
        displayName: `${name} Silva`,
        email: `${name.toLowerCase()}@exemplo.com`,
      });
      const session = await call(app, "GET", "/v1/auth/session", undefined, cookie);
      return { cookie, id: session.json<Json>().account.user.id };
    };
    client = await person("Clara");
    lawyer = await person("Lauro");
    stranger = await person("Estela");
    admin = await person("Adela");
    await database.db.insert(platformStaff).values({
      userId: admin.id,
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
    await database.db.insert(lawyerProfiles).values({
      userId: lawyer.id,
      professionalName: "Lauro Silva",
      oabNumber: "123",
      oabUf: "PB",
      oabVerificationStatus: "verified",
      marketplaceEnabled: true,
      marketplaceStatus: "active",
    });
    const overview = await as(admin, "GET", "/platform/marketplace");
    categoryId = overview.categories[0].id;
    await as(admin, "POST", "/platform/marketplace/categories", {
      name: "Planilhas e modelos",
      regulated: false,
    });
    openCategoryId = (await database.db.query.marketplaceServiceCategories.findFirst({
      where: eq(marketplaceServiceCategories.key, "planilhas_e_modelos"),
    }))!.id;
    const org = (await as(lawyer, "GET", "/auth/session")).account.memberships[0].organizationId;
    const create = async (body: Json) =>
      (await as(lawyer, "POST", `/organizations/${org}/marketplace/services`, body)).service;
    serviceId = (
      await create({
        categoryId,
        title: "Contrato de aluguel",
        description: "Contrato residencial com uma revisão.",
        pricingModel: "fixed",
        basePriceCents: 30_000,
        city: "João Pessoa",
        state: "PB",
      })
    ).id;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await database.close();
    await rm(storageRoot, { recursive: true, force: true });
  });

  it("não anuncia honorário e não vende enquanto as vendas estão fechadas", async () => {
    const catalog = (await call(app, "GET", "/v1/marketplace/public/catalog")).json<Json>();
    expect(catalog.items[0]).toMatchObject({ priceHidden: true, basePriceCents: null });
    const offer = (await call(app, "GET", `/v1/marketplace/offers/${serviceId}`)).json<Json>();
    expect(offer).toMatchObject({ priceCents: null, canBuyNow: false });
    const order = await hire(30_000);
    const refused = await call(
      app,
      "POST",
      `/v1/marketplace/orders/${order.id}/pay`,
      { paymentMethod: "pix", acceptPolicy: true, payerDocument: "529.982.247-25" },
      client.cookie,
    );
    expect(refused.statusCode, refused.body).toBe(409);
    expect(state.payments.size).toBe(0);
    await as(client, "POST", `/marketplace/orders/${order.id}/actions`, {
      action: "cancel",
      reason: "Mudei de ideia",
    });
    await as(admin, "POST", "/platform/finance/check", { connectWebhook: true });
    await as(admin, "POST", "/platform/finance/sales", { open: true, confirm: true });
  });

  it("orçamento, pagamento, entrega, conclusão e repasse, com sigilo", async () => {
    const order = await hire(30_000);
    expect(order).toMatchObject({ role: "client", status: "pending_payment", amountCents: 30_000 });
    await as(stranger, "GET", `/marketplace/orders/${order.id}`, undefined, 404);
    expect((await pay(order.id)).payment).toMatchObject({ pixCode: "00020126PIX" });
    expect((await as(client, "GET", `/marketplace/orders/${order.id}`)).status).toBe("active");

    // Conversa entre cliente e profissional: ninguém mais lê, nem a administração.
    const thread = await as(client, "POST", `/inbox/orders/${order.id}`, {});
    const photo = await upload(client, PNG);
    expect(photo.status).toBe(201);
    await as(client, "POST", `/inbox/threads/${thread.thread.id}/messages`, {
      body: "Segue o documento sigiloso.",
      mediaIds: [photo.id],
    });
    expect((await as(lawyer, "GET", "/inbox")).unread).toBe(1);
    const read = await as(lawyer, "GET", `/inbox/threads/${thread.thread.id}`);
    expect(read.items[0].attachments).toHaveLength(1);
    for (const outsider of [stranger, admin]) {
      await as(outsider, "GET", `/inbox/threads/${thread.thread.id}`, undefined, 404);
      expect(await media(outsider, photo.id)).toBe(404);
    }
    expect(await media(null, photo.id)).toBe(404);
    expect(await media(lawyer, photo.id)).toBe(200);
    await as(admin, "GET", `/platform/support/${thread.thread.id}`, undefined, 404);
    const mail = JSON.stringify(email);
    expect(mail).not.toContain("documento sigiloso");

    const file = await upload(lawyer, Buffer.from("%PDF-1.4 contrato"), "contrato.pdf");
    await as(lawyer, "POST", `/marketplace/orders/${order.id}/actions`, {
      action: "deliver",
      description: "Contrato pronto.",
      mediaIds: [file.id],
    });
    expect(await media(client, file.id)).toBe(200);
    await as(client, "POST", `/marketplace/orders/${order.id}/actions`, {
      action: "revise",
      reason: "Falta o nome do fiador.",
    });
    await as(lawyer, "POST", `/marketplace/orders/${order.id}/actions`, {
      action: "deliver",
      description: "Com fiador.",
      mediaIds: [],
    });
    let money = await as(lawyer, "GET", "/partner/money");
    expect(money).toMatchObject({ heldCents: 29_801, availableCents: 0 });
    await as(client, "POST", `/marketplace/orders/${order.id}/actions`, { action: "accept" });
    await as(client, "POST", `/marketplace/orders/${order.id}/actions`, {
      action: "review",
      rating: 5,
      comment: "Ótimo",
    });
    money = await as(lawyer, "GET", "/partner/money");
    expect(money).toMatchObject({ heldCents: 0, availableCents: 29_801 });
    expect(money.items[0]).toMatchObject({ grossCents: 30_000, feeCents: 199, commissionCents: 0 });

    await as(lawyer, "PUT", "/partner/money/account", {
      holderName: "Lauro Silva",
      pixKeyType: "email",
      pixKey: "lauro@exemplo.com",
    });
    const [saved] = await database.db.select().from(partnerPayoutAccounts);
    expect(JSON.stringify(saved)).not.toContain("lauro@exemplo.com");
    const pix = await as(
      admin,
      "POST",
      `/platform/marketplace/money/accounts/${lawyer.id}/reveal`,
      {},
    );
    expect(pix.pixKey).toBe("lauro@exemplo.com");
    await as(lawyer, "GET", "/platform/marketplace/money", undefined, 403);
    const payout = {
      partnerUserId: lawyer.id,
      earningIds: [money.items[0].id],
      reference: "E2E-123",
      paidAt: "2026-12-24",
      confirm: true,
    };
    const after = await as(admin, "POST", "/platform/marketplace/money/payouts", payout);
    expect(after.payouts[0]).toMatchObject({ amountCents: 29_801, reference: "E2E-123" });
    await as(admin, "POST", "/platform/marketplace/money/payouts", payout, 409);
    expect((await as(lawyer, "GET", "/partner/money")).paidCents).toBe(29_801);
  });

  it("disputa segura o repasse e a decisão devolve o dinheiro", async () => {
    const order = await hire(20_000);
    await pay(order.id);
    await as(client, "POST", `/marketplace/orders/${order.id}/actions`, {
      action: "dispute",
      reason: "O profissional não respondeu em duas semanas.",
    });
    expect((await as(lawyer, "GET", "/partner/money")).disputedCents).toBeGreaterThan(0);
    const { disputes } = await as(admin, "GET", "/platform/marketplace");
    await as(admin, "POST", `/platform/marketplace/disputes/${disputes[0].id}/decide`, {
      outcome: "client",
      resolution: "Sem entrega no prazo, devolvemos o valor inteiro.",
      confirm: true,
    });
    expect(state.refunds).toHaveLength(1);
    expect((await as(client, "GET", `/marketplace/orders/${order.id}`)).status).toBe("cancelled");
    expect(await as(lawyer, "GET", "/partner/money")).toMatchObject({
      disputedCents: 0,
      availableCents: 0,
    });
  });

  it("produto digital: cupom, compra direta e arquivo só para quem pagou", async () => {
    const org = (await as(lawyer, "GET", "/auth/session")).account.memberships[0].organizationId;
    const file = await upload(lawyer, Buffer.from("%PDF-1.4 planilha"), "modelo.pdf");
    const { service } = await as(lawyer, "POST", `/organizations/${org}/marketplace/services`, {
      categoryId: openCategoryId,
      title: "Modelo de controle",
      kind: "product",
      pricingModel: "fixed",
      basePriceCents: 10_000,
      fileMediaId: file.id,
    });
    await as(admin, "POST", "/platform/marketplace/coupons", { code: "natal10", percent: 10 });
    const buyer = (await as(client, "GET", "/auth/session")).account.memberships[0].organizationId;
    const cart = `/organizations/${buyer}/marketplace/cart`;
    await as(
      client,
      "POST",
      `${cart}/items`,
      { professionalServiceId: serviceId, quantity: 1 },
      409,
    );
    await as(client, "POST", `${cart}/items`, { professionalServiceId: service.id, quantity: 1 });
    expect(await media(client, file.id)).toBe(404);
    const bought = await as(client, "POST", `${cart}/checkout`, {
      paymentMethod: "pix",
      acceptTerms: true,
      couponCode: "NATAL10",
      idempotencyKey: "compra-natal-1",
    });
    expect(JSON.stringify(bought)).toContain("9000");
    await confirmLast();
    expect(await media(client, file.id)).toBe(200);
    expect(await media(stranger, file.id)).toBe(404);
    const orders = await as(client, "GET", "/marketplace/orders");
    expect(orders.items[0]).toMatchObject({ status: "delivered", amountCents: 9_000 });
  });

  it("entrega sem resposta é aceita depois do prazo", async () => {
    const { autoAcceptDeliveries } = await import("./modules/marketplace/orders.js");
    expect(await autoAcceptDeliveries(database.db)).toBe(0);
    await database.db
      .update(marketplaceEngagements)
      .set({ updatedAt: new Date(Date.now() - 8 * 86_400_000) })
      .where(eq(marketplaceEngagements.status, "delivered"));
    expect(await autoAcceptDeliveries(database.db)).toBe(1);
  });

  it("atendimento: cliente e parceiro em canais próprios, com fila no Admin", async () => {
    const opened = await as(client, "POST", "/inbox/support", {
      audience: "client",
      subject: "Dúvida no pagamento",
      body: "O Pix não apareceu.",
    });
    await as(lawyer, "POST", "/inbox/support", {
      audience: "partner",
      subject: "Repasse",
      body: "Quando recebo?",
    });
    await as(client, "GET", "/platform/support", undefined, 403);
    const queue = await as(admin, "GET", "/platform/support?audience=client");
    expect(queue.items).toHaveLength(1);
    await as(admin, "POST", `/platform/support/${opened.thread.id}/messages`, {
      body: "Resolvido.",
    });
    const read = await as(client, "GET", `/inbox/threads/${opened.thread.id}`);
    expect(read.thread.status).toBe("waiting_user");
    expect(read.items[1]).toMatchObject({ fromTeam: true, author: "Atendimento VerasJuris" });
    await as(lawyer, "GET", `/inbox/threads/${opened.thread.id}`, undefined, 404);
    expect(
      (await as(client, "POST", `/inbox/threads/${opened.thread.id}/close`, {})).thread.status,
    ).toBe("closed");
  });

  it("arquivo disfarçado é recusado", async () => {
    expect((await upload(client, Buffer.from([0, 1, 2, 3, 0, 0]), "foto.png")).status).toBe(400);
  });

  it("destaque pago: só com assinatura, fora da advocacia, no topo e com etiqueta", async () => {
    const org = (await as(lawyer, "GET", "/auth/session")).account.memberships[0].organizationId;
    const create = async (title: string) =>
      (
        await as(lawyer, "POST", `/organizations/${org}/marketplace/services`, {
          categoryId: openCategoryId,
          title,
          description: "Modelo de planilha para controle.",
          pricingModel: "quote_required",
        })
      ).service.id as string;
    const old = await create("Planilha antiga");
    await create("Planilha nova");
    const search = async () =>
      (await call(app, "GET", "/v1/marketplace/public/catalog?limit=20")).json<Json>().items;
    expect((await search())[0].id).not.toBe(old);
    const put = (id: string, on: boolean, expected?: number) =>
      as(lawyer, "PUT", `/marketplace/seller/sponsored/${id}`, { on }, expected);
    await put(old, true, 402);
    await as(lawyer, "GET", "/marketplace/seller/performance", undefined, 402);
    await database.db.insert(organizationCommercialGrants).values(
      (
        [
          ["marketplace.pro", "boolean", 1],
          ["marketplace.sponsored", "count", 1],
          ["support.priority", "boolean", 1],
        ] as const
      ).map(([featureKey, limitType, limitValue]) => ({
        organizationId: org,
        skuCode: "ADDON_MARKETPLACE_PRO",
        featureKey,
        limitType,
        limitValue,
        status: "active",
        active: true,
      })),
    );
    await put(serviceId, true, 409);
    await as(stranger, "PUT", `/marketplace/seller/sponsored/${old}`, { on: true }, 404);
    await put(old, true);
    expect((await search())[0]).toMatchObject({ id: old, sponsored: true });

    // Visita do próprio anunciante não conta.
    await as(client, "GET", `/marketplace/offers/${old}`);
    await as(lawyer, "GET", `/marketplace/offers/${old}`);
    const report = await as(lawyer, "GET", "/marketplace/seller/performance");
    expect(report.items.find((i: Json) => i.id === old)).toMatchObject({ views: 1, quotes: 0 });

    // Pedido aberto na área avisa quem assina.
    await as(client, "POST", "/marketplace/quotes", {
      categoryId: openCategoryId,
      title: "Planilha de honorários",
      description: "Preciso de uma planilha para controlar honorários.",
    });
    const notes = await database.db.query.notifications.findMany();
    expect(notes.some((n) => n.userId === lawyer.id && n.title === "Pedido novo na sua área")).toBe(
      true,
    );

    // Suporte Premium entra na frente e avisa a equipe por e-mail.
    const open = { audience: "client", subject: "Dúvida de uso", body: "Como convido alguém?" };
    expect((await as(stranger, "POST", "/inbox/support", open)).thread.priority).toBe("normal");
    expect((await as(lawyer, "POST", "/inbox/support", open)).thread.priority).toBe("high");
    expect(
      email.outbox.filter((m) => m.subject.startsWith("Atendimento prioritário")),
    ).toHaveLength(1);
    // Assinatura vencida: some do topo.
    await database.db.update(organizationCommercialGrants).set({ active: false });
    expect((await search()).find((i: Json) => i.id === old).sponsored).toBe(false);
  });
});
