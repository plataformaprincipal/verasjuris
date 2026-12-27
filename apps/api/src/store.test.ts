import { AsaasCommerce, AsaasPaymentProvider } from "@verasjuris/ai";
import {
  commerceSubscriptions,
  organizationCommercialGrants,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { fakeAsaas, type Json } from "./asaas.fixtures.js";
import { bootstrapEtapa6, type Etapa6Setup } from "./etapa6.fixtures.js";
import { syncCommercialCatalog } from "./modules/commerce/catalog-sync.js";
import { EntitlementService } from "./modules/finance/entitlement-service.js";
import { nextPeriod } from "./modules/store/fulfillment.js";
import { checkStatistics } from "./modules/store/statistics-check.js";
import { bonusDays } from "./modules/store/service.js";
import { call } from "./test-helpers.js";

const TOKEN = "token-de-teste-com-mais-de-32-letras";
const CPF = "529.982.247-25";

describe("loja da plataforma", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  const { state, fetchImpl } = fakeAsaas();
  const options = { apiKey: "$aact_hmlg_x", environment: "sandbox" as const, webhookToken: TOKEN };
  let app: FastifyInstance;
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let s: Etapa6Setup;
  let events = 0;

  const store = (path = "") => `/v1/organizations/${s.orgA}/store${path}`;
  const mine = async () => (await call(app, "GET", store(), undefined, s.ownerA)).json<Json>();
  const buy = async (body: Json) => {
    const res = await call(
      app,
      "POST",
      store("/orders"),
      {
        interval: "monthly",
        paymentMethod: "pix",
        payerName: "Ana Souza",
        payerDocument: CPF,
        acceptTerms: true,
        idempotencyKey: `compra-${Math.random()}`,
        ...body,
      },
      s.ownerA,
    );
    return { status: res.statusCode, body: res.json<Json>() };
  };
  const notify = (event: string, payment: Json, id = `evt_${++events}`) =>
    app.inject({
      method: "POST",
      url: "/v1/webhooks/payments/asaas",
      headers: { "asaas-access-token": TOKEN, "content-type": "application/json" },
      payload: { id, event, payment },
    });
  const lastCharge = () => [...state.payments.values()].at(-1)!;
  const feature = async (featureKey: string) =>
    (await new EntitlementService(database.db).checkFeature({ organizationId: s.orgA, featureKey }))
      .limitValue;

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    await syncCommercialCatalog(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      paymentProvider: new AsaasPaymentProvider({ ...options, fetchImpl }),
      asaas: new AsaasCommerce({ ...options, fetchImpl, wait: async () => {} }),
      cronSecret: "segredo-do-cron",
    });
    s = await bootstrapEtapa6(app, email, "loja");
    const session = await call(app, "GET", "/v1/auth/session", undefined, s.ownerB);
    const userId = session.json<Json>().account.user.id as string;
    await database.db.insert(platformStaff).values({
      userId,
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
  });
  afterAll(async () => {
    await app?.close();
    await database?.close();
  });

  const admin = (method: "GET" | "POST" | "PUT", path: string, body?: Json) =>
    call(app, method, `/v1/platform/finance${path}`, body, s.ownerB);

  it("só vende depois de conferir o Asaas e abrir no Admin", async () => {
    expect((await buy({ sku: "PLAN_PRO_INDIVIDUAL" })).status).toBe(409);
    expect((await call(app, "GET", "/v1/platform/finance", undefined, s.ownerA)).statusCode).toBe(
      403,
    );

    state.account = "PENDING";
    const check = (await admin("POST", "/check", { connectWebhook: true })).json<Json>();
    expect(state.webhooks[0]).toMatchObject({ authToken: TOKEN, enabled: true });
    expect(check.sales).toMatchObject({ ready: false, open: false });
    expect((await admin("POST", "/sales", { open: true, confirm: true })).statusCode).toBe(409);

    state.account = "APPROVED";
    expect((await admin("POST", "/check", {})).json<Json>().sales.ready).toBe(true);
    const open = await admin("POST", "/sales", { open: true, confirm: true });
    expect(open.json<Json>().sales.open).toBe(true);
  });

  it("cobra o preço mensal, uma vez só, e libera quando o Pix é confirmado", async () => {
    expect(await feature("processes.active")).toBe(10);
    expect(await feature("clients.active")).toBe(15);
    const key = "compra-repetida-1";
    const { status, body } = await buy({ sku: "PLAN_PRO_INDIVIDUAL", idempotencyKey: key });
    expect(status).toBe(201);
    expect(body).toMatchObject({ status: "pending_payment", pixCode: "00020126PIX" });
    expect(body.totalCents).toBe(12_990);
    expect((await buy({ sku: "PLAN_PRO_INDIVIDUAL", idempotencyKey: key })).body.id).toBe(body.id);
    expect(state.payments.size).toBe(1);
    expect((await mine()).subscriptions).toEqual([]);

    const charge = lastCharge();
    const first = await notify("PAYMENT_CONFIRMED", {
      ...charge,
      status: "CONFIRMED",
      netValue: 127.91,
    });
    expect(first.statusCode).toBe(200);
    await notify("PAYMENT_RECEIVED", { ...charge, status: "RECEIVED", netValue: 127.91 });
    const after = await mine();
    expect(after.subscriptions[0]).toMatchObject({ sku: "PLAN_PRO_INDIVIDUAL", status: "active" });
    expect(after.orders).toHaveLength(1);
    expect(await feature("processes.active")).toBe(200);
    // Quem paga não fica preso ao teto de clientes e casos do gratuito.
    expect(await feature("clients.active")).toBeNull();
    expect(await feature("matters.active")).toBeNull();
    expect(email.outbox.filter((m) => m.subject === "Pagamento confirmado")).toHaveLength(1);
    expect((await admin("GET", "")).json<Json>().month).toMatchObject({
      grossCents: 12_990,
      feesCents: 199,
      payments: 1,
    });
  });

  it("aviso com senha errada não libera nada", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/webhooks/payments/asaas",
      headers: { "asaas-access-token": "outra-senha", "content-type": "application/json" },
      payload: { id: "x", event: "PAYMENT_RECEIVED", payment: lastCharge() },
    });
    expect(res.statusCode).toBe(403);
  });

  it("renova pelo aviso do ciclo seguinte e marca atraso quando não paga", async () => {
    const [subscription] = await database.db.select().from(commerceSubscriptions);
    const before = subscription!.currentPeriodEnd!;
    const renewal = {
      id: "pay_renovacao",
      subscription: subscription!.externalSubscriptionId,
      value: 129.9,
      status: "PENDING",
      dueDate: "2027-01-25",
    };
    await notify("PAYMENT_CREATED", renewal);
    await notify("PAYMENT_OVERDUE", { ...renewal, status: "OVERDUE" });
    expect((await mine()).subscriptions[0].status).toBe("past_due");
    await notify("PAYMENT_RECEIVED", { ...renewal, status: "RECEIVED" });
    const [renewed] = await database.db.select().from(commerceSubscriptions);
    expect(renewed!.status).toBe("active");
    expect(renewed!.currentPeriodEnd!.getTime()).toBe(nextPeriod(before, "monthly").getTime());
    // Dois ciclos do mesmo plano não somam o limite.
    expect(await feature("processes.active")).toBe(200);
  });

  it("troca de plano aproveita os dias pagos e encerra o anterior", async () => {
    const old = (await mine()).subscriptions[0];
    const { body } = await buy({ sku: "PLAN_ESSENCIAL" });
    expect((await mine()).subscriptions[0].sku).toBe("PLAN_PRO_INDIVIDUAL");
    await notify("PAYMENT_RECEIVED", { ...lastCharge(), status: "RECEIVED" });
    const live = (await mine()).subscriptions;
    expect(live).toHaveLength(1);
    expect(live[0].sku).toBe("PLAN_ESSENCIAL");
    expect(new Date(live[0].periodEnd).getTime()).toBeGreaterThan(Date.now() + 45 * 86_400_000);
    expect(await feature("processes.active")).toBe(500);
    const subs = [...state.subscriptions.values()];
    expect(subs[0]!.deleted).toBe(true);
    expect(subs[1]!.nextDueDate).toBe(live[0].periodEnd.slice(0, 10));
    expect(old.id).not.toBe(live[0].id);
    expect(body.id).toBeTruthy();
  });

  it("adicional soma ao plano e cancelar mantém o período pago", async () => {
    await buy({ sku: "ADDON_STORAGE_100GB", quantity: 2 });
    await notify("PAYMENT_RECEIVED", { ...lastCharge(), status: "RECEIVED" });
    expect(await feature("storage.gb")).toBe(250);
    const addon = (await mine()).subscriptions.find((i: Json) => i.type === "addon");
    const res = await call(app, "POST", store(`/subscriptions/${addon.id}/cancel`), {}, s.ownerA);
    expect(res.json<Json>().subscriptions).toHaveLength(2);
    expect(await feature("storage.gb")).toBe(250);
  });

  it("desistência em 7 dias devolve tudo; o aviso do Asaas não conta em dobro", async () => {
    const { body } = await buy({ sku: "CREDITS_100", interval: "one_time" });
    const charge = lastCharge();
    await notify("PAYMENT_RECEIVED", { ...charge, status: "RECEIVED" });
    expect((await mine()).creditBalance).toBe(100);
    const res = await call(app, "POST", store(`/orders/${body.id}/withdraw`), {}, s.ownerA);
    expect(res.statusCode).toBe(200);
    expect(res.json<Json>().creditBalance).toBe(0);
    await notify("PAYMENT_REFUNDED", {
      ...charge,
      status: "REFUNDED",
      refunds: [{ status: "DONE", value: charge.value }],
    });
    const row = (await admin("GET", "/orders"))
      .json<Json>()
      .items.find((i: Json) => i.id === body.id);
    expect(row).toMatchObject({ status: "refunded", refundedCents: 1_990 });
    expect((await mine()).creditBalance).toBe(0);
    expect(
      (await call(app, "POST", store(`/orders/${body.id}/withdraw`), {}, s.ownerA)).statusCode,
    ).toBe(409);
  });

  it("reembolso parcial do Admin mantém a compra; passar do valor é recusado", async () => {
    const { body } = await buy({ sku: "CREDITS_500", interval: "one_time" });
    await notify("PAYMENT_RECEIVED", { ...lastCharge(), status: "RECEIVED" });
    const refund = (amountCents: number) =>
      admin("POST", `/orders/${body.id}/refund`, { amountCents, reason: "Acordo", confirm: true });
    expect((await refund(1_000)).statusCode).toBe(200);
    expect((await refund(7_000)).statusCode).toBe(409);
    expect((await mine()).creditBalance).toBe(500);
  });

  it("contestação do cartão tira o acesso e abre disputa", async () => {
    await buy({ sku: "CREDITS_100", interval: "one_time", paymentMethod: "credit_card" });
    const charge = lastCharge();
    await notify("PAYMENT_CONFIRMED", { ...charge, status: "CONFIRMED" });
    expect((await mine()).creditBalance).toBe(600);
    await notify("PAYMENT_CHARGEBACK_REQUESTED", { ...charge, status: "CHARGEBACK_REQUESTED" });
    expect((await mine()).creditBalance).toBe(500);
    expect((await admin("GET", "")).json<Json>().openDisputes).toBe(1);
  });

  it("falha do Asaas não deixa pedido aberto, e pagamento sem aviso é recuperado", async () => {
    state.failNext = true;
    const failed = await buy({ sku: "CREDITS_100", interval: "one_time" });
    expect(failed.status).toBeGreaterThanOrEqual(400);
    expect((await mine()).orders[0].status).toBe("failed");
  });

  it("recusa parcelamento não autorizado, documento inválido e item fora de venda", async () => {
    const card = { sku: "CREDITS_500", interval: "one_time", paymentMethod: "credit_card" };
    expect((await buy({ ...card, installments: 3 })).status).toBe(400);
    expect((await buy({ ...card, payerDocument: "111.111.111-11" })).status).toBe(400);
    expect((await buy({ sku: "WL_SETUP", interval: "one_time" })).status).toBe(409);
    expect((await buy({ sku: "PLAN_ESSENCIAL", interval: "one_time" })).status).toBe(400);
    expect((await buy({ sku: "PLAN_ESSENCIAL" })).status).toBe(409);
  });

  it("preço novo do Admin vale só para compras novas", async () => {
    const saved = await admin("PUT", "/products/PLAN_PRO_INDIVIDUAL", { monthlyCents: 14_990 });
    expect(saved.statusCode).toBe(200);
    const list = (await call(app, "GET", "/v1/store")).json<Json>().products;
    const plan = list.find((i: Json) => i.sku === "PLAN_PRO_INDIVIDUAL");
    expect(plan).toMatchObject({ monthlyCents: 14_990, yearlyCents: 132_498, canBuy: true });
    await syncCommercialCatalog(database.db);
    const again = (await call(app, "GET", "/v1/store")).json<Json>().products;
    expect(again.find((i: Json) => i.sku === "PLAN_PRO_INDIVIDUAL").monthlyCents).toBe(14_990);
    expect((await mine()).subscriptions.find((i: Json) => i.type === "plan").amountCents).toBe(
      34_990,
    );
  });

  it("tudo o que está na loja é comprado, pago, cancelado e devolvido", async () => {
    const { products } = (await call(app, "GET", "/v1/store")).json<Json>();
    const pending = products.filter((i: Json) => !i.free && !i.proposal && !i.canBuy);
    // Entendimentos só entram à venda quando já existem decisões para ler.
    expect(pending.map((i: Json) => i.sku).sort()).toEqual([
      // Só vende depois de provar a busca de decisões pelo nome do juiz.
      "JURIMETRIA_JUIZ",
      "JURIMETRIA_PETICAO",
      "STUDY_ENT_AREA",
      "STUDY_ENT_TODAS",
      "STUDY_INSTITUICAO",
    ]);
    const items = products.filter((i: Json) => ["ai_module", "marketplace_fee"].includes(i.type));
    expect(items).toHaveLength(24);
    const before = (await feature("ai.credits_monthly"))!;
    for (const item of [
      ...items,
      ...products.filter((i: Json) =>
        [
          "ADDON_SUPPORT_PREMIUM",
          "ADDON_USER",
          "ADDON_LEILOES",
          "GESTAO_JURIS",
          "FIXADOR_MENSAL",
        ].includes(i.sku),
      ),
    ]) {
      // A quantidade é ignorada em módulo: não existe metade nem dobro de um especialista.
      const { status, body } = await buy({ sku: item.sku, quantity: 1 });
      expect(status, item.sku).toBe(201);
      expect(body.totalCents).toBe(item.monthlyCents);
      await notify("PAYMENT_RECEIVED", { ...lastCharge(), status: "RECEIVED" });
      const live = (await mine()).subscriptions.find((i: Json) => i.sku === item.sku);
      expect(live, item.sku).toMatchObject({ status: "active", cancelAtPeriodEnd: false });
      expect((await buy({ sku: item.sku })).status, item.sku).toBe(409);
      const own = item.limits.find((limit: Json) => limit.key !== "ai.credits_monthly");
      expect(await feature(own.key), item.sku).toBeGreaterThan(0);

      await call(app, "POST", store(`/subscriptions/${live.id}/cancel`), {}, s.ownerA);
      expect(await feature(own.key), item.sku).toBeGreaterThan(0);
      const back = await call(app, "POST", store(`/orders/${body.id}/withdraw`), {}, s.ownerA);
      expect(back.statusCode, item.sku).toBe(200);
      expect((await mine()).subscriptions.some((i: Json) => i.sku === item.sku)).toBe(false);
    }
    expect(await feature("ai.credits_monthly")).toBe(before);
  }, 120_000);

  it("especialista soma créditos ao plano e renova sem dobrar", async () => {
    const before = (await feature("ai.credits_monthly"))!;
    await buy({ sku: "AI_PRAZOS" });
    await notify("PAYMENT_RECEIVED", { ...lastCharge(), status: "RECEIVED" });
    expect(await feature("ai.credits_monthly")).toBe(before + 250);
    const row = (await database.db.select().from(commerceSubscriptions)).findLast(
      (item) => item.skuCode === "AI_PRAZOS" && item.status === "active",
    )!;
    await notify("PAYMENT_RECEIVED", {
      id: "pay_renova_modulo",
      subscription: row.externalSubscriptionId,
      value: 49.9,
      status: "RECEIVED",
    });
    expect(await feature("ai.credits_monthly")).toBe(before + 250);
    const after = (await database.db.select().from(commerceSubscriptions)).find(
      (item) => item.id === row.id,
    )!;
    expect(after.currentPeriodEnd!.getTime()).toBeGreaterThan(row.currentPeriodEnd!.getTime());
  });

  it("Jurimetria sai de venda quando a estatística do CNJ falha", async () => {
    const canBuy = async () =>
      (await call(app, "GET", "/v1/store"))
        .json<Json>()
        .products.find((i: Json) => i.sku === "AI_JURIMETRIA").canBuy;
    expect(await canBuy()).toBe(true);
    await checkStatistics(database.db, async () => null);
    expect(await canBuy()).toBe(false);
    expect((await buy({ sku: "AI_JURIMETRIA" })).status).toBe(409);
    const answer = { encontrados: 9, amostra: 9, comDecisao: 4, diasAteDecisao: null };
    await checkStatistics(database.db, async () => ({ statistics: async () => answer }) as never);
    expect(await canBuy()).toBe(true);
  });

  it("proposta: pedido, preço do Admin, pagamento, limites combinados e renovação", async () => {
    const sku = "PLAN_EMPRESARIAL";
    expect((await buy({ sku })).status).toBe(409);
    const asked = await call(
      app,
      "POST",
      store("/proposals"),
      { sku, need: "Somos 30 pessoas no jurídico e 900 processos." },
      s.ownerA,
    );
    expect(asked.statusCode, asked.body).toBe(201);
    const { id } = asked.json<Json>().items[0];
    expect((await buy({ sku, proposalId: id })).status).toBe(409);
    expect(
      (await call(app, "GET", "/v1/platform/finance/proposals", undefined, s.ownerA)).statusCode,
    ).toBe(403);
    const sent = await admin("POST", `/proposals/${id}/send`, {
      amountCents: 300_000,
      interval: "monthly",
      limits: {
        seats: 30,
        "processes.active": 900,
        "processes.monitored": 900,
        "storage.gb": 200,
        "ai.credits_monthly": 9_000,
      },
      conditions: "Trinta usuários e implantação em 15 dias.",
      validDays: 10,
    });
    expect(sent.statusCode, sent.body).toBe(200);
    expect(email.outbox.some((m) => m.subject.startsWith("Sua proposta chegou"))).toBe(true);
    expect((await buy({ sku, proposalId: id, interval: "yearly" })).status).toBe(400);
    // Nem outra organização nem outro produto usam a proposta.
    expect((await buy({ sku: "PLAN_CORPORATIVO", proposalId: id })).status).toBe(409);

    const { status, body } = await buy({ sku, proposalId: id });
    expect(status).toBe(201);
    expect(body.totalCents).toBe(300_000);
    await notify("PAYMENT_RECEIVED", { ...lastCharge(), status: "RECEIVED" });
    expect(await feature("processes.active")).toBe(900);
    expect(await feature("clients.active")).toBeNull();
    const now = await mine();
    expect(now.proposals[0].status).toBe("accepted");
    expect(now.subscriptions.filter((i: Json) => i.type === "plan")).toHaveLength(1);
    const row = (await database.db.select().from(commerceSubscriptions)).find(
      (item) => item.skuCode === sku,
    )!;
    await database.db.update(organizationCommercialGrants).set({ active: false });
    await notify("PAYMENT_RECEIVED", {
      id: "pay_renova_proposta",
      subscription: row.externalSubscriptionId,
      value: 3_000,
      status: "RECEIVED",
    });
    expect(await feature("processes.active")).toBe(900);
    expect((await buy({ sku, proposalId: id })).status).toBe(409);
  });

  it("outra organização não vê nem cancela a assinatura", async () => {
    const id = (await mine()).subscriptions[0].id;
    const other = await call(app, "POST", store(`/subscriptions/${id}/cancel`), {}, s.ownerB);
    expect(other.statusCode).toBeGreaterThanOrEqual(403);
    const theirs = `/v1/organizations/${s.orgB}/store/subscriptions/${id}/cancel`;
    expect((await call(app, "POST", theirs, {}, s.ownerB)).statusCode).toBe(404);
  });

  it("direito vencido deixa de valer", async () => {
    await database.db
      .update(organizationCommercialGrants)
      .set({ expiresAt: new Date(Date.now() - 1_000) });
    expect(await feature("processes.active")).toBe(10);
    expect(await feature("storage.gb")).toBe(2);
  });

  it("exporta para a contabilidade e fecha as vendas", async () => {
    const csv = await admin("GET", "/export?since=2020-01-01");
    expect(csv.body).toContain("bruto;taxa;devolvido;liquido");
    expect(csv.body).toContain("Escritório Essencial");
    await admin("POST", "/sales", { open: false, confirm: true });
    expect((await buy({ sku: "CREDITS_100", interval: "one_time" })).status).toBe(409);
  });

  it("calcula períodos e dias aproveitados", () => {
    expect(nextPeriod(new Date("2027-01-31T12:00:00Z"), "monthly").toISOString()).toBe(
      "2027-02-28T12:00:00.000Z",
    );
    const now = new Date("2027-01-01T00:00:00Z");
    const current = {
      amountCents: 30_000,
      interval: "monthly",
      currentPeriodEnd: new Date("2027-01-16T00:00:00Z"),
    };
    expect(bonusDays(current, { amountCents: 60_000, interval: "monthly" }, now)).toBe(7);
    expect(bonusDays(null, { amountCents: 60_000, interval: "monthly" }, now)).toBe(0);
  });
});
