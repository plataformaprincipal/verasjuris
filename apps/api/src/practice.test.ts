import { AsaasCommerce, AsaasPaymentProvider, DjenProvider, OpenAIStudio } from "@verasjuris/ai";
import {
  legalInsights,
  noticeAlerts,
  organizationCommercialGrants,
  piecePrompts,
  platformStaff,
  practiceRecords,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { CSRF_HEADER, SESSION_COOKIE } from "@verasjuris/security";
import { LISTEN_MODES, PIECE_GROUPS, PIECES } from "@verasjuris/validation";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { fakeAsaas, type Json } from "./asaas.fixtures.js";
import { franchise } from "./modules/ai/governor.js";
import { syncCommercialCatalog } from "./modules/commerce/catalog-sync.js";
import { checkJudgeSearch } from "./modules/practice/judge.js";
import { sendRadar } from "./modules/practice/office.js";
import { call, registerVerified } from "./test-helpers.js";

const TOKEN = "token-de-teste-com-mais-de-32-letras";
type Person = { cookie: string; id: string; org: string };
describe("jurimetria do juiz, fixador, GestaoJuris e peças", () => {
  const email = new MemoryEmailProvider();
  const { state, fetchImpl } = fakeAsaas();
  const options = { apiKey: "$aact_hmlg_x", environment: "sandbox" as const, webhookToken: TOKEN };
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let maria: Person;
  let staff: Person;
  let admin: Person;
  let reply = "";
  let asked = "";
  let heard = "";
  let decisions: Json[] = [];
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
  const path = (rest = "", who = maria) => `/organizations/${who.org}/practice${rest}`;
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
    const studioFetch = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/audio/transcriptions")) return Response.json({ text: heard });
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
      djenProvider: new DjenProvider({
        minIntervalMs: 0,
        maxRetries: 0,
        fetchImpl: (async (url: string) =>
          Response.json({
            count: decisions.length,
            items: new URL(url).searchParams.get("texto")?.startsWith("xqz") ? [] : decisions,
          })) as unknown as typeof fetch,
      }),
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

  const decision = (n: number, judge = "Ana Souza Lima", subject = "plano de saúde") => ({
    id: n,
    data_disponibilizacao: "2026-11-10",
    siglaTribunal: "TJPB",
    tipoDocumento: "Sentença",
    nomeOrgao: "2ª Vara Cível",
    numero_processo: `080000${n}5020268150001`.padEnd(20, "0").slice(0, 20),
    link: "https://comunica.pje.jus.br/x",
    texto: `Trata-se de ação contra ${subject}. Julgo procedente. Indefiro o pedido de danos. ${judge}, Juíza de Direito`,
  });
  const search = {
    judge: "ANA SOUZA LIMA",
    court: "TJPB",
    subject: "planos de saúde",
    caseText: "Cliente teve cirurgia negada pelo plano de saúde sem justificativa por escrito.",
  };
  const report = {
    findings: [{ n: 1, outcome: "partial", point: "Mandou cobrir, sem danos morais." }],
    position: "Costuma mandar cobrir o tratamento e negar o dano moral sem prova [1] [2].",
    arguments: ["Relatório médico detalhado [1]"],
    avoid: ["Dano moral sem prova [2]"],
    evidence: ["Negativa por escrito [3]"],
    petition: `## Dos fatos\n${"O autor teve a cirurgia negada. ".repeat(12)}`,
  };

  it("peças: nome único, grupo certo e roteiro completo", () => {
    expect(PIECES.length).toBeGreaterThan(300);
    expect(new Set(PIECES.map((item) => item.key)).size).toBe(PIECES.length);
    for (const item of PIECES) {
      expect(PIECE_GROUPS[item.group], item.name).toBeTruthy();
      expect(item.prompt.length, item.name).toBeGreaterThan(150);
    }
  });

  it("jurimetria só vende depois de provar que a busca por texto funciona", async () => {
    const product = async () =>
      (await as(maria, "GET", `/organizations/${maria.org}/store`)).products.find(
        (item: Json) => item.sku === "JURIMETRIA_JUIZ",
      );
    expect((await product()).canBuy).toBe(false);
    const provider = (items: Json[]) =>
      new DjenProvider({
        minIntervalMs: 0,
        maxRetries: 0,
        fetchImpl: (async () => Response.json({ count: items.length, items })) as never,
      });
    // Filtro ignorado pelo CNJ: a palavra sem sentido também traz resultado.
    await checkJudgeSearch(database.db, provider([1, 2, 3, 4, 5].map((n) => decision(n))));
    expect((await product()).canBuy).toBe(false);
    decisions = [1, 2, 3, 4, 5].map((n) => decision(n));
    let first = true;
    const good = new DjenProvider({
      minIntervalMs: 0,
      maxRetries: 0,
      fetchImpl: (async () => {
        const items = first ? decisions : [];
        first = false;
        return Response.json({ count: items.length, items });
      }) as never,
    });
    await checkJudgeSearch(database.db, good);
    expect((await product()).canBuy).toBe(true);
  });

  it("sem decisões suficientes não cobra; com elas, a compra abre um relatório só", async () => {
    // Outro juiz e outro assunto ficam de fora mesmo que o CNJ mande junto.
    decisions = [
      ...[1, 2, 3, 4].map((n) => decision(n)),
      decision(5, "Bruno Melo"),
      decision(6, "Ana Souza Lima", "banco"),
    ];
    const poor = await as(maria, "POST", path("/judges"), search, 201);
    expect(poor).toMatchObject({ status: "insufficient", sources: 4, searched: 5, paid: false });
    await as(maria, "POST", path(`/judges/${poor.id}/report`), {}, 409);

    decisions.push(decision(7), decision(8));
    const found = await as(maria, "POST", path("/judges"), search, 201);
    expect(found).toMatchObject({ status: "found", sources: 6, markdown: null });
    await as(maria, "POST", path(`/judges/${found.id}/report`), {}, 402);
    await as(staff, "GET", path(`/judges/${found.id}`), undefined, 404);
    await buy(maria, "JURIMETRIA_JUIZ");
    expect((await as(maria, "GET", path(`/judges/${found.id}`))).paid).toBe(true);

    // Citou decisão que não existe: descarta e a compra continua valendo.
    reply = JSON.stringify({ ...report, position: `${report.position} E também [99].` });
    await as(maria, "POST", path(`/judges/${found.id}/report`), {}, 502);
    reply = JSON.stringify(report);
    const ready = await as(maria, "POST", path(`/judges/${found.id}/report`), {});
    expect(asked).toContain("cirurgia negada");
    expect(ready.status).toBe("ready");
    expect(ready.markdown).toContain("Mandou cobrir");
    expect(ready.markdown).toContain("6 decisões públicas");
    for (const format of ["pdf", "docx"]) {
      const file = await call(
        app,
        "GET",
        `/v1${path(`/judges/${found.id}/${format}`)}`,
        undefined,
        maria.cookie,
      );
      expect(file.statusCode).toBe(200);
      expect(file.rawPayload.length).toBeGreaterThan(1_000);
    }
    const second = await as(maria, "POST", path("/judges"), search, 201);
    expect(second.paid).toBe(false);
    const [row] = await database.db
      .select()
      .from(practiceRecords)
      .where(eq(practiceRecords.id, found.id));
    expect(row!.contentReference).not.toContain("cirurgia");
  });

  const say = async (session: string, who = maria, seconds = 45) => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(2_000)], { type: "audio/webm" }), "a.webm");
    const encoded = new Response(form);
    return app.inject({
      method: "POST",
      url: `/v1${path(`/listen/${session}/audio?seconds=${seconds}`)}`,
      headers: {
        cookie: `${SESSION_COOKIE}=${who.cookie}`,
        [CSRF_HEADER]: "1",
        origin: "http://127.0.0.1:3000",
        "content-type": encoded.headers.get("content-type")!,
      },
      payload: Buffer.from(await encoded.arrayBuffer()),
    });
  };

  it("fixador: avisa, escuta, sugere, encerra e respeita o que foi comprado", async () => {
    expect(Object.keys(LISTEN_MODES)).toEqual(
      expect.arrayContaining(["atendimento", "audiencia", "negociacao", "despacho"]),
    );
    const start = { mode: "audiencia", title: "Audiência da Maria", consent: true };
    await as(maria, "POST", path("/listen"), start, 402);
    await as(maria, "POST", path("/listen"), { ...start, consent: false }, 400);
    await buy(maria, "FIXADOR_AVULSO");
    const session = await as(maria, "POST", path("/listen"), start, 201);
    // A compra avulsa abre um encontro só.
    await as(maria, "POST", path("/listen"), start, 402);

    heard =
      "A testemunha disse que viu o acidente às dez horas, mas antes havia dito que chegou às onze.";
    reply = '{"items":["Pergunte por que o horário mudou."]}';
    const first = await say(session.id);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json()).toMatchObject({
      seconds: 45,
      tips: [{ items: ["Pergunte por que o horário mudou."] }],
    });
    expect((await say(session.id, staff)).statusCode).toBe(404);
    // Silêncio não gasta sugestão.
    heard = "";
    expect((await say(session.id)).json()).toMatchObject({ seconds: 90, lines: [{}] });
    await as(maria, "POST", path(`/listen/${session.id}/notes`), { text: "Juiz pediu o croqui." });
    reply = "## Contradições\nO horário mudou.";
    const done = await as(maria, "POST", path(`/listen/${session.id}/finish`), {});
    expect(asked).toContain("[anotação] Juiz pediu o croqui.");
    expect(done).toMatchObject({ status: "done", strategy: expect.stringContaining("horário") });
    expect((await say(session.id)).statusCode).toBe(409);
    expect(
      (await call(app, "GET", `/v1${path(`/listen/${session.id}/pdf`)}`, undefined, maria.cookie))
        .statusCode,
    ).toBe(200);
    // Mensalidade: para quando os minutos acabam.
    await database.db.insert(organizationCommercialGrants).values({
      organizationId: maria.org,
      skuCode: "FIXADOR_MENSAL",
      featureKey: "listen.minutes",
      limitType: "count",
      limitValue: 2,
      status: "active",
      active: true,
    });
    const month = await as(maria, "POST", path("/listen"), { ...start, mode: "despacho" }, 201);
    heard = "Doutor, o pedido é urgente.";
    expect((await say(month.id, maria, 120)).statusCode).toBe(200);
    expect((await say(month.id)).statusCode).toBe(402);
    expect((await as(maria, "GET", path("/listen"))).minutes).toEqual({ limit: 2, used: 2 });
  });

  it("GestaoJuris: fluxograma e radar só com assinatura", async () => {
    const text = "Cobrança de aluguel atrasado com despejo e acordo possível.";
    await as(maria, "POST", path("/flows"), { title: "Despejo", text }, 402);
    await as(maria, "POST", path("/radar"), { terms: "aluguel" }, 402);
    await database.db.insert(organizationCommercialGrants).values(
      [
        ["gestao.juris", "boolean", 1],
        ["ai.credits_monthly", "credit", 40],
      ].map(([featureKey, limitType, limitValue]) => ({
        organizationId: maria.org,
        skuCode: "GESTAO_JURIS",
        featureKey: featureKey as string,
        limitType: limitType as "boolean",
        limitValue: limitValue as number,
        status: "active",
        active: true,
      })),
    );
    reply = JSON.stringify({
      steps: [
        { id: "1", text: "Notificar", kind: "start", next: [{ to: "2", label: "" }, { to: "9" }] },
        { id: "2", text: "Pagou?", kind: "decision", next: [{ to: "3", label: "Sim" }] },
        { id: "3", text: "Encerrar", kind: "fim" },
      ],
    });
    const flow = await as(maria, "POST", path("/flows"), { title: "Despejo", text }, 201);
    expect(flow.steps[0].next).toEqual([{ to: "2", label: "" }]);
    expect(flow.steps[2].kind).toBe("step");
    flow.steps[2].text = "Arquivar";
    expect(
      (await as(maria, "PUT", path(`/flows/${flow.id}`), { title: "Novo", steps: flow.steps }))
        .steps[2].text,
    ).toBe("Arquivar");
    const panel = await as(maria, "POST", path("/radar"), { terms: "aluguel atrasado" });
    expect(panel).toMatchObject({ open: true, radar: [{ terms: "aluguel atrasado", area: null }] });
    await database.db.update(noticeAlerts).set({ checkedAt: new Date(Date.now() - 86_400_000) });
    await database.db.insert(legalInsights).values({
      source: "stj",
      externalId: "x1",
      areaKey: "locacao",
      title: "REsp 1",
      summary: "LOCAÇÃO. ALUGUEL ATRASADO. DESPEJO.",
      court: "STJ",
      decidedOn: "2026-12-20",
      url: "https://stj.jus.br/x",
    });
    const deps = { db: database.db, email, webOrigin: "http://x" };
    expect(await sendRadar(deps)).toBe(1);
    expect(await sendRadar(deps)).toBe(0);
  });

  it("criador de petições: roteiro da pessoa, travas fixas e minuta no fluxo que já existe", async () => {
    const key = "contestacao_civel";
    const mine = "Escreva em tom direto e comece pelo pedido de improcedência.";
    await as(maria, "PUT", path(`/prompts/${key}`), { prompt: mine });
    expect((await as(maria, "GET", path("/prompts"))).prompts).toEqual({ [key]: mine });
    expect((await as(staff, "GET", path("/prompts", staff))).prompts).toEqual({});
    reply = "# Contestação\n\nExcelentíssimo Juízo.";
    const body = {
      pieceKey: key,
      facts: "O autor cobra dívida já paga em maio, com recibo assinado.",
      key: crypto.randomUUID(),
    };
    const made = await as(maria, "POST", path("/pieces"), body, 201);
    expect(made.draft).toMatchObject({ documentType: "defense", title: "Contestação cível" });
    expect(made.draft.content).toContain("Excelentíssimo");
    expect(asked).toContain("pedido de improcedência");
    expect(asked).toContain("Não invente fato");
    // Clique repetido não escreve de novo nem devolve o crédito já usado.
    await as(maria, "POST", path("/pieces"), body, 409);
    expect((await franchise(database.db, maria.org)).used).toBe(13);
    await as(maria, "DELETE", path(`/prompts/${key}`));
    expect(await database.db.select().from(piecePrompts)).toHaveLength(0);
    await as(
      maria,
      "POST",
      path("/pieces"),
      { ...body, pieceKey: "nada", key: crypto.randomUUID() },
      404,
    );
  });
});
