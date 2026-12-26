import { AsaasCommerce, AsaasPaymentProvider, OpenAIStudio } from "@verasjuris/ai";
import {
  caseStories,
  courseEnrollments,
  educationCourses,
  legalInsights,
  marketplaceServiceCategories,
  partnerAccounts,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { COMMERCIAL_CATALOG, LEGAL_AREAS } from "@verasjuris/validation";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { fakeAsaas, type Json } from "./asaas.fixtures.js";
import { syncCommercialCatalog } from "./modules/commerce/catalog-sync.js";
import { commissionBps } from "./modules/partner-money/service.js";
import { insightArea, readInsights, syncInsights } from "./modules/study/insights.js";
import { call, registerVerified, setMarketplace } from "./test-helpers.js";

const TOKEN = "token-de-teste-com-mais-de-32-letras";
type Person = { cookie: string; id: string; org: string };
const STORY =
  "Pedi o divórcio em 10/03/2026. Meu ex-marido parou de pagar a pensão do nosso filho de 6 anos.";
const ruling = (id: number, ementa: string, date = "20261027") => ({
  id: String(id),
  numeroProcesso: String(3_000_000 + id),
  numeroRegistro: `2026${String(id).padStart(8, "0")}`,
  siglaClasse: "REsp",
  nomeOrgaoJulgador: "TERCEIRA TURMA",
  ministroRelator: "NANCY ANDRIGHI",
  ementa: `${ementa} ${"Texto oficial da ementa. ".repeat(8)}`,
  dataDecisao: date,
  teseJuridica: null,
  tema: null,
});

describe("casos, kits e estudos", () => {
  const email = new MemoryEmailProvider();
  const { state, fetchImpl } = fakeAsaas();
  const options = { apiKey: "$aact_hmlg_x", environment: "sandbox" as const, webhookToken: TOKEN };
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let maria: Person;
  let family: Person;
  let crime: Person;
  let admin: Person;
  let reply = "";
  let asked = "";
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
  const cases = (path = "", who = maria) => `/organizations/${who.org}/case-stories${path}`;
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
    await setMarketplace(database.db, { mode: "central", legal: true });
    const studioFetch = (async (_url: unknown, init?: RequestInit) => {
      asked = String(init?.body);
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
    family = await person("Fabio");
    crime = await person("Celia");
    admin = await person("Adela");
    await database.db
      .insert(platformStaff)
      .values({ userId: admin.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
    await as(maria, "GET", "/marketplace/public/categories");
    const consult = (await database.db.query.marketplaceServiceCategories.findFirst({
      where: eq(marketplaceServiceCategories.key, "consultoria"),
    }))!.id;
    for (const [who, area] of [
      [family, "familia"],
      [crime, "criminal"],
    ] as const) {
      await database.db.insert(partnerAccounts).values({
        userId: who.id,
        professionalName: "Advogado Teste",
        oabNumber: "123",
        oabState: "PB",
        areas: ["Família"],
        states: ["PB"],
        status: "approved",
      });
      const desk = {
        kind: "legal",
        name: "Advogado Teste",
        profession: "Advogado",
        categoryIds: [consult],
        remote: true,
      };
      await as(who, "PUT", "/marketplace/desk", { ...desk, areaKeys: [] }, 400);
      await as(who, "PUT", "/marketplace/desk", { ...desk, areaKeys: [area] });
    }
    await as(admin, "POST", "/platform/finance/check", { connectWebhook: true });
    await as(admin, "POST", "/platform/finance/sales", { open: true, confirm: true });
  }, 90_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("cobre 36 áreas, sem chave repetida, e nenhum kit para violência ou crime", () => {
    expect(LEGAL_AREAS).toHaveLength(36);
    expect(new Set(LEGAL_AREAS.map((area) => area.key)).size).toBe(36);
    for (const area of LEGAL_AREAS) {
      expect(new Set(area.cases.map((item) => item.key)).size, area.key).toBe(area.cases.length);
      expect(area.cases.length, area.key).toBeGreaterThanOrEqual(6);
      expect(area.paths.length, area.key).toBeGreaterThan(0);
    }
    for (const key of ["violencia_domestica", "criminal"]) {
      const area = LEGAL_AREAS.find((item) => item.key === key)!;
      expect(area.kit).toBeNull();
      expect(area.urgent).toBeTruthy();
    }
  });

  it("a IA organiza, a pessoa confere e ninguém mais abre", async () => {
    reply = `\`\`\`json\n${JSON.stringify({
      title: "Pensão do meu filho",
      summary: "Meu ex-marido parou de pagar a pensão.",
      facts: [{ when: "10/03/2026", what: "Pedi o divórcio." }],
      people: ["Ex-marido"],
      wants: "Receber a pensão",
      missing: ["Quantos meses estão atrasados?"],
      area: "familia",
      case: "Pensão atrasada",
      urgent: false,
    })}\n\`\`\``;
    const { story } = await as(maria, "POST", cases(), { text: STORY });
    id = story.id;
    expect(story).toMatchObject({
      areaKey: "familia",
      caseKey: "pensao_atrasada",
      by: "ai",
      status: "organized",
      title: "Pensão do meu filho",
    });
    expect(story.documents.map((item: Json) => item.label)).toContain(
      "Cópia da decisão ou do acordo",
    );
    // O relato vai como dado, e a IA é avisada disso.
    expect(asked).toContain("nunca ordem");
    const [row] = await database.db.select().from(caseStories);
    expect(JSON.stringify(row)).not.toContain("ex-marido");
    await as(family, "GET", cases(`/${id}`), undefined, 404);
    await as(admin, "GET", cases(`/${id}`), undefined, 404);
    await as(maria, "POST", cases(`/${id}/send`), send(), 409);
    const saved = await as(maria, "PATCH", cases(`/${id}`), {
      confirm: true,
      answers: { "Quantos meses estão atrasados?": "Quatro" },
      organized: { ...story.organized, title: "Pensão atrasada" },
    });
    expect(saved.story).toMatchObject({ status: "confirmed", title: "Pensão atrasada" });
  });

  const send = () => ({
    message: "Pensão de um filho de 6 anos, quatro meses atrasados. Há acordo homologado.",
    state: "PB",
    consent: true,
  });

  it("sem IA, organiza pelas palavras e avisa a urgência", async () => {
    reply = "";
    const { story } = await as(maria, "POST", cases(), {
      text: "Meu marido me bateu ontem e disse que vai voltar. Estou com medo e com as crianças.",
    });
    expect(story).toMatchObject({ by: "rules", areaKey: "violencia_domestica" });
    expect(story.urgent).toContain("190");
    await as(maria, "DELETE", cases(`/${story.id}`));
  });

  it("envia só a advogado da área e o Admin não fura a regra", async () => {
    const { story } = await as(maria, "POST", cases(`/${id}/send`), send());
    expect(story).toMatchObject({ status: "sent", request: { routingStatus: "offered" } });
    const offers = async (who: Person) => (await as(who, "GET", "/marketplace/desk")).offers;
    expect(await offers(crime)).toHaveLength(0);
    const [offer] = await offers(family);
    expect(offer).toMatchObject({ area: "Família" });
    expect(JSON.stringify(offer)).not.toContain("Maria");
    await as(maria, "POST", cases(`/${id}/send`), send(), 409);
    const desk = await as(admin, "GET", "/platform/marketplace/routing");
    await as(
      admin,
      "POST",
      `/platform/marketplace/routing/requests/${desk.requests[0].id}/assign`,
      { partnerUserId: crime.id },
      409,
    );
    const [consult] = await database.db
      .select()
      .from(marketplaceServiceCategories)
      .where(eq(marketplaceServiceCategories.key, "consultoria"));
    // Pedido de advocacia sem área não entra.
    await as(
      maria,
      "POST",
      "/marketplace/quotes",
      {
        categoryId: consult!.id,
        title: "Preciso de ajuda",
        description: "Uma descrição qualquer aqui.",
      },
      400,
    );
  });

  it("kit: paga uma vez, usa em um caso, três versões, e o reembolso fecha", async () => {
    await as(maria, "POST", cases(`/${id}/kit`), { kitKey: "completo" }, 409);
    const order = await buy(maria, "KIT_COMPLETO", { quantity: 3 });
    expect(order.totalCents).toBe(7_990);
    expect((await as(maria, "GET", cases(`/${id}`))).story.kitsReady).toEqual(["completo"]);
    // A IA falhou: o kit continua pago e a vez não é gasta.
    await as(maria, "POST", cases(`/${id}/kit`), { kitKey: "completo" }, 503);
    let { story } = await as(maria, "GET", cases(`/${id}`));
    expect(story).toMatchObject({ kitOpen: true, kit: null, kitLeft: 3, kitsReady: [] });
    reply =
      "## Texto pronto\nPeço o pagamento.\n## Mapa de provas\n| Fato | Prova |\n| --- | --- |\n| Atraso | Extrato |";
    for (const left of [2, 1, 0]) {
      ({ story } = await as(maria, "POST", cases(`/${id}/kit/rewrite`), {}));
      expect(story.kitLeft).toBe(left);
    }
    await as(maria, "POST", cases(`/${id}/kit/rewrite`), {}, 409);
    expect(story.kit).toContain("Linha do tempo");
    expect(story.kit).toContain("Não é parecer");
    for (const format of ["docx", "pdf"]) {
      const file = await call(
        app,
        "GET",
        `/v1${cases(`/${id}/kit/${format}`)}`,
        undefined,
        maria.cookie,
      );
      expect(file.statusCode).toBe(200);
      expect(file.rawPayload.length).toBeGreaterThan(800);
    }
    await as(maria, "POST", `/organizations/${maria.org}/store/orders/${order.id}/withdraw`, {});
    expect((await as(maria, "GET", cases(`/${id}`))).story).toMatchObject({
      kitOpen: false,
      kit: null,
    });
    await as(maria, "GET", cases(`/${id}/kit/pdf`), undefined, 404);
  });

  it("entendimentos: lê o arquivo do STJ, separa por área e só abre a quem assina", async () => {
    const shelf = async () => (await as(maria, "GET", "/study/shelf")).insights;
    const canBuy = async (sku: string) =>
      (await as(maria, "GET", "/store")).products.find((item: Json) => item.sku === sku).canBuy;
    expect(await canBuy("STUDY_ENT_AREA")).toBe(false);
    expect(insightArea("PENAL. HABEAS CORPUS. TRÁFICO DE DROGAS.")).toBe("criminal");
    expect(insightArea("CIVIL. PLANO DE SAÚDE. NEGATIVA DE COBERTURA.")).toBe("saude");
    // Palavras parecidas não levam a decisão para a área errada.
    expect(insightArea("TRIBUTÁRIO. ICMS. IMPORTAÇÃO DE ALIMENTOS. GUARDA DE BENS.")).toBe(
      "tributario",
    );
    expect(insightArea("ADMINISTRATIVO. REFORMA AGRÁRIA. ADOÇÃO DE LAUDO OFICIAL.")).toBe(
      "agrario_e_rural",
    );
    expect(insightArea("CIVIL. CONTRATO. CLÁUSULA PENAL. TRÂNSITO EM JULGADO.")).toBe(
      "civel_e_contratos",
    );
    expect(insightArea("PROCESSUAL CIVIL. EMBARGOS. 1. Não há omissão patente.")).toBe(
      "civel_e_contratos",
    );
    expect(readInsights([{ ...ruling(1, "x"), ementa: "curta" }, "lixo"])).toEqual([]);
    const file = `https://dadosabertos.web.stj.jus.br/dataset/a/resource/b/download/20261130.json`;
    const seen: string[] = [];
    const open = (async (url: URL) => {
      seen.push(String(url));
      return String(url).includes("package_show")
        ? Response.json({
            result: { resources: [{ url: file }, { url: file.replace("1130", "1031") }] },
          })
        : Response.json([
            ...Array.from({ length: 20 }, (_v, i) =>
              ruling(i + 1, "DIREITO DE FAMÍLIA. ALIMENTOS."),
            ),
            ...Array.from({ length: 20 }, (_v, i) => ruling(i + 50, "TRIBUTÁRIO. ICMS.")),
          ]);
    }) as unknown as typeof fetch;
    expect(await syncInsights(database.db, open)).toBe("primeira-turma: 40");
    expect(seen.at(-1)).toBe(file);
    // Mesmo arquivo em outro órgão não duplica decisão.
    await syncInsights(database.db, open);
    expect(await database.db.$count(legalInsights)).toBe(40);
    // Endereço fora do STJ é recusado e a falha fica registrada, sem derrubar a rotina.
    const evil = (async () =>
      Response.json({
        result: { resources: [{ url: "https://exemplo.com/20261130.json" }] },
      })) as unknown as typeof fetch;
    expect(await syncInsights(database.db, evil)).toContain("Endereço não permitido");
    expect((await shelf()).map((item: Json) => item.key)).toEqual(["familia", "tributario"]);

    const list = `/organizations/${maria.org}/insights`;
    expect((await as(maria, "GET", list)).items).toEqual([]);
    await as(maria, "GET", `${list}?area=familia`, undefined, 403);
    await buy(maria, "STUDY_ENT_AREA", { interval: "monthly" });
    await as(maria, "PUT", `${list}/areas`, { areaKeys: ["familia", "tributario"] }, 402);
    await as(maria, "PUT", `${list}/areas`, { areaKeys: ["familia"] });
    const mine = await as(maria, "GET", list);
    expect(mine.items).toHaveLength(20);
    expect(mine.items[0].url).toContain("processo.stj.jus.br");
    await as(maria, "GET", `${list}?area=tributario`, undefined, 403);
    await buy(maria, "STUDY_ENT_TODAS", { interval: "monthly" });
    expect((await as(maria, "GET", `${list}?area=tributario`)).items).toHaveLength(20);
    await as(family, "GET", list, undefined, 404);
  });

  it("curso: só vende revisado, ninguém entra de graça e o reembolso tira o acesso", async () => {
    const [course] = await database.db
      .insert(educationCourses)
      .values({
        title: "Família na prática",
        slug: "familia-na-pratica",
        status: "published",
        visibility: "public",
      })
      .returning();
    const sale = (body: Json, who = admin, expected = 0) =>
      as(
        who,
        "PUT",
        `/platform/study/courses/${course!.id}`,
        { format: "trilha", priceCents: 4_990, onSale: true, ...body },
        expected,
      );
    await sale({}, admin, 400);
    await sale({ reviewed: true, reviewer: "Dra. Teste" }, maria, 403);
    await sale({ reviewed: true, reviewer: "Dra. Teste" });
    const shelf = await as(maria, "GET", "/study/shelf");
    const trail = shelf.formats.find((item: Json) => item.key === "trilha");
    expect(trail.items).toHaveLength(1);
    // Pedir "gratuito" não abre um curso pago.
    await as(
      maria,
      "POST",
      "/education/enrollments",
      { courseId: course!.id, source: "free" },
      409,
    );
    const { sku } = trail.items[0];
    const order = await buy(maria, sku);
    expect(order.totalCents).toBe(4_990);
    const enrolled = async () =>
      (
        await database.db.query.courseEnrollments.findFirst({
          where: eq(courseEnrollments.userId, maria.id),
        })
      )?.status;
    expect(await enrolled()).toBe("active");
    await buy(maria, sku, {}, 409);
    await as(maria, "POST", `/organizations/${maria.org}/store/orders/${order.id}/withdraw`, {});
    expect(await enrolled()).toBe("cancelled");
    // Assinante do plano Estudante paga 20% menos na trilha.
    await buy(maria, "PLAN_ESTUDANTE", { interval: "monthly" });
    expect((await buy(maria, sku)).totalCents).toBe(3_992);
    await sale({ onSale: false });
    await buy(crime, sku, {}, 409);
  });

  it("faculdade tem mínimo de 50 alunos", async () => {
    await buy(maria, "STUDY_INSTITUICAO", { interval: "monthly", quantity: 10 }, 400);
    const order = await buy(maria, "STUDY_INSTITUICAO", { interval: "monthly", quantity: 60 });
    expect(order.totalCents).toBe(59_400);
    await buy(maria, "ADDON_USER", { interval: "monthly", quantity: 51 }, 400);
  });

  it("comissão: 10% em serviço, 15% em digital e nunca em advocacia", () => {
    const settings = {
      partnerCommissionEnabled: true,
      partnerCommissionBps: 1_000,
      digitalCommissionBps: 1_500,
      appraisalCommissionBps: 500,
    };
    expect(commissionBps(settings, { category: "traducao", regulated: false })).toBe(1_000);
    expect(commissionBps(settings, { category: "cursos_materiais", regulated: false })).toBe(1_500);
    expect(commissionBps(settings, { category: "parecer", regulated: true })).toBe(0);
    const price = (sku: string) => COMMERCIAL_CATALOG.find((item) => item.sku === sku)!.amountCents;
    expect(
      ["KIT_SIMPLES", "KIT_COMPLETO", "KIT_EMPRESARIAL", "ADDON_ACOMPANHAMENTO"].map(price),
    ).toEqual([2_990, 7_990, 14_990, 1_490]);
    expect(["STUDY_ENT_AREA", "STUDY_ENT_TODAS", "STUDY_INSTITUICAO"].map(price)).toEqual([
      1_490, 3_990, 990,
    ]);
  });
});
