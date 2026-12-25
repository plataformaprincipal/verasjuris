import { INTEGRATION_CATALOG, OpenAIStudio } from "@verasjuris/ai";
import {
  aiCreditTransactions,
  aiUsage,
  assistantSchedules,
  crmClients,
  hubConnectors,
  notifications,
  organizationCommercialGrants,
  platformStaff,
  seedReferenceData,
  sessions,
  users,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { createMalwareScanner, LocalPrivateStorageProvider } from "@verasjuris/storage";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { CSRF_HEADER } from "@verasjuris/security";
import { call, registerVerified } from "./test-helpers.js";

// biome-ignore lint/suspicious/noExplicitAny: respostas JSON inspecionadas nos testes.
type Json = Record<string, any>;

const say = (text: string, annotations: Json[] = []) => ({
  type: "message",
  content: [{ type: "output_text", text, annotations }],
});
const use = (name: string, args: Json, id = `call_${name}`) => ({
  type: "function_call",
  call_id: id,
  name,
  arguments: JSON.stringify(args),
});

describe("assistente com ferramentas", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let owner: string;
  let stranger: string;
  let org: string;
  let otherOrg: string;
  let ownerId: string;
  let storageRoot: string;
  const sent: Json[] = [];
  /** Respostas combinadas, uma por chamada à OpenAI. */
  let script: Array<Json[] | { status: number; code: string }> = [];
  let n = 0;

  const path = (tail = "", id = org) => `/v1/organizations/${id}/assistant${tail}`;
  const ask = (body: Json, cookie = owner, id = org) => {
    n += 1;
    return call(
      app,
      "POST",
      path("/messages", id),
      { idempotencyKey: `teste-${n}-chave`, ...body },
      cookie,
    );
  };

  beforeAll(async () => {
    storageRoot = await mkdtemp(join(tmpdir(), "vj-assistente-"));
    database = await started;
    await seedReferenceData(database.db);
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)) as Json);
      const next = script.shift() ?? [say("Certo.")];
      if (!Array.isArray(next)) {
        return Response.json({ error: { code: next.code } }, { status: next.status });
      }
      return Response.json({
        model: "gpt-4o-mini",
        status: "completed",
        output: next,
        usage: { input_tokens: 1_000, output_tokens: 200 },
      });
    }) as unknown as typeof fetch;
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      storage: new LocalPrivateStorageProvider(storageRoot),
      malwareScanner: createMalwareScanner(),
      cronSecret: "segredo-do-cron",
      studio: new OpenAIStudio({ apiKey: "teste", fetchImpl }),
    });
    const enter = async (name: string) => {
      const cookie = await registerVerified(app, email, {
        displayName: name,
        email: `${name.toLowerCase()}@exemplo.com`,
      });
      const created = await call(app, "POST", "/v1/organizations", { name: `Org ${name}` }, cookie);
      return { cookie, org: created.json<Json>().organization.id as string };
    };
    ({ cookie: owner, org } = await enter("Dona"));
    ({ cookie: stranger, org: otherOrg } = await enter("Outra"));
    ownerId = (await database.db.query.users.findFirst({
      where: eq(users.email, "dona@exemplo.com"),
    }))!.id;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await database.close();
    await rm(storageRoot, { recursive: true, force: true });
  });

  it("responde, mostra a fonte real e registra custo e crédito", async () => {
    script = [
      [
        say("Veja a lei.", [
          { type: "url_citation", url: "https://www.planalto.gov.br/x", title: "Planalto" },
          { type: "url_citation", url: "javascript:alert(1)", title: "ruim" },
        ]),
      ],
    ];
    const response = await ask({ content: "Qual a lei?", webSearch: true });
    expect(response.statusCode, response.body).toBe(201);
    const { message, credits } = response.json<Json>();
    expect(message.sources).toEqual([{ title: "Planalto", url: "https://www.planalto.gov.br/x" }]);
    expect(credits.monthlyLeft).toBeLessThan(credits.monthly);
    expect(sent.at(-1)!.store).toBe(false);
    const usage = await database.db.select().from(aiUsage);
    expect(usage).toHaveLength(1);
    expect(usage[0]!.estimatedCostMicros).toBeGreaterThan(0);
  });

  it("cadastro vira proposta e só acontece depois do sim, uma única vez", async () => {
    script = [[use("criar_cliente", { nome: "Maria da Silva" })], [say("Deixei pronto.")]];
    const { message } = (await ask({ content: "Cadastre a Maria" })).json<Json>();
    expect(message.actions).toHaveLength(1);
    expect(message.actions[0]).toMatchObject({ status: "proposed" });
    expect(await database.db.select().from(crmClients)).toHaveLength(0);

    const id = message.actions[0].id as string;
    const intruder = await call(app, "POST", path(`/actions/${id}/approve`), {}, stranger);
    expect(intruder.statusCode).toBeGreaterThanOrEqual(400);
    const done = await call(app, "POST", path(`/actions/${id}/approve`), {}, owner);
    expect(done.statusCode, done.body).toBe(200);
    expect(await database.db.select().from(crmClients)).toHaveLength(1);
    const again = await call(app, "POST", path(`/actions/${id}/approve`), {}, owner);
    expect(again.statusCode).toBe(409);
  });

  it("todas as ações propostas funcionam de verdade", async () => {
    const [client] = await database.db.select().from(crmClients);
    const approve = async (tool: string, args: Json) => {
      script = [[use(tool, args)], [say("Pronto para confirmar.")]];
      const reply = (await ask({ content: "Faça isso" })).json<Json>();
      const action = reply.message.actions[0];
      expect(action, JSON.stringify(sent.at(-1)!.input.at(-1))).toBeTruthy();
      const result = await call(app, "POST", path(`/actions/${action.id}/approve`), {}, owner);
      expect(result.statusCode, `${tool}: ${result.body}`).toBe(200);
      expect(result.json<Json>().status, `${tool}: ${result.body}`).toBe("done");
    };
    await approve("criar_caso", { titulo: "Ação de cobrança", clienteId: client!.id });
    await approve("criar_tarefa", { titulo: "Ligar", vence: "2027-01-20T14:00:00-03:00" });
    await approve("criar_prazo", {
      titulo: "Contestação",
      inicio: "2027-01-10",
      vence: "2027-01-30T23:59:00-03:00",
    });
    await approve("criar_compromisso", {
      titulo: "Audiência",
      inicio: "2027-01-20T14:00:00-03:00",
      fim: "2027-01-20T15:00:00-03:00",
      tipo: "hearing",
    });
    // E as leituras enxergam o que foi criado.
    const reads: Array<[string, Json, string]> = [
      ["buscar_clientes", { busca: "Maria" }, "Maria da Silva"],
      ["buscar_casos", {}, "Ação de cobrança"],
      ["listar_tarefas", {}, "Ligar"],
      ["listar_prazos", { dias: 365 }, "Contestação"],
      ["listar_agenda", { dias: 365 }, "Audiência"],
      ["buscar_processos", {}, "items"],
      ["buscar_documentos", {}, "items"],
    ];
    for (const [tool, args, expected] of reads) {
      script = [[use(tool, args)], [say("Achei.")]];
      expect((await ask({ content: "Procure" })).statusCode).toBe(201);
      const output = sent.at(-1)!.input.at(-1);
      expect(output.type).toBe("function_call_output");
      expect(output.output, tool).toContain(expected);
    }
  });

  it("gera arquivo de verdade, para baixar", async () => {
    script = [
      [
        use("criar_arquivo", {
          format: "docx",
          title: "Contrato de honorários",
          markdown: "# Contrato\n\nTexto com [NOME].",
        }),
      ],
      [say("Aqui está. Revise antes de usar.")],
    ];
    const response = await ask({ content: "Faça um contrato" });
    const file = response.json<Json>().message.files[0];
    expect(file, JSON.stringify(sent.at(-1)!.input.at(-1))).toMatchObject({ format: "docx" });
    const download = await call(
      app,
      "GET",
      `/v1/organizations/${org}/documents/${file.documentId}/download`,
      undefined,
      owner,
    );
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload.subarray(0, 2).toString()).toBe("PK");
  });

  it("junta arquivo enviado em partes, só de quem enviou", async () => {
    const uploadId = "11111111-1111-4111-8111-111111111111";
    const content = `Contrato. ${"linha de texto. ".repeat(400)}`;
    const half = Math.floor(content.length / 2);
    const part = (index: number, text: string, cookie = owner) =>
      app.inject({
        method: "POST",
        url: `/v1/organizations/${org}/uploads/${uploadId}/parts/${index}`,
        headers: {
          [CSRF_HEADER]: "1",
          cookie: `vj_session=${cookie}`,
          "content-type": "multipart/form-data; boundary=xx",
        },
        payload: `--xx\r\nContent-Disposition: form-data; name="file"; filename="p"\r\nContent-Type: application/octet-stream\r\n\r\n${text}\r\n--xx--\r\n`,
      });
    expect((await part(0, "x", stranger)).statusCode).toBeGreaterThanOrEqual(403);
    const sentPart = await part(0, content.slice(0, half));
    expect(sentPart.statusCode, sentPart.body).toBe(201);
    expect((await part(1, content.slice(half))).statusCode).toBe(201);
    const document = await call(
      app,
      "POST",
      `/v1/organizations/${org}/documents`,
      { title: "Grande", ownerType: "organization", ownerId: org },
      owner,
    );
    const id = (document.json<Json>().document ?? document.json<Json>()).id as string;
    const join = () =>
      call(
        app,
        "POST",
        `/v1/organizations/${org}/documents/${id}/versions`,
        { uploadId, parts: 2, filename: "Petição – nova.txt", mimetype: "text/plain" },
        owner,
      );
    const joined = await join();
    expect(joined.statusCode, joined.body).toBe(201);
    const file = await call(
      app,
      "GET",
      `/v1/organizations/${org}/documents/${id}/download`,
      undefined,
      owner,
    );
    expect(file.statusCode).toBe(200);
    expect(file.body).toBe(content);
    // As partes são apagadas ao juntar.
    expect((await join()).statusCode).toBe(400);
  });

  it("especialista só com assinatura; usa método e ferramentas próprias", async () => {
    const refused = await ask({ content: "Faça um simulado", specialist: "AI_ESTUDOS" });
    expect(refused.statusCode).toBeGreaterThanOrEqual(400);
    expect(refused.body).toContain("não está ativo");
    await database.db.insert(organizationCommercialGrants).values({
      organizationId: org,
      skuCode: "AI_ESTUDOS",
      featureKey: "module.AI_ESTUDOS",
      limitType: "boolean",
      limitValue: 1,
      status: "active",
      active: true,
    });
    const quiz = {
      titulo: "Civil",
      questoes: [
        {
          enunciado: "A capacidade plena começa aos:",
          alternativas: ["16 anos", "18 anos"],
          correta: 1,
          explicacao: "Código Civil, art. 5º.",
        },
      ],
    };
    script = [[use("mostrar_simulado", quiz)], [say("Responda na tela.")]];
    const reply = await ask({ content: "Faça um simulado", specialist: "AI_ESTUDOS" });
    expect(reply.statusCode, reply.body).toBe(201);
    const { message, conversationId } = reply.json<Json>();
    expect(message.quizzes).toEqual([quiz]);
    expect(sent.at(-1)!.instructions).toContain("Veras Estudos");
    const names = sent.at(-1)!.tools.map((item: Json) => item.name);
    expect(names).toContain("mostrar_simulado");
    expect(names).not.toContain("estatistica_processos");
    const overview = (await call(app, "GET", path(), undefined, owner)).json<Json>();
    expect(overview.modules).toEqual(["AI_ESTUDOS"]);
    expect(overview.conversations.find((i: Json) => i.id === conversationId).specialist).toBe(
      "AI_ESTUDOS",
    );
    // Conversa comum não ganha a ferramenta, nem se a IA tentar.
    script = [[use("mostrar_simulado", quiz)], [say("Não consigo.")]];
    const plain = (await ask({ content: "Simulado" })).json<Json>();
    expect(plain.message.quizzes).toEqual([]);
    // Assinatura vencida: a conversa continua, sem o especialista.
    await database.db.update(organizationCommercialGrants).set({ active: false });
    expect((await ask({ content: "Continue", conversationId })).statusCode).toBe(201);
    expect(sent.at(-1)!.instructions).not.toContain("Veras Estudos");
  });

  it("ferramentas dos especialistas leem o escritório de verdade", async () => {
    await database.db.insert(organizationCommercialGrants).values(
      (
        [
          ["module.AI_AGENT", "boolean", 1],
          ["ai.credits_monthly", "credit", 1_250],
        ] as const
      ).map(([featureKey, limitType, limitValue]) => ({
        organizationId: org,
        skuCode: "AI_AGENT",
        featureKey,
        limitType,
        limitValue,
        status: "active",
        active: true,
      })),
    );
    const reads: Array<[string, Json, string]> = [
      ["listar_intimacoes", {}, "items"],
      ["listar_contratos", {}, "items"],
      ["listar_funil", {}, "items"],
      ["calcular", { conta: "10 * 3" }, "30"],
      ["calcular_prazo", { disponibilizadoEm: "2026-11-09", dias: 5 }, "vencimento"],
      ["painel_escritorio", { area: "legal", inicio: "2026-01-01", fim: "2026-12-31" }, "legal"],
      ["consultar_andamentos", { numero: "0000001-02.2026.8.15.0001" }, "fora do ar"],
    ];
    for (const [tool, args, expected] of reads) {
      script = [[use(tool, args)], [say("Pronto.")]];
      expect((await ask({ content: "Veja", specialist: "AI_AGENT" })).statusCode).toBe(201);
      expect(sent.at(-1)!.input.at(-1).output, tool).toContain(expected);
    }
  });

  it("falha do fornecedor devolve o crédito", async () => {
    const left = async () =>
      (await call(app, "GET", path(), undefined, owner)).json<Json>().credits.monthlyLeft;
    const before = await left();
    script = [{ status: 429, code: "insufficient_quota" }];
    const response = await ask({ content: "Oi" });
    expect(response.statusCode).toBeGreaterThanOrEqual(500);
    expect(response.body).toContain("sem saldo");
    expect(await left()).toBe(before);
  });

  it("isola conversas entre pessoas e organizações", async () => {
    const { conversations } = (await call(app, "GET", path(), undefined, owner)).json<Json>();
    const id = conversations[0].id as string;
    for (const url of [
      path(`/conversations/${id}/messages`),
      path(`/conversations/${id}/messages`, otherOrg),
    ]) {
      expect((await call(app, "GET", url, undefined, stranger)).statusCode).toBeGreaterThanOrEqual(
        403,
      );
    }
    const cross = await ask({ content: "Oi", conversationId: id }, stranger, otherOrg);
    expect(cross.statusCode).toBe(404);
  });

  it("projeto, memória e apagar conversa", async () => {
    const projects = await call(
      app,
      "POST",
      path("/projects"),
      { name: "Trabalhista", instructions: "Cite a CLT." },
      owner,
    );
    expect(projects.statusCode, projects.body).toBe(201);
    await call(app, "PUT", path("/memory"), { enabled: true, content: "Prefiro listas." }, owner);
    const reply = await ask({
      content: "Olá",
      projectId: projects.json<Json>().projects[0].id,
    });
    expect(reply.statusCode, reply.body).toBe(201);
    expect(sent.at(-1)!.instructions).toContain("Cite a CLT.");
    expect(sent.at(-1)!.instructions).toContain("Prefiro listas.");
    const id = reply.json<Json>().conversationId as string;
    expect(
      (await call(app, "DELETE", path(`/conversations/${id}`), undefined, owner)).statusCode,
    ).toBe(200);
    expect(
      (await call(app, "GET", path(`/conversations/${id}/messages`), undefined, owner)).statusCode,
    ).toBe(404);
  });

  it("rotina agendada roda, avisa e encerra a sessão usada", async () => {
    const created = await call(
      app,
      "POST",
      path("/schedules"),
      {
        title: "Resumo da manhã",
        prompt: "Liste meus prazos da semana.",
        cadence: "daily",
        hour: 8,
      },
      owner,
    );
    expect(created.statusCode, created.body).toBe(201);
    await database.db.update(assistantSchedules).set({ nextRunAt: new Date(Date.now() - 1_000) });
    script = [[use("listar_prazos", { dias: 30 })], [say("Você tem 1 prazo.")]];
    const run = async () =>
      app.inject({
        method: "GET",
        url: "/cron/platform-check",
        headers: { authorization: "Bearer segredo-do-cron" },
      });
    const first = await run();
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json<Json>().schedules).toEqual({ ran: 1, failed: 0 });
    expect((await run()).json<Json>().schedules).toEqual({ ran: 0, failed: 0 });
    const notes = await database.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, ownerId));
    expect(notes.some((item) => item.title.includes("Resumo da manhã"))).toBe(true);
    const open = await database.db.select().from(sessions).where(eq(sessions.userId, ownerId));
    const routine = open.filter((item) => item.userAgent?.includes("rotina"));
    expect(routine).toHaveLength(1);
    expect(routine[0]!.revokedAt).not.toBeNull();
  });

  it("os tetos seguram o gasto e o Admin controla", async () => {
    await database.db.insert(platformStaff).values({
      userId: ownerId,
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
    const get = await call(app, "GET", "/v1/platform/ai", undefined, owner);
    expect(get.statusCode, get.body).toBe(200);
    const { report } = get.json<Json>();
    expect(report.monthMicros).toBeGreaterThan(0);
    const paused = await call(
      app,
      "PUT",
      "/v1/platform/ai",
      { ...report.settings, enabled: false },
      owner,
    );
    expect(paused.statusCode, paused.body).toBe(200);
    const calls = sent.length;
    expect((await ask({ content: "Oi" })).body).toContain("pausada");
    const capped = { ...report.settings, caps: { ...report.settings.caps, userDayMicros: 1 } };
    await call(app, "PUT", "/v1/platform/ai", capped, owner);
    expect((await ask({ content: "Oi" })).body).toContain("limite de IA de hoje");
    expect(sent).toHaveLength(calls);
    expect((await call(app, "GET", "/v1/platform/ai", undefined, stranger)).statusCode).toBe(403);
    expect((await database.db.select().from(aiCreditTransactions)).length).toBeGreaterThan(5);
  });
});

describe("demonstrações da página inicial", () => {
  it("calcula prazo real e limita consultas por visitante", async () => {
    const database = await createTestDatabase();
    await seedReferenceData(database.db);
    await database.db
      .insert(hubConnectors)
      .values(
        INTEGRATION_CATALOG.filter((item) => ["camara", "receita_cnpj"].includes(item.key)).map(
          (item) => ({
            ...item,
            status: "operational" as const,
          }),
        ) as never,
      )
      .onConflictDoUpdate({ target: hubConnectors.key, set: { status: "operational" } });
    let calls = 0;
    const app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email: new MemoryEmailProvider(),
      integrationHub: {
        liveCalls: true,
        transport: async (request: { url: string }) => {
          const url = String(request.url);
          if (url.includes("establishments")) {
            const status = url.endsWith("0191") ? 404 : 200;
            // Formato real da fonte, conferido em 25/12/2026.
            const body = url.endsWith("0108")
              ? {
                  incorporationDate: "2025-09-25",
                  company: {
                    legalName: "EMPRESA DE TESTE LTDA",
                    tradeName: "Teste",
                    status: { code: "ACTIVE", label: "Ativa" },
                    size: { code: "SMALL", label: "Empresa de Pequeno Porte" },
                    primaryActivity: { code: "5620101", label: "Refeições para empresas" },
                    address: { city: "João Pessoa", state: "PB" },
                  },
                }
              : { formato: "novo" };
            return { status, headers: {}, body: JSON.stringify(body) } as never;
          }
          calls += 1;
          return {
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              dados: [{ id: 1, siglaTipo: "PL", numero: 2338, ano: 2023, ementa: "IA" }],
            }),
          } as never;
        },
      },
    });
    const term = await call(app, "GET", "/v1/public/demo/prazo?disponibilizado=2026-12-17&dias=15");
    expect(term.statusCode, term.body).toBe(200);
    // Recesso: de 20/12 a 20/01 o prazo não corre.
    expect(term.json<Json>().dueOn > "2027-01-20").toBe(true);
    const body = { sigla: "PL", numero: "2338", ano: "2023" };
    const first = await call(app, "POST", "/v1/public/demo/consultas/proposicao", body);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json<Json>().items[0].title).toBe("PL 2338/2023");
    expect(
      (await call(app, "POST", "/v1/public/demo/consultas/proposicao", { ...body, ano: "x" }))
        .statusCode,
    ).toBe(400);
    const company = (cnpj: string) => call(app, "POST", "/v1/public/demo/consultas/cnpj", { cnpj });
    expect((await company("62.898.191/0001-08")).json<Json>().items[0]).toEqual({
      title: "EMPRESA DE TESTE LTDA",
      href: null,
      fields: [
        { label: "Nome fantasia", value: "Teste" },
        { label: "Situação", value: "Ativa" },
        { label: "Aberta em", value: "25/09/2025" },
        { label: "Atividade", value: "Refeições para empresas" },
        { label: "Porte", value: "Empresa de Pequeno Porte" },
        { label: "Cidade", value: "João Pessoa, PB" },
      ],
    });
    expect((await company("00000000000191")).json<Json>().items).toEqual([]);
    // Resposta que não sabemos ler vira erro visível, nunca "nada encontrado".
    expect((await company("11222333000181")).statusCode).toBeGreaterThanOrEqual(500);
    await database.db.execute(
      sql`update platform_settings set value = '{"uses": 10}' where key like 'public_use:%'`,
    );
    const over = await call(app, "POST", "/v1/public/demo/consultas/proposicao", body);
    expect(over.statusCode).toBe(429);
    expect(calls).toBe(1);
    await app.close();
    await database.close();
  }, 60_000);
});
