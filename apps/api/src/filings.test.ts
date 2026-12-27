import { AsaasCommerce, AsaasPaymentProvider, OpenAIStudio } from "@verasjuris/ai";
import {
  documents,
  filings,
  filingServices,
  noticeAlerts,
  organizationCommercialGrants,
  platformStaff,
  publicNotices,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import {
  FILING_CATALOG,
  FILING_GROUPS,
  LEGAL_AREA_KEYS,
  shareCents,
  upfrontCents,
  type FilingTerms,
} from "@verasjuris/validation";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { fakeAsaas, type Json } from "./asaas.fixtures.js";
import { syncCommercialCatalog } from "./modules/commerce/catalog-sync.js";
import { readNotices, sendNoticeAlerts, syncNotices } from "./modules/filings/notices.js";
import { commissionBps } from "./modules/partner-money/service.js";
import { call, registerVerified } from "./test-helpers.js";

const TOKEN = "token-de-teste-com-mais-de-32-letras";
type Person = { cookie: string; id: string; org: string };
describe("extrajudicial, percentual, leilões", () => {
  const email = new MemoryEmailProvider();
  const { state, fetchImpl } = fakeAsaas();
  const options = { apiKey: "$aact_hmlg_x", environment: "sandbox" as const, webhookToken: TOKEN };
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let maria: Person;
  let staff: Person;
  let admin: Person;
  let reply = "";
  let id = "";
  let events = 0;

  const as = async (
    who: Person,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: Json,
    expected = 0,
  ): Promise<Json> => {
    const res = await call(app, method, `/v1${path}`, body, who.cookie);
    if (expected) expect(res.statusCode, `${path}: ${res.body}`).toBe(expected);
    else expect(res.statusCode, `${path}: ${res.body}`).toBeLessThan(300);
    return res.json<Json>();
  };
  const path = (rest = "", who = maria) => `/organizations/${who.org}/filings${rest}`;
  const desk = (rest = "") => `/platform/filings${rest}`;
  const buy = async (who: Person, sku: string, extra: Json = {}, expected = 201) => {
    const order = await as(
      who,
      "POST",
      `/organizations/${who.org}/store/orders`,
      {
        sku,
        interval: "one_time",
        paymentMethod: "pix",
        payerName: "Maria Silva",
        payerDocument: "529.982.247-25",
        acceptTerms: true,
        idempotencyKey: `compra-${Math.random()}`,
        ...extra,
      },
      expected,
    );
    if (expected !== 201) return order;
    const paid = await app.inject({
      method: "POST",
      url: "/v1/webhooks/payments/asaas",
      headers: { "asaas-access-token": TOKEN },
      payload: {
        id: `evt_c${++events}`,
        event: "PAYMENT_RECEIVED",
        payment: { ...[...state.payments.values()].at(-1)!, status: "RECEIVED" },
      },
    });
    expect(paid.statusCode, paid.body).toBeLessThan(300);
    return order;
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    await seedReferenceData(database.db);
    await syncCommercialCatalog(database.db);
    const studioFetch = (async () => {
      if (!reply) return new Response("{}", { status: 500 });
      return Response.json({
        model: "gpt-4o-mini",
        status: "completed",
        output: [
          { type: "message", content: [{ type: "output_text", text: reply, annotations: [] }] },
        ],
        usage: { input_tokens: 900, output_tokens: 300 },
      });
    }) as unknown as typeof fetch;
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
      paymentProvider: new AsaasPaymentProvider({ ...options, fetchImpl }),
      asaas: new AsaasCommerce({ ...options, fetchImpl, wait: async () => {} }),
      studio: new OpenAIStudio({ apiKey: "teste", fetchImpl: studioFetch }),
    });
    const person = async (name: string): Promise<Person> => {
      const cookie = await registerVerified(app, email, {
        displayName: `${name} Silva`,
        email: `${name.toLowerCase()}@exemplo.com`,
      });
      const org = await call(app, "POST", "/v1/organizations", { name: `Org ${name}` }, cookie);
      const session = await call(app, "GET", "/v1/auth/session", undefined, cookie);
      return {
        cookie,
        org: org.json<Json>().organization.id,
        id: session.json<Json>().account.user.id,
      };
    };
    maria = await person("Maria");
    staff = await person("Sofia");
    admin = await person("Adela");
    await database.db
      .insert(platformStaff)
      .values({ userId: admin.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
    for (const who of [staff])
      await database.db
        .insert(platformStaff)
        .values({ userId: who.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
    await as(admin, "POST", "/platform/finance/check", { connectWebhook: true });
    await as(admin, "POST", "/platform/finance/sales", { open: true, confirm: true });
  }, 90_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  const doc = async (who: Person, title: string) => {
    const [row] = await database.db
      .insert(documents)
      .values({
        organizationId: who.org,
        ownerType: "organization",
        ownerId: who.org,
        title,
        status: "active",
        documentKind: "other",
        legalContext: "other",
        evidentiaryRole: "none",
        confidentialityLevel: "restricted",
      })
      .returning();
    return row!.id;
  };
  const accept = {
    signerName: "Maria Silva",
    signerDocument: "529.982.247-25",
    termsAccepted: true,
    filingAuthorized: true,
  };
  const pay = async (link: Json, who = maria) =>
    buy(who, "SERVICO_EXTRAJUDICIAL", { proposalId: link.proposalId });

  it("catálogo: 206 serviços, sem repetição, e advogado sempre com 0%", () => {
    expect(FILING_CATALOG).toHaveLength(206);
    expect(FILING_CATALOG.map((item) => item.number).toSorted((a, b) => a - b)).toEqual(
      Array.from({ length: 206 }, (_, index) => index + 1),
    );
    expect(new Set(FILING_CATALOG.map((item) => item.name)).size).toBe(206);
    for (const group of FILING_GROUPS) {
      for (const area of group.areas) expect(LEGAL_AREA_KEYS).toContain(area);
    }
    for (const item of FILING_CATALOG.filter((entry) => entry.professional === "advogado")) {
      expect(item.shareBps, item.name).toBe(0);
    }
    // Todo pedido com ganho em dinheiro nasce com 10%.
    for (const item of FILING_CATALOG.filter((entry) => entry.shareBase === "gain")) {
      expect(item.shareBps, item.name).toBe(1_000);
    }
  });

  it("contas: 1% do imóvel com mínimo e teto, urgência e percentual", () => {
    const home = FILING_CATALOG.find((item) => item.number === 3)! as FilingTerms;
    expect(upfrontCents(home, 3_000_000)).toBe(34_900);
    expect(upfrontCents(home, 30_000_000)).toBe(300_000);
    expect(upfrontCents(home, 80_000_000)).toBe(490_000);
    expect(upfrontCents(home, null)).toBeNull();
    const inss = FILING_CATALOG.find((item) => item.number === 77)! as FilingTerms;
    expect(upfrontCents(inss, null, 3_000)).toBe(25_870);
    expect(shareCents(inss, 1_200_000)).toBe(120_000);
    const bid = FILING_CATALOG.find((item) => item.number === 201)! as FilingTerms;
    expect(shareCents(bid, 20_000_000)).toBe(1_000_000);
    const settings = {
      partnerCommissionEnabled: true,
      partnerCommissionBps: 1_000,
      digitalCommissionBps: 1_500,
      appraisalCommissionBps: 500,
    };
    expect(commissionBps(settings, { category: "avaliacao", regulated: false })).toBe(500);
    expect(commissionBps(settings, { category: "despachante", regulated: false })).toBe(500);
  });

  it("do pedido à entrega, com 10% só depois que o cliente aceita", async () => {
    const created = await as(
      maria,
      "POST",
      path(),
      { serviceKey: "s077", description: "Quero pedir aposentadoria por idade." },
      201,
    );
    id = created.id;
    expect(created).toMatchObject({ status: "quoted", priceCents: 19_900, freeOfficial: true });
    // Ninguém mais abre: nem outra pessoa, nem a equipe pela rota do cliente.
    await as(staff, "GET", path(`/${id}`, staff), undefined, 404);
    await as(maria, "POST", path(`/${id}/payment`), {}, 409);
    await as(maria, "POST", path(`/${id}/accept`), { ...accept, filingAuthorized: false }, 400);
    expect((await as(maria, "POST", path(`/${id}/accept`), accept)).status).toBe(
      "awaiting_payment",
    );
    const link = await as(maria, "POST", path(`/${id}/payment`), {});
    expect((await as(maria, "POST", path(`/${id}/payment`), {})).proposalId).toBe(link.proposalId);
    const order = await pay(link);
    expect(order).toMatchObject({ totalCents: 19_900, title: "Pedido no INSS" });
    let mine = await as(maria, "GET", path(`/${id}`));
    expect(mine.status).toBe("documents");
    expect(mine.dueAt).toBeNull();
    // Arquivo de outra organização não entra.
    await as(
      maria,
      "POST",
      path(`/${id}/documents`),
      { label: "Laudo", documentId: await doc(staff, "x") },
      404,
    );
    for (const file of mine.files) {
      mine = await as(maria, "POST", path(`/${id}/documents`), {
        label: file.label,
        documentId: await doc(maria, file.label),
      });
    }
    expect(mine.status).toBe("review");
    expect(mine.dueAt).toBeTruthy();

    // A fila não mostra o conteúdo; abre só quem assume.
    const queue = await as(staff, "GET", desk());
    expect(queue.items[0]).toMatchObject({ id, status: "review" });
    expect(JSON.stringify(queue.items)).not.toContain("aposentadoria");
    await as(staff, "GET", desk(`/${id}`), undefined, 403);
    await as(maria, "GET", desk(), undefined, 403);
    await as(staff, "POST", desk(`/${id}/assign`), { userId: staff.id });
    const opened = await as(staff, "GET", desk(`/${id}`));
    expect(opened).toMatchObject({ client: "Maria Silva", signerDocument: "52998224725" });
    expect(opened.description).toContain("aposentadoria");
    const [row] = await database.db.select().from(filings).where(eq(filings.id, id));
    expect(JSON.stringify(row)).not.toContain("aposentadoria");
    expect(JSON.stringify(row)).not.toContain("52998224725");

    reply = "# Requerimento\n\nEu, [nome], peço o benefício.";
    expect((await as(staff, "POST", desk(`/${id}/draft`), {})).draft).toContain("Requerimento");
    expect(
      (await call(app, "GET", `/v1${desk(`/${id}/draft`)}`, undefined, staff.cookie)).statusCode,
    ).toBe(200);
    expect((await as(maria, "GET", path(`/${id}`))).draft).toBeUndefined();
    const mandate = await call(app, "GET", `/v1${path(`/${id}/mandate`)}`, undefined, maria.cookie);
    expect(mandate.statusCode).toBe(200);
    expect(mandate.rawPayload.length).toBeGreaterThan(800);

    await as(staff, "POST", desk(`/${id}/step`), {
      action: "file",
      protocol: "123",
      office: "INSS",
    });
    await as(staff, "POST", desk(`/${id}/step`), {
      action: "requirement",
      text: "Enviar o laudo novo.",
      dueOn: "2027-01-10",
    });
    expect((await as(maria, "GET", path(`/${id}`))).status).toBe("requirement");
    expect(
      (await as(maria, "POST", path(`/${id}/notes`), { text: "Enviei o laudo." })).status,
    ).toBe("review");
    await as(staff, "POST", desk(`/${id}/step`), {
      action: "file",
      protocol: "123",
      office: "INSS",
    });
    await as(staff, "POST", desk(`/${id}/step`), { action: "done", text: "Benefício concedido." });

    // Conta contestada não vira cobrança; a corrigida vira, e a dispensada some.
    await as(staff, "POST", desk(`/${id}/shares`), {
      baseCents: 9_900_000,
      explanation: "Atrasados pagos.",
    });
    let [share] = (await as(maria, "GET", path(`/${id}`))).shares;
    expect(share.amountCents).toBe(990_000);
    await as(maria, "POST", path(`/${id}/shares/${share.id}/payment`), {}, 409);
    await as(maria, "POST", path(`/${id}/shares/${share.id}/answer`), {
      accept: false,
      reason: "Recebi 12 mil.",
    });
    await as(staff, "POST", desk(`/${id}/shares/${share.id}/waive`), {});
    await as(staff, "POST", desk(`/${id}/shares`), {
      baseCents: 1_200_000,
      explanation: "Atrasados, valor corrigido.",
    });
    [share] = (await as(maria, "GET", path(`/${id}`))).shares;
    await as(maria, "POST", path(`/${id}/shares/${share.id}/answer`), { accept: true });
    const fee = await pay(await as(maria, "POST", path(`/${id}/shares/${share.id}/payment`), {}));
    expect(fee.totalCents).toBe(120_000);
    [share] = (await as(maria, "GET", path(`/${id}`))).shares;
    expect(share.status).toBe("paid");
    // Concluído não volta pela desistência automática.
    await as(
      maria,
      "POST",
      `/organizations/${maria.org}/store/orders/${order.id}/withdraw`,
      {},
      409,
    );
  });

  it("fora do catálogo: descreve, recebe orçamento e a equipe pode guardar no catálogo", async () => {
    await as(maria, "POST", path(), { description: "curto" }, 400);
    const asked = await as(
      maria,
      "POST",
      path(),
      {
        title: "Placa de rua errada",
        description:
          "A prefeitura trocou o número da minha casa e preciso corrigir em todos os cadastros.",
      },
      201,
    );
    expect(asked).toMatchObject({ status: "quoting", priceCents: null });
    await as(staff, "POST", desk(`/${asked.id}/assign`), { userId: staff.id });
    const quote = {
      title: "Correção de numeração",
      fixedCents: 25_000,
      shareBps: 1_000,
      shareBase: "gain",
      professional: "none",
      dueDays: 7,
      documents: ["IPTU"],
      saveToCatalog: true,
      groupKey: "outros",
    };
    await as(
      staff,
      "POST",
      desk(`/${asked.id}/quote`),
      { ...quote, professional: "advogado" },
      400,
    );
    await as(staff, "POST", desk(`/${asked.id}/quote`), quote);
    const mine = await as(maria, "GET", path(`/${asked.id}`));
    expect(mine).toMatchObject({
      status: "quoted",
      priceCents: 25_000,
      terms: { shareBps: 1_000 },
    });
    const catalog = await as(maria, "GET", "/filings/catalog");
    expect(catalog.items.at(-1)).toMatchObject({ number: 207, name: "Correção de numeração" });
    expect((await as(maria, "POST", path(`/${asked.id}/cancel`), {})).status).toBe("cancelled");
  });

  it("Admin muda preço sem mexer em pedido aberto, e percentual de advogado é recusado", async () => {
    const before = await as(maria, "POST", path(), { serviceKey: "s001" }, 201);
    const item = (await as(admin, "GET", desk("/catalog"))).items.find(
      (entry: Json) => entry.key === "s001",
    );
    const { key, number, updatedAt, ...body } = item;
    expect([key, number, Boolean(updatedAt)]).toEqual(["s001", 1, true]);
    await as(maria, "PUT", desk("/catalog/s001"), body, 403);
    await as(
      admin,
      "PUT",
      desk("/catalog/s001"),
      { ...body, professional: "advogado", shareBase: "gain", shareBps: 500 },
      400,
    );
    await as(admin, "PUT", desk("/catalog/s001"), {
      ...body,
      fixedCents: 4_990,
      responsibleUserId: staff.id,
    });
    expect((await as(maria, "GET", path(`/${before.id}`))).priceCents).toBe(3_990);
    expect((await as(maria, "POST", path(), { serviceKey: "s001" }, 201)).priceCents).toBe(4_990);
    // Novo catálogo não desfaz o preço do Admin.
    const [saved] = await database.db
      .select()
      .from(filingServices)
      .where(eq(filingServices.key, "s001"));
    expect(saved!.fixedCents).toBe(4_990);
  });

  it("reembolso para o pedido, e assessoria em leilão começa sem pagar", async () => {
    await as(maria, "POST", path(), { serviceKey: "s003" }, 400);
    const home = await as(
      maria,
      "POST",
      path(),
      { serviceKey: "s003", baseCents: 30_000_000, urgent: true },
      201,
    );
    expect(home.priceCents).toBe(390_000);
    await as(maria, "POST", path(`/${home.id}/accept`), accept);
    const order = await pay(await as(maria, "POST", path(`/${home.id}/payment`), {}));
    await as(maria, "POST", `/organizations/${maria.org}/store/orders/${order.id}/withdraw`, {});
    expect((await as(maria, "GET", path(`/${home.id}`))).status).toBe("cancelled");
    const bid = await as(
      maria,
      "POST",
      path(),
      { serviceKey: "s201", description: "Lote 5 do leilão da Caixa." },
      201,
    );
    expect((await as(maria, "POST", path(`/${bid.id}/accept`), accept)).status).toBe("documents");
    // A cobrança interna não aparece como proposta comercial.
    expect((await as(maria, "GET", `/organizations/${maria.org}/store`)).proposals).toEqual([]);
    expect((await as(admin, "GET", "/platform/finance/proposals")).items).toEqual([]);
  });

  const notice = (n: number, subject: string, uf = "PB") => ({
    numeroControlePNCP: `000-${n}/2026`,
    objetoCompra: subject,
    modalidadeNome: "Leilão - Eletrônico",
    valorTotalEstimado: 1_500.5,
    dataAberturaProposta: "2026-12-01T08:00:00",
    dataEncerramentoProposta: "2099-01-20T10:00:00",
    anoCompra: 2026,
    sequencialCompra: n,
    orgaoEntidade: { cnpj: "08778326000156", razaoSocial: "PREFEITURA DE TESTE" },
    unidadeOrgao: { ufSigla: uf, municipioNome: "João Pessoa" },
  });

  it("PNCP: lê, continua de onde parou, mostra amostra e avisa só quem assina", async () => {
    expect(readNotices([notice(1, "Veículos"), { objetoCompra: "sem número" }], "auction")).toEqual(
      [
        expect.objectContaining({
          valueCents: 150_050,
          state: "PB",
          url: "https://pncp.gov.br/app/editais/08778326000156/2026/1",
        }),
      ],
    );
    const urls: string[] = [];
    const fetchNotices = (async (url: string) => {
      urls.push(url);
      // Recusa por excesso: vem uma página de erro, e a segunda tentativa funciona.
      if (urls.length === 1) return new Response("<html>", { status: 200 });
      const code = new URL(url).searchParams.get("codigoModalidadeContratacao");
      if (code !== "1") return new Response(null, { status: 204 });
      const page = Number(new URL(url).searchParams.get("pagina"));
      return Response.json({
        totalPaginas: 2,
        data: [1, 2, 3].map((n) =>
          notice(page * 10 + n, n === 1 ? "Leilão de veículos usados" : "Leilão de imóveis"),
        ),
      });
    }) as unknown as typeof fetch;
    expect(await syncNotices(database.db, { fetchImpl: fetchNotices, pages: 1, pauseMs: 0 })).toBe(
      "3 avisos",
    );
    await syncNotices(database.db, { fetchImpl: fetchNotices, pauseMs: 0 });
    expect(urls.map((url) => new URL(url).searchParams.get("pagina")).slice(0, 3)).toEqual([
      "1",
      "1",
      "2",
    ]);
    expect(await syncNotices(database.db, { fetchImpl: fetchNotices, pauseMs: 0 })).toBe("em dia");
    const board = `/organizations/${maria.org}/notices`;
    const sample = await as(maria, "GET", `${board}?kind=auction`);
    expect(sample).toMatchObject({ open: false, total: 6 });
    expect(sample.items).toHaveLength(3);
    await as(maria, "POST", `${board}/alerts`, { kind: "auction", terms: "veículos" }, 402);
    await database.db.insert(organizationCommercialGrants).values(
      ["notices.auctions", "auctioneer.publish"].map((featureKey) => ({
        organizationId: maria.org,
        skuCode: "ADDON_LEILOES",
        featureKey,
        limitType: "boolean" as const,
        limitValue: 1,
        status: "active",
        active: true,
      })),
    );
    expect(
      (await as(maria, "GET", `${board}?kind=auction&q=usados%20ve%C3%ADculos&state=PB`)).items,
    ).toHaveLength(2);
    await as(maria, "POST", `${board}/alerts`, { kind: "auction" }, 400);
    await as(maria, "POST", `${board}/alerts`, { kind: "auction", terms: "veículos" }, 201);
    await database.db.update(noticeAlerts).set({ checkedAt: new Date(Date.now() - 86_400_000) });
    expect(await sendNoticeAlerts({ db: database.db, email, webOrigin: "http://x" })).toBe(1);
    expect(await sendNoticeAlerts({ db: database.db, email, webOrigin: "http://x" })).toBe(0);
  });

  it("leiloeiro só publica depois da matrícula conferida", async () => {
    const base = `/organizations/${maria.org}/auctioneer`;
    const lot = {
      title: "Casa no centro",
      description: "Casa de três quartos no centro da cidade.",
      state: "PB",
      city: "João Pessoa",
      valueCents: 20_000_000,
      closesAt: "2099-02-01T10:00:00-03:00",
      url: "https://exemplo.com/lote",
    };
    await as(maria, "PUT", base, {
      name: "Maria Silva",
      registration: "012/2020",
      state: "PB",
      website: "https://exemplo.com",
    });
    await as(maria, "POST", `${base}/lots`, lot, 409);
    await as(admin, "POST", `/platform/auctioneers/${maria.id}/decide`, { approve: true });
    expect((await as(maria, "POST", `${base}/lots`, lot)).lots).toHaveLength(1);
    expect(
      (await as(maria, "GET", `/organizations/${maria.org}/notices?kind=auction&q=casa`)).items[0]
        .agency,
    ).toContain("012/2020");
    await as(admin, "POST", `/platform/auctioneers/${maria.id}/decide`, { approve: false });
    expect(
      await database.db.select().from(publicNotices).where(eq(publicNotices.source, "leiloeiro")),
    ).toHaveLength(0);
  });
});
