import { AsaasCommerce, AsaasPaymentProvider, DjenProvider, OpenAIStudio } from "@verasjuris/ai";
import {
  courts,
  judicialMovements,
  judicialProcesses,
  notifications,
  partnerAccounts,
  platformStaff,
  practiceRecords,
  publicDecisions,
  seedReferenceData,
  strategicOpportunities,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import {
  settlementMath,
  STRATEGIC_TOOLS,
  TOPIC_BODIES,
  toolSku,
  type StrategicTool,
} from "@verasjuris/validation";
import { createMalwareScanner, LocalPrivateStorageProvider } from "@verasjuris/storage";
import { eq } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { zipSync, strToU8 } from "fflate";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { fakeAsaas, type Json } from "./asaas.fixtures.js";
import { syncCommercialCatalog } from "./modules/commerce/catalog-sync.js";
import { fileFacts } from "./modules/strategic/forensics.js";
import { flagLaw } from "./modules/strategic/tools.js";
import { trackProcesses } from "./modules/matters/tracking.js";
import { refreshTwins } from "./modules/strategic/central.js";
import { call, registerVerified } from "./test-helpers.js";

const TOKEN = "token-de-teste-com-mais-de-32-letras";
type Person = { cookie: string; id: string; org: string };

/** Resposta mínima e válida para cada ferramenta, com citação de fonte quando ela é exigida. */
const answerFor = (tool: StrategicTool, cite: string) =>
  JSON.stringify({
    ...Object.fromEntries(
      tool.sections.map((part) => [
        part.key,
        {
          text: `Leitura do ponto ${cite}`,
          list: [`Conferir a prova ${cite}`],
          table: [part.columns?.map((name) => (name.includes("R$") ? "1500" : `Dado ${cite}`))],
          mind: { center: "Caso", branches: [{ label: "Provas", items: ["Laudo"] }] },
          graph: { links: [["Empresa A", "Fulano", "Sócio, 2024, contrato"]] },
        }[part.type],
      ]),
    ),
    oportunidades: [
      {
        title: "Crédito a conferir",
        basis: "CTN, art. 165",
        risk: "medio",
        value: 1500,
        due: null,
      },
    ],
  });

describe("Strategic Intelligence", () => {
  const email = new MemoryEmailProvider();
  const { state, fetchImpl } = fakeAsaas();
  const options = { apiKey: "$aact_hmlg_x", environment: "sandbox" as const, webhookToken: TOKEN };
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let maria: Person;
  let joao: Person;
  let admin: Person;
  let root: string;
  let events = 0;
  let broken = false;
  let calls = 0;
  let asked = "";

  const as = async (
    who: Person,
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: Json,
    expected = 0,
  ) => {
    const res = await call(app, method, `/v1${path}`, body, who.cookie);
    if (expected) expect(res.statusCode, `${path}: ${res.body}`).toBe(expected);
    else expect(res.statusCode, `${path}: ${res.body}`).toBeLessThan(300);
    return res.json<Json>();
  };
  const at = (rest = "", who = maria) => `/organizations/${who.org}/strategic${rest}`;
  const buy = async (who: Person, sku: string, interval = "one_time") => {
    await as(
      who,
      "POST",
      `/organizations/${who.org}/store/orders`,
      {
        sku,
        interval,
        paymentMethod: "pix",
        payerName: "Maria Silva",
        payerDocument: "529.982.247-25",
        acceptTerms: true,
        idempotencyKey: `compra-${Math.random()}`,
      },
      201,
    );
    const paid = await app.inject({
      method: "POST",
      url: "/v1/webhooks/payments/asaas",
      headers: { "asaas-access-token": TOKEN },
      payload: {
        id: `evt_s${++events}`,
        event: "PAYMENT_RECEIVED",
        payment: { ...[...state.payments.values()].at(-1)!, status: "RECEIVED" },
      },
    });
    expect(paid.statusCode, paid.body).toBeLessThan(300);
  };
  const upload = async (who: Person, name: string, data: Buffer, type = "text/plain") => {
    const made = await as(who, "POST", `/organizations/${who.org}/documents`, {
      title: name,
      ownerType: "organization",
      ownerId: who.org,
      documentKind: "other",
    });
    const id = made.document.id as string;
    const mark = "----vj";
    const sent = await app.inject({
      method: "POST",
      url: `/v1/organizations/${who.org}/documents/${id}/versions`,
      headers: {
        "content-type": `multipart/form-data; boundary=${mark}`,
        cookie: `vj_session=${who.cookie}`,
        "x-verasjuris-request": "1",
      },
      payload: Buffer.concat([
        Buffer.from(
          `--${mark}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`,
        ),
        data,
        Buffer.from(`\r\n--${mark}--\r\n`),
      ]),
    });
    expect(sent.statusCode, sent.body).toBeLessThan(300);
    return id;
  };
  const values = (tool: StrategicTool) =>
    Object.fromEntries(
      tool.fields.map((field) => [
        field.key,
        field.options?.[0] ??
          {
            text: "plano de saúde",
            long: "Cliente teve cirurgia negada pelo plano sem justificativa por escrito.",
            number: "12",
            money: "50000",
            date: "2026-01-10",
            court: "TJPB",
            cnpj: "",
            select: "",
          }[field.type],
      ]),
    );

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "vj-si-"));
    database = await createTestDatabase();
    await seedReferenceData(database.db);
    await syncCommercialCatalog(database.db);
    const studioFetch = (async (_url: string, init?: RequestInit) => {
      calls += 1;
      asked = String(init?.body);
      const body = JSON.parse(asked) as Json;
      const rules = String(body.instructions);
      const tool = STRATEGIC_TOOLS.find((item) => rules.includes(`a ferramenta "${item.name}"`));
      const text = broken
        ? "não sei"
        : tool
          ? answerFor(tool, tool.uses.includes("decisoes") ? "[1]" : "")
          : rules.includes("extrai dados objetivos")
            ? JSON.stringify({
                items: Array.from({ length: 10 }, (_, i) => ({
                  n: i + 1,
                  outcome: i === 1 ? "denied" : "granted",
                  point: "Mandou cobrir.",
                  evidence: ["pericia"],
                })),
              })
            : rules.includes("Resuma os documentos")
              ? "Fatos em ordem [D1]."
              : JSON.stringify({
                  role: "Juiz",
                  text: "Qual prova o senhor tem da negativa? CPC, art. 9999.",
                });
      return Response.json({
        model: "gpt-4o",
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text, annotations: [] }] }],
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
        fetchImpl: (async () =>
          Response.json({
            count: 7,
            items: [1, 2, 3, 4, 5, 6, 7].map((n) => ({
              id: n,
              data_disponibilizacao: `2026-1${n % 2}-1${n}`,
              siglaTribunal: "TJPB",
              tipoDocumento: "Sentença",
              nomeOrgao: "2ª Vara Cível",
              numero_processo: `080000${n}5020268150001`.padEnd(20, "0").slice(0, 20),
              texto: "Ação contra plano de saúde. Julgo procedente o pedido.",
            })),
          })) as unknown as typeof fetch,
      }),
      storage: new LocalPrivateStorageProvider(root),
      malwareScanner: createMalwareScanner(),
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
    joao = await person("Joao");
    admin = await person("Adela");
    await database.db
      .insert(platformStaff)
      .values({ userId: admin.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
    await as(admin, "POST", "/platform/finance/check", { connectWebhook: true });
    await as(admin, "POST", "/platform/finance/sales", { open: true, confirm: true });
  }, 90_000);
  afterAll(async () => {
    await app.close();
    await database.close();
    await rm(root, { recursive: true, force: true });
  });

  it("cobra só depois de haver material e devolve a compra se a IA falhar", async () => {
    const tool = STRATEGIC_TOOLS.find((item) => item.key === "evidence")!;
    const run = { tool: "evidence", values: values(tool) };
    const poor = await as(
      maria,
      "POST",
      at("/runs"),
      { ...run, values: { ...run.values, assunto: "usucapião rural" } },
      201,
    );
    expect(poor.status).toBe("insufficient");
    await as(maria, "POST", at(`/runs/${poor.id}/report`), {}, 409);
    await as(
      maria,
      "POST",
      at("/runs"),
      { ...run, values: { ...run.values, tribunal: "CARF" } },
      400,
    );

    const ready = await as(maria, "POST", at("/runs"), run, 201);
    expect(ready).toMatchObject({ status: "draft", sources: 7, allowed: false, markdown: null });
    await as(maria, "POST", at(`/runs/${ready.id}/report`), {}, 402);
    await as(joao, "GET", at(`/runs/${ready.id}`, joao), undefined, 404);

    await buy(maria, "SI_EVIDENCE");
    broken = true;
    await call(app, "POST", `/v1${at(`/runs/${ready.id}/report`)}`, {}, maria.cookie).then((res) =>
      expect(res.statusCode).toBeGreaterThan(399),
    );
    broken = false;
    expect((await as(maria, "GET", at(`/runs/${ready.id}`))).allowed).toBe(true);
    const done = await as(maria, "POST", at(`/runs/${ready.id}/report`), {});
    expect(done.status).toBe("ready");
    expect(done.markdown).toContain("Provas e resultado");
    expect(done.markdown).toContain("85,7%");
    // A compra vale uma análise só, e o clique repetido não gasta IA.
    const before = calls;
    await as(maria, "POST", at(`/runs/${ready.id}/report`), {});
    expect(calls).toBe(before);
    const second = await as(maria, "POST", at("/runs"), run, 201);
    expect(second.allowed).toBe(false);
    for (const format of ["pdf", "docx", "xlsx", "csv"]) {
      const file = await call(
        app,
        "GET",
        `/v1${at(`/runs/${ready.id}/${format}`)}`,
        undefined,
        maria.cookie,
      );
      expect(file.statusCode, file.body.slice(0, 200)).toBe(200);
    }
    const { rows, open } = await as(maria, "GET", at("/central"));
    expect(open).toBe(false);
    expect(rows[0]).toMatchObject({
      label: "TJPB",
      total: 7,
      won: 6,
      confidence: expect.any(String),
    });
    await as(maria, "GET", at("/central?by=evidence"), undefined, 402);
    expect(await database.db.$count(publicDecisions)).toBe(7);
  }, 60_000);

  it("todas as ferramentas funcionam com o plano, e patrimônio exige OAB conferida e finalidade", async () => {
    await buy(joao, "SI_ESCRITORIO", "monthly");
    const doc = await upload(
      joao,
      "contrato.txt",
      Buffer.from("Contrato de plano de saúde. Valor R$ 1.500,00."),
    );
    const restricted = STRATEGIC_TOOLS.find((item) => item.key === "hunter")!;
    const search = { tool: "hunter", values: values(restricted) };
    await as(joao, "POST", at("/runs", joao), search, 400);
    const declared = {
      ...search,
      purpose: "Execução de sentença do processo informado",
      declared: true,
    };
    await as(joao, "POST", at("/runs", joao), declared, 403);
    await database.db.insert(partnerAccounts).values({
      userId: joao.id,
      professionalName: "João Silva",
      oabNumber: "1234",
      oabState: "PB",
      areas: ["Cível"],
      states: ["PB"],
      status: "approved",
    });
    for (const tool of STRATEGIC_TOOLS) {
      if (tool.live || tool.key === "twin") continue;
      const started = await as(
        joao,
        "POST",
        at("/runs", joao),
        {
          tool: tool.key,
          values: values(tool),
          documentIds: tool.documents.required ? [doc] : [],
          ...(tool.restricted ? { purpose: declared.purpose, declared: true } : {}),
        },
        201,
      );
      expect(started.allowed, tool.key).toBe(true);
      // Espaça para não esbarrar no limite por minuto da rota.
      const done = await app.inject({
        method: "POST",
        url: `/v1${at(`/runs/${started.id}/report`, joao)}`,
        remoteAddress: `10.0.0.${STRATEGIC_TOOLS.indexOf(tool) + 1}`,
        headers: { cookie: `vj_session=${joao.cookie}`, "x-verasjuris-request": "1" },
        payload: {},
      });
      expect(done.statusCode, `${tool.key}: ${done.body}`).toBe(200);
      const { markdown } = done.json<Json>();
      for (const part of tool.sections.filter((item) => item.type !== "graph")) {
        expect(markdown, tool.key).toContain(`## ${part.title}`);
      }
      if (tool.restricted) expect(markdown).toContain("Indício não é prova de fraude");
    }
    const { plan } = await as(joao, "GET", at("", joao));
    expect(plan.limit).toBe(40);
    expect(plan.used).toBeGreaterThan(15);
    expect(
      (await as(joao, "GET", at("/central?by=evidence&court=TJPB", joao))).rows[0].label,
    ).toMatch(/perí|Perí|Laudo/i);
  }, 120_000);

  it("oportunidade potencial não vira receita, e cada um vê só as suas", async () => {
    const mine = await as(joao, "GET", at("/opportunities", joao));
    expect(mine.total.potential).toBeGreaterThan(0);
    expect(mine.total.received).toBe(0);
    const [first] = mine.items;
    const body = {
      title: first.title,
      status: "recebido",
      potentialCents: 150_000,
      recognizedCents: 120_000,
      receivedCents: 100_000,
      feeCents: 20_000,
    };
    await as(maria, "PUT", at(`/opportunities/${first.id}`), body, 404);
    const after = await as(joao, "PUT", at(`/opportunities/${first.id}`, joao), body);
    expect(after.total).toMatchObject({ recognized: 120_000, received: 100_000, fee: 20_000 });
    expect(
      (await as(maria, "GET", at("/opportunities"))).items.every(
        (item: Json) => item.userId === maria.id,
      ),
    ).toBe(true);
    expect(await database.db.$count(strategicOpportunities)).toBeGreaterThan(4);
  });

  it("War Room responde por papel, marca norma não conferida e termina em relatório", async () => {
    const started = await as(
      maria,
      "POST",
      at("/runs"),
      {
        tool: "warroom",
        values: {
          caso: "Plano negou cirurgia urgente sem justificativa por escrito.",
          polo: "Autor",
        },
      },
      201,
    );
    const turn = (body: Json, expected = 200) =>
      as(maria, "POST", at(`/runs/${started.id}/turns`), body, expected);
    await turn({ stage: "contestacao" }, 402);
    await buy(maria, "SI_WARROOM");
    await as(maria, "POST", at(`/runs/${started.id}/report`), {}, 409);
    const first = await turn({ stage: "contestacao" });
    expect(first.turns[0]).toMatchObject({ role: "Advogado da parte contrária" });
    expect(first.turns[0].text).toContain("art. 9999 [conferir]");
    await turn({ stage: "contestacao" }, 400);
    await turn({ stage: "contestacao", text: "Tenho o protocolo do pedido." });
    const done = await as(maria, "POST", at(`/runs/${started.id}/report`), {});
    expect(done.markdown).toContain("## Fragilidades");
    await turn({ stage: "sentenca" }, 409);
  });

  it("o gêmeo digital só refaz quando o processo anda", async () => {
    const [court] = await database.db.select().from(courts).limit(1);
    const client = await as(joao, "POST", `/organizations/${joao.org}/crm/clients`, {
      personType: "person",
      fullName: "Cliente Um",
    });
    const matter = await as(joao, "POST", `/organizations/${joao.org}/matters`, {
      title: "Ação do plano",
      clientId: client.client.id,
    });
    const matterId = matter.matter.id as string;
    const created = await as(
      joao,
      "POST",
      `/organizations/${joao.org}/matters/${matterId}/judicial-processes`,
      {
        cnjNumber: "0000001-20.2016.8.26.0100",
        tribunalId: court!.id,
      },
    );
    const processId = created.process.id as string;
    const started = await as(
      joao,
      "POST",
      at("/runs", joao),
      { tool: "twin", values: { processo: processId } },
      201,
    );
    await as(joao, "POST", at(`/runs/${started.id}/report`, joao), {});
    const deps = { hub: { db: database.db }, studio: {} } as never;
    const before = calls;
    await as(joao, "POST", at(`/runs/${started.id}/refresh`, joao), {});
    expect(calls).toBe(before);
    expect(await refreshTwins(deps, Date.now() + 1_000)).toBe(0);
    await database.db.insert(judicialMovements).values({
      organizationId: joao.org,
      judicialProcessId: processId,
      occurredAt: new Date(),
      title: "Sentença publicada",
    });
    const next = await as(joao, "POST", at(`/runs/${started.id}/refresh`, joao), {});
    expect(calls).toBe(before + 1);
    expect(asked).toContain("Sentença publicada");
    expect(next.history).toHaveLength(2);
    const other = await as(
      maria,
      "POST",
      at("/runs"),
      { tool: "twin", values: { processo: processId } },
      404,
    );
    expect(other.error.message).toContain("processo");
  });

  it("acompanha sozinho: primeira leitura não é novidade, a segunda avisa", async () => {
    const [row] = await database.db.select().from(judicialProcesses);
    await database.db
      .update(judicialProcesses)
      .set({ sourceUpdatedAt: null })
      .where(eq(judicialProcesses.id, row!.id));
    let moves = [
      { code: 1, name: "Distribuição", occurredAt: "2026-01-01T00:00:00Z", complements: [] },
    ];
    const provider = {
      fetchByNumber: async () => [{ id: "r1", tribunal: "TJSP", degree: "G1", movements: moves }],
    } as never;
    const run = () => trackProcesses(database.db, async () => provider, Date.now() + 5_000);
    expect(await run()).toBe("1 lidos, 0 com novidade");
    expect(await run()).toBe("0 lidos, 0 com novidade");
    await database.db
      .update(judicialProcesses)
      .set({ sourceUpdatedAt: new Date(Date.now() - 2 * 86_400_000) })
      .where(eq(judicialProcesses.id, row!.id));
    moves = [
      ...moves,
      { code: 2, name: "Conclusos", occurredAt: "2026-12-20T00:00:00Z", complements: [] },
    ];
    expect(await run()).toBe("1 lidos, 1 com novidade");
    const notices = await database.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, joao.id));
    expect(notices.some((item) => item.message.includes("Conclusos"))).toBe(true);
    const board = await as(joao, "GET", `/organizations/${joao.org}/tracking`);
    expect(board.items.find((item: Json) => item.kind === "processo")).toMatchObject({
      by: "automatico",
      open: true,
    });
    expect(board.items.some((item: Json) => item.kind === "gemeo")).toBe(true);
    await as(maria, "GET", `/organizations/${joao.org}/tracking`, undefined, 404);
  });

  it("Admin pausa ferramenta, vê custo e margem; quem não é da equipe não entra", async () => {
    await as(maria, "GET", "/platform/strategic", undefined, 403);
    const panel = await as(admin, "GET", "/platform/strategic");
    expect(panel.tools).toHaveLength(21);
    expect(panel.tools.find((item: Json) => item.key === "evidence")).toMatchObject({
      active: true,
      priceCents: 14_990,
    });
    await as(admin, "PUT", "/platform/strategic", { off: ["settlement", "xyz"], economy: [] });
    const tool = STRATEGIC_TOOLS.find((item) => item.key === "settlement")!;
    await as(maria, "POST", at("/runs"), { tool: "settlement", values: values(tool) }, 409);
    expect((await as(maria, "GET", at(""))).off).toEqual(["settlement"]);
    await as(admin, "PUT", "/platform/strategic", { off: [], economy: [] });
  });

  it("apagar a análise apaga o conteúdo", async () => {
    const { items } = await as(maria, "GET", at(""));
    await as(joao, "DELETE", at(`/runs/${items[0].id}`, joao), undefined, 404);
    await as(maria, "DELETE", at(`/runs/${items[0].id}`));
    const left = await database.db.query.practiceRecords.findFirst({
      where: eq(practiceRecords.id, items[0].id),
    });
    expect(left).toBeUndefined();
  });
});

describe("contas e perícia de arquivo", () => {
  it("cada ferramenta tem SKU, base legal e tribunal pesquisável", () => {
    expect(new Set(STRATEGIC_TOOLS.map((tool) => toolSku(tool.key))).size).toBe(21);
    expect(STRATEGIC_TOOLS.every((tool) => tool.basis.length > 2 && tool.sections.length > 2)).toBe(
      true,
    );
    expect(TOPIC_BODIES.length).toBeGreaterThan(50);
  });
  it("acordo: valor presente, empate e perda", () => {
    const base = {
      claim: 100_000,
      offer: 30_000,
      installments: 1,
      winPercent: 60,
      sharePercent: 80,
      months: 0,
      costs: 0,
      payPercent: 100,
      yearlyRate: 0,
      feePercent: 30,
    };
    expect(settlementMath(base)).toMatchObject({
      settlement: 30_000,
      expected: 48_000,
      breakEven: 37.5,
      settlementNet: 21_000,
    });
    const slow = settlementMath({ ...base, months: 36, yearlyRate: 12, installments: 12 });
    expect(slow.expected).toBeCloseTo(48_000 / 1.12 ** 3, 0);
    expect(slow.settlement).toBeLessThan(30_000);
  });
  it("marca norma fora da base e respeita intervalos", () => {
    const basis = [
      "CPC, arts. 276 a 283: nulidades",
      "Lei 9.099/1995, arts. 41 e 42",
      "Súmula 375 do STJ",
    ];
    expect(flagLaw("CPC, art. 280 e Súmula 375", basis, "")).toBe("CPC, art. 280 e Súmula 375");
    expect(flagLaw("CPC, art. 999", basis, "")).toBe("CPC, art. 999 [conferir]");
    expect(flagLaw("Súmula 7 do STJ", basis, "")).toBe("Súmula 7 [conferir] do STJ");
    expect(flagLaw("Lei 9.099/1995 e Lei 8.888/1990", basis, "")).toBe(
      "Lei 9.099/1995 e Lei 8.888/1990 [conferir]",
    );
  });
  it("lê metadados sem concluir fraude", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.setProducer("Editor X");
    pdf.setCreationDate(new Date("2024-01-01T12:00:00Z"));
    pdf.setModificationDate(new Date("2025-01-01T12:00:00Z"));
    const facts = await fileFacts({
      name: "a.pdf",
      mimeType: "application/pdf",
      data: Buffer.from(await pdf.save()),
    });
    expect(facts.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(facts.facts.find(([name]) => name === "Programa que gravou")?.[1]).toBe("Editor X");
    expect(facts.alerts.join()).toContain("posterior");
    const docx = Buffer.from(
      zipSync({
        "docProps/core.xml": strToU8(
          "<x><dc:creator>Ana</dc:creator><cp:lastModifiedBy>Bruno</cp:lastModifiedBy></x>",
        ),
        "word/document.xml": strToU8('<w:ins w:id="1"/>'),
      }),
    );
    const word = await fileFacts({
      name: "a.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      data: docx,
    });
    expect(word.alerts).toHaveLength(2);
    const chat = await fileFacts({
      name: "c.txt",
      mimeType: "text/plain",
      data: Buffer.from(
        "01/02/2026 10:00 - Ana: oi\n01/02/2026 10:05 - Mensagem apagada\n01/02/2026 09:00 - Ana: volta\n",
      ),
    });
    expect(chat.alerts.join()).toMatch(/apagada.*volta no tempo/);
    const fake = await fileFacts({
      name: "x.pdf",
      mimeType: "application/pdf",
      data: Buffer.from("texto"),
    });
    expect(fake.alerts.join()).toContain("não corresponde");
  });
});
