import { AsaasCommerce, AsaasPaymentProvider, DjenProvider, OpenAIStudio } from "@verasjuris/ai";
import {
  legalInsights,
  noticeAlerts,
  organizationCommercialGrants,
  piecePrompts,
  platformStaff,
  practiceRecords,
  publicDecisions,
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
import { checkCoverage, type SourceDeps } from "./modules/strategic/sources.js";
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
  let reply: string | ((body: string) => string) = "";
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
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: typeof reply === "string" ? reply : reply(asked),
                annotations: [],
              },
            ],
          },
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
    texto: `Trata-se de processo contra ${subject}. Julgo procedente. Indefiro o pedido de danos. ${judge}, Juíza de Direito`,
  });
  const search = {
    role: "juiz",
    body: "TJPB",
    name: "ANA SOUZA LIMA",
    subject: "planos de saúde",
    caseText: "Cliente teve cirurgia negada pelo plano de saúde sem justificativa por escrito.",
  };
  const reading = {
    items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({
      n,
      outcome: n === 2 ? "denied" : "granted",
      point: "Mandou cobrir, sem danos morais.",
      grounds: ["Relatório médico basta"],
      accepted: ["Urgência"],
      refused: ["Dano moral sem prova"],
      evidence: ["documento", n === 2 ? "ausencia" : "pericia"],
    })),
  };
  const report = {
    headline: "Manda cobrir o tratamento quando há relatório médico.",
    position: "Costuma mandar cobrir o tratamento e negar o dano moral sem prova [1] [2].",
    patterns: ["Exige relatório médico [1]"],
    works: ["Relatório médico detalhado [1]"],
    avoid: ["Dano moral sem prova [2]"],
    evidence: ["Negativa por escrito [3]"],
    tone: "Direto, com o pedido no começo.",
    approach: "Abra com a urgência e junte o relatório médico atualizado.",
    themes: [{ label: "Urgência", items: ["Prazo do médico"] }],
  };
  /** A leitura em lotes e a síntese são pedidos diferentes à IA. */
  const scripted = (final: unknown) => (body: string) =>
    JSON.stringify(body.includes("extrai dados objetivos") ? reading : final);

  it("peças: nome único, grupo certo e roteiro completo", () => {
    expect(PIECES.length).toBeGreaterThan(300);
    expect(new Set(PIECES.map((item) => item.key)).size).toBe(PIECES.length);
    for (const item of PIECES) {
      expect(PIECE_GROUPS[item.group], item.name).toBeTruthy();
      expect(item.prompt.length, item.name).toBeGreaterThan(150);
    }
  });

  const product = async (sku: string) =>
    (await as(maria, "GET", `/organizations/${maria.org}/store`)).products.find(
      (item: Json) => item.sku === sku,
    );
  const source = (extra: Partial<SourceDeps> = {}): SourceDeps => ({
    db: database.db,
    djen: new DjenProvider({
      minIntervalMs: 0,
      maxRetries: 0,
      fetchImpl: (async (url: string) => {
        const court = new URL(url).searchParams.get("siglaTribunal");
        const items = court === "TJPB" ? [1, 2, 3, 4, 5].map((n) => decision(n)) : [];
        return Response.json({ count: items.length, items });
      }) as never,
    }),
    studio: null,
    fetchImpl: (async () => new Response("{}", { status: 503 })) as never,
    liveCalls: true,
    ...extra,
  });

  it("jurimetria só vende e só pesquisa no órgão que respondeu de verdade", async () => {
    expect((await product("JURIMETRIA_JUIZ")).canBuy).toBe(false);
    await as(maria, "POST", path("/judges"), search, 409);
    expect(await checkCoverage(source(), 200)).toContain("1 de ");
    expect((await product("JURIMETRIA_JUIZ")).canBuy).toBe(true);
    const { available } = await as(maria, "GET", path("/judges"));
    // MP da Paraíba usa o mesmo Diário do TJPB; o do Acre não respondeu.
    expect(available).toMatchObject({ TJPB: true, MPPB: true, TJAC: false, TST: false, STF: true });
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
    // Papel e órgão precisam combinar, e advogado é só pela OAB.
    await as(maria, "POST", path("/judges"), { ...search, role: "promotor" }, 400);
    await as(maria, "POST", path("/judges"), { ...search, role: "advogado" }, 400);

    decisions.push(decision(7), decision(8));
    const found = await as(maria, "POST", path("/judges"), search, 201);
    expect(found).toMatchObject({ status: "found", sources: 6, markdown: null, card: null });
    await as(maria, "POST", path(`/judges/${found.id}/report`), {}, 402);
    await as(staff, "GET", path(`/judges/${found.id}`), undefined, 404);
    await buy(maria, "JURIMETRIA_JUIZ");
    expect((await as(maria, "GET", path(`/judges/${found.id}`))).paid).toBe(true);

    // Citou decisão que não existe: descarta e a compra continua valendo.
    reply = scripted({ ...report, position: `${report.position} E também [99].` });
    await as(maria, "POST", path(`/judges/${found.id}/report`), {}, 502);
    reply = scripted(report);
    const ready = await as(maria, "POST", path(`/judges/${found.id}/report`), {});
    expect(asked).toContain("cirurgia negada");
    expect(ready).toMatchObject({ status: "ready", card: { headline: report.headline } });
    // A conta é do servidor: 5 de 6 acolheram, com a faixa de 95%.
    expect(ready.markdown).toContain("83,3%");
    expect(ready.markdown).toContain("Faixa provável, 95%");
    expect(ready.markdown).toContain("Mandou cobrir");
    for (const format of ["pdf", "docx"]) {
      const file = await call(
        app,
        "GET",
        `/v1${path(`/judges/${found.id}/report/${format}`)}`,
        undefined,
        maria.cookie,
      );
      expect(file.statusCode).toBe(200);
      expect(file.rawPayload.length).toBeGreaterThan(1_000);
    }
    // A petição é cobrada à parte.
    await as(maria, "POST", path(`/judges/${found.id}/petition`), {}, 402);
    await buy(maria, "JURIMETRIA_PETICAO");
    reply = `# Petição\n\n${"O autor teve a cirurgia negada. ".repeat(30)}`;
    const petition = await as(maria, "POST", path(`/judges/${found.id}/petition`), {});
    expect(petition.petition).toContain("cirurgia negada");
    const second = await as(maria, "POST", path("/judges"), search, 201);
    expect(second).toMatchObject({ paid: false, petitionPaid: false });
    const [row] = await database.db
      .select()
      .from(practiceRecords)
      .where(eq(practiceRecords.id, found.id));
    expect(row!.contentReference).not.toContain("cirurgia");
    // A base própria guarda a decisão pública e o que foi lido, nunca o caso do cliente.
    const base = await database.db.select().from(publicDecisions);
    expect(base.filter((item) => item.outcome === "granted").length).toBeGreaterThan(3);
    expect(JSON.stringify(base)).not.toContain("cirurgia negada");
  });

  it("portais próprios: TST, TCU, CARF e site oficial entram com a origem certa", async () => {
    const { collect } = await import("./modules/strategic/sources.js");
    const { findBody } = await import("@verasjuris/validation");
    const long =
      "O recurso não merece provimento porque a prova dos autos é clara e suficiente. ".repeat(3);
    const fetchImpl = (async (url: string) => {
      if (url.includes("tst.jus.br")) {
        return Response.json({
          totalRegistros: 1,
          registros: [
            {
              registro: {
                id: "t1",
                nomRelator: "Carla Reis",
                numFormatado: "RR 1",
                dtaJulgamento: "2026-10-01",
                ementa: long,
                txtInteiroTeor: "removido no backend",
                inteiroTeorHtml: `<p>${long}</p>`,
              },
            },
          ],
        });
      }
      if (url.includes("documentosResumidos")) {
        return Response.json({
          quantidadeEncontrada: 9,
          documentos: [
            {
              KEY: "K1",
              RELATOR: "CARLA REIS",
              TITULO: "Acórdão 1/2026",
              DATASESSAO: "02/12/2026",
            },
          ],
        });
      }
      if (url.includes("tcu.gov.br")) return Response.json({ documentos: [{ SUMARIO: long }] });
      return Response.json({
        response: {
          numFound: 1,
          docs: [
            {
              id: "c1",
              numero_processo_s: "1",
              numero_decisao_s: "2",
              ementa_s: long,
              dt_sessao_tdt: "2026-09-01T00:00:00Z",
            },
          ],
        },
      });
    }) as never;
    const query = (body: string) => ({
      body: findBody(body)!,
      role: "ministro" as const,
      name: "Carla Reis",
      subject: "prova",
      months: 12,
      most: 10,
    });
    for (const [body, date] of [
      ["TST", "2026-10-01"],
      ["TCU", "2026-12-02"],
      ["CARF", "2026-09-01"],
    ] as const) {
      const found = await collect(source({ fetchImpl }), query(body));
      expect(found.decisions[0], body).toMatchObject({ court: body, date });
    }
    // Site oficial: endereço de fora ou que a busca não abriu é descartado.
    const url = "https://www.stf.jus.br/decisao/1";
    const studio = {
      respond: async () => ({
        text: JSON.stringify({
          items: [url, "https://blog.exemplo.com/1", "https://www.stf.jus.br/inventada"].map(
            (item, i) => ({ process: `RE ${i}`, date: "2026-08-01", url: item, text: long }),
          ),
        }),
        sources: [
          { url, title: "x" },
          { url: "https://blog.exemplo.com/1", title: "y" },
        ],
        usage: { model: "gpt-4o-mini", inputTokens: 1, outputTokens: 1, searches: 1 },
      }),
    } as never;
    const web = await collect(source({ studio }), query("STF"));
    expect(web.decisions.map((item) => item.url)).toEqual([url]);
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
    const own = {
      name: "Avaria com seguro",
      area: "Marítimo",
      documentType: "initial_petition",
      prompt: "Comece pela vistoria e termine com o protesto.",
    };
    await as(maria, "POST", path("/my-pieces"), { ...own, name: "Outra" }, 201);
    const desk = await as(maria, "POST", path("/my-pieces"), own, 201);
    expect(desk.mine.map((item: Json) => item.name)).toEqual(["Avaria com seguro", "Outra"]);
    const mineKey = desk.mine[0].key;
    const custom = await as(
      maria,
      "POST",
      path("/pieces"),
      { ...body, pieceKey: mineKey, key: crypto.randomUUID() },
      201,
    );
    expect(custom.draft).toMatchObject({ title: own.name, documentType: "initial_petition" });
    expect(asked).toContain("termine com o protesto");
    await as(
      staff,
      "POST",
      path("/pieces", staff),
      { ...body, pieceKey: mineKey, key: crypto.randomUUID() },
      404,
    );
    const file = await as(
      maria,
      "GET",
      `/organizations/${maria.org}/legal-drafts/${custom.draft.id}/export?format=pdf`,
    );
    expect(Buffer.from(file.body, "base64").subarray(0, 4).toString()).toBe("%PDF");
    await as(maria, "DELETE", path(`/my-pieces/${desk.mine[0].id}`));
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
