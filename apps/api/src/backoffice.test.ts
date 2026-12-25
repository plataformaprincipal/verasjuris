import { createHmac, createVerify, generateKeyPairSync } from "node:crypto";
import type { HubTransport } from "@verasjuris/ai";
import {
  auditEvents,
  backofficeAreas,
  backofficeConnections,
  backofficeOutbox,
  backofficeRecords,
  platformStaff,
  seedReferenceData,
  users,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Json } from "./asaas.fixtures.js";
import { readDay, readNumber } from "./modules/backoffice/values.js";
import { CSRF_HEADER } from "@verasjuris/security";
import { call, registerVerified } from "./test-helpers.js";

const CRON = "segredo-do-cron";
const WEB = "http://127.0.0.1:3000";
const TOKEN = "token-secreto-da-plataforma";

describe("sistema interno da empresa", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const serviceAccount = JSON.stringify({
    client_email: "robo@projeto.iam.gserviceaccount.com",
    private_key: keys.privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const calls: Array<{ method: string; url: URL; headers: Record<string, string>; body: string }> =
    [];
  /** Respostas por endereço; o que não está aqui falha como servidor inexistente. */
  const replies = new Map<string, (url: URL, body: string) => { status?: number; body: unknown }>();
  let app: FastifyInstance;
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let boss = "";
  let finance = "";
  let outsider = "";
  let bossId = "";
  let financeId = "";

  const transport: HubTransport = async (request) => {
    const url = new URL(request.url);
    const body = String(request.body ?? "");
    calls.push({ method: request.method, url, headers: request.headers, body });
    const found = [...replies].find(([prefix]) => `${url.host}${url.pathname}`.startsWith(prefix));
    if (!found) return { status: 404, headers: {}, body: "{}" };
    const { status = 200, body: answer } = found[1](url, body);
    return {
      status,
      headers: {},
      body: typeof answer === "string" ? answer : JSON.stringify(answer),
    };
  };
  const as = async (
    cookie: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: Json,
    status = method === "POST" ? 201 : 200,
  ): Promise<Json> => {
    const res = await call(app, method, `/v1/platform${path}`, body, cookie);
    expect([status, status === 201 ? 200 : status], res.body).toContain(res.statusCode);
    return res.json<Json>();
  };
  const listOf = (page: Json, name: string): Json =>
    page.lists.find((item: Json) => item.name === name);
  const pulse = async () => {
    const res = await app.inject({
      method: "GET",
      url: "/cron/pulse",
      headers: { authorization: `Bearer ${CRON}` },
    });
    expect(res.statusCode).toBe(200);
    return res.json<Json>();
  };

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: WEB,
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
      cronSecret: CRON,
      integrationHub: { transport, liveCalls: true },
    });
    boss = await registerVerified(app, email, { displayName: "Ana", email: "ana@ex.com" });
    finance = await registerVerified(app, email, { displayName: "Fábio", email: "fabio@ex.com" });
    outsider = await registerVerified(app, email, { displayName: "Olga", email: "olga@ex.com" });
    const rows = await database.db.select().from(users);
    bossId = rows.find((row) => row.email === "ana@ex.com")!.id;
    financeId = rows.find((row) => row.email === "fabio@ex.com")!.id;
    await database.db.insert(platformStaff).values([
      { userId: bossId, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false },
      { userId: financeId, roleKey: "ADMIN_FINANCEIRO", status: "active", mfaRequired: false },
    ]);
  });
  afterAll(async () => {
    await app?.close();
    await database?.close();
  });

  it("entrega as dez áreas e respeita a função de cada pessoa", async () => {
    const menu = await as(boss, "GET", "/backoffice");
    const company = menu.areas.filter((area: Json) => area.section === "empresa");
    expect(company.map((area: Json) => area.name).sort()).toEqual([
      "Administrativo",
      "Comercial",
      "Contábil",
      "Design",
      "Marketing",
      "Operacional",
      "Parcerias",
      "Planejamento estratégico",
      "Produto",
      "TI",
    ]);
    const mine = await as(finance, "GET", "/backoffice");
    const seen = mine.areas.map((area: Json) => area.key);
    expect(seen).toContain("contabil");
    expect(seen).toContain("financeiro");
    expect(seen).not.toContain("estrategia");
    expect(seen).not.toContain("equipe");
    expect(mine.canManage).toBe(false);
    await as(finance, "GET", "/backoffice/areas/estrategia", undefined, 404);
    await as(finance, "PATCH", "/backoffice/areas/contabil", { name: "Outra" }, 403);
    await as(outsider, "GET", "/backoffice", undefined, 403);
    // A lista de outra área também não abre pelo número dela.
    const marketing = await as(boss, "GET", "/backoffice/areas/marketing");
    const id = listOf(marketing, "Campanhas").id;
    await as(finance, "GET", `/backoffice/lists/${id}/records`, undefined, 404);
    await as(finance, "POST", `/backoffice/lists/${id}/records`, { values: { nome: "x" } }, 404);
  });

  it("cria, edita, filtra, soma, arquiva e só então apaga registros", async () => {
    const page = await as(finance, "GET", "/backoffice/areas/contabil");
    const list = listOf(page, "Contas a pagar");
    const path = `/backoffice/lists/${list.id}/records`;
    await as(finance, "POST", path, { values: { nome: "Aluguel" } }, 400);
    const rent = await as(finance, "POST", path, {
      values: { nome: "Aluguel", valor: 250_000, vencimento: "2027-01-05", status: "Em aberto" },
    });
    await as(finance, "POST", path, {
      values: { nome: "Internet", valor: 19_990, vencimento: "2027-01-10", status: "Paga" },
    });
    await as(
      finance,
      "PATCH",
      `/backoffice/records/${rent.id}`,
      { values: { status: "Nada" } },
      400,
    );
    const all = await as(finance, "GET", path);
    expect(all.total).toBe(2);
    expect(all.sums).toEqual([{ key: "valor", value: 269_990 }]);
    expect(all.stages).toEqual(
      expect.arrayContaining([
        { value: "Em aberto", count: 1 },
        { value: "Paga", count: 1 },
      ]),
    );
    expect((await as(finance, "GET", `${path}?status=Paga`)).sums[0].value).toBe(19_990);
    expect((await as(finance, "GET", `${path}?q=alug`)).items).toHaveLength(1);
    // Nome interno do campo não é resultado de busca.
    expect((await as(finance, "GET", `${path}?q=vencimento`)).items).toHaveLength(0);
    await as(finance, "DELETE", `/backoffice/records/${rent.id}?confirm=1`, undefined, 400);
    await as(finance, "PATCH", `/backoffice/records/${rent.id}`, { archived: true });
    await as(finance, "DELETE", `/backoffice/records/${rent.id}`, undefined, 400);
    await as(finance, "DELETE", `/backoffice/records/${rent.id}?confirm=1`);
    expect((await as(finance, "GET", path)).total).toBe(1);
    const trail = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.resourceId, rent.id));
    expect(trail.map((row) => row.action)).toEqual(
      expect.arrayContaining(["backoffice.record_created", "backoffice.record_deleted"]),
    );
  });

  it("cria área, lista e campos; renomear não perde dados e tipo usado não muda", async () => {
    const made = await as(boss, "POST", "/backoffice/areas", {
      name: "Eventos",
      roles: ["ADMIN_FINANCEIRO"],
    });
    const page = await as(boss, "POST", `/backoffice/areas/${made.key}/lists`, {
      name: "Encontros",
      fields: [
        { label: "Evento", type: "text", required: true },
        { label: "Etapa", type: "select", options: ["Ideia", "Marcado"] },
        { label: "Custo", type: "money" },
      ],
      statusField: "Etapa",
    });
    const list = listOf(page, "Encontros");
    const [name, stage, cost] = list.fields;
    expect(list.statusField).toBe(stage.key);
    const row = await as(finance, "POST", `/backoffice/lists/${list.id}/records`, {
      values: { [name.key]: "Congresso", [cost.key]: 1_000 },
    });
    const edited = await as(boss, "PATCH", `/backoffice/lists/${list.id}`, {
      fields: [{ ...name, label: "Nome do evento" }, stage, cost, { label: "Local", type: "text" }],
    });
    expect(listOf(edited, "Encontros").fields[0].label).toBe("Nome do evento");
    const kept = await as(finance, "GET", `/backoffice/lists/${list.id}/records`);
    expect(kept.items[0]).toMatchObject({ id: row.id, values: { [name.key]: "Congresso" } });
    await as(
      boss,
      "PATCH",
      `/backoffice/lists/${list.id}`,
      { fields: [name, stage, { ...cost, type: "text" }] },
      400,
    );
    await as(boss, "DELETE", "/backoffice/areas/marketing?confirm=1", undefined, 400);
    await as(boss, "PATCH", "/backoffice/areas/design", { hidden: true, name: "Criação" });
    const order = (await as(boss, "GET", "/backoffice")).areas.map((area: Json) => area.key);
    const flipped = await as(boss, "PUT", "/backoffice/menu", { keys: [...order].reverse() });
    expect(flipped.areas[0].key).toBe(order.at(-1));
    expect(flipped.areas.find((area: Json) => area.key === "design")).toMatchObject({
      hidden: true,
      name: "Criação",
    });
    await as(boss, "DELETE", `/backoffice/areas/${made.key}?confirm=1`);
    expect(
      await database.db.select().from(backofficeRecords).where(eq(backofficeRecords.id, row.id)),
    ).toHaveLength(0);
  });

  it("importa e exporta planilha sem inventar nem perder linha", async () => {
    expect(readNumber("R$ 1.234,56")).toBe(1234.56);
    expect(readNumber("1,234.56")).toBe(1234.56);
    expect(readNumber("2.500")).toBe(2500);
    expect(readNumber("dez")).toBeNull();
    expect(readDay("31/02/2027")).toBeNull();
    expect(readDay("5/1/2027")).toBe("2027-01-05");
    const page = await as(boss, "GET", "/backoffice/areas/contabil");
    const list = listOf(page, "Lançamentos");
    const mark = "----teste";
    const file =
      'Descrição;Tipo;Valor;Data;Extra\r\n"Venda; site";receita;1.200,50;05/01/2027;x\r\n=1+1;Despesa;10;06/01/2027;\r\nSem data;Despesa;5;;\r\nTaxa;Imposto;3;07/01/2027;';
    const res = await app.inject({
      method: "POST",
      url: `/v1/platform/backoffice/lists/${list.id}/import`,
      headers: {
        [CSRF_HEADER]: "1",
        cookie: `vj_session=${boss}`,
        "content-type": `multipart/form-data; boundary=${mark}`,
      },
      payload: `--${mark}\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\nContent-Type: text/csv\r\n\r\n${file}\r\n--${mark}--\r\n`,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      created: 3,
      rejected: [{ line: 4, reason: "Preencha Data." }],
      ignored: ["Extra"],
    });
    const after = await as(boss, "GET", `/backoffice/lists/${list.id}/records`);
    expect(after.sums[0].value).toBe(121_350);
    const again = await as(boss, "GET", "/backoffice/areas/contabil");
    expect(listOf(again, "Lançamentos").fields[1].options).toContain("Imposto");
    const out = await call(
      app,
      "GET",
      `/v1/platform/backoffice/lists/${list.id}/export`,
      undefined,
      boss,
    );
    expect(out.headers["content-type"]).toContain("text/csv");
    expect(out.body).toContain('"Venda; site";Receita;1200,50;05/01/2027');
    expect(out.body).toContain("'=1+1");
  });

  it("liga o Meta Ads, soma por campanha e pausa só campanha da conta", async () => {
    replies.set("graph.facebook.com/v27.0/act_123456/insights", (url) => {
      const range = JSON.parse(url.searchParams.get("time_range")!);
      const row = (day: string, spend: string) => ({
        campaign_id: "777777",
        campaign_name: "Lançamento",
        account_currency: "BRL",
        date_start: day,
        spend,
        impressions: "100",
        clicks: "7",
        actions: [
          { action_type: "lead", value: "2" },
          { action_type: "offsite_conversion.fb_pixel_lead", value: "2" },
        ],
      });
      return url.searchParams.get("after")
        ? { body: { data: [row(range.since, "5.50")] } }
        : {
            body: {
              data: [row(range.until, "10.25")],
              paging: { cursors: { after: "p2" }, next: "https://graph.facebook.com/x" },
            },
          };
    });
    const fields = { token: TOKEN, accountId: "act_123456", version: "v27.0" };
    await as(
      finance,
      "POST",
      "/backoffice/areas/contabil/connections",
      { provider: "ga4", name: "Site" },
      403,
    );
    const made = await as(boss, "POST", "/backoffice/areas/marketing/connections", {
      provider: "meta_ads",
      name: "Meta principal",
      fields,
    });
    expect(JSON.stringify(made)).not.toContain(TOKEN);
    const [row] = await database.db.select().from(backofficeConnections);
    expect(JSON.stringify(row)).not.toContain(TOKEN);
    expect(calls.at(-1)!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls.at(-1)!.url.toString()).not.toContain(TOKEN);
    const ads = await as(boss, "GET", "/backoffice/areas/marketing/ads");
    expect(ads.connections[0].campaigns).toEqual([
      expect.objectContaining({
        name: "Lançamento",
        spendCents: 1_575,
        impressions: 200,
        clicks: 14,
        // O detalhado repete o mesmo contato e não pode contar em dobro.
        conversions: 4,
      }),
    ]);

    let status = "ACTIVE";
    replies.set("graph.facebook.com/v27.0/act_123456/campaigns", () => ({
      body: { data: [{ id: "777777", name: "Lançamento", status }] },
    }));
    replies.set("graph.facebook.com/v27.0/777777", (_url, body) => {
      status = JSON.parse(body).status;
      return { body: { success: true } };
    });
    const base = `/backoffice/connections/${row!.id}/campaigns`;
    await as(boss, "POST", `${base}/777777`, { action: "pause" }, 400);
    const paused = await as(boss, "POST", `${base}/777777`, { action: "pause", confirm: true });
    expect(paused.items[0].active).toBe(false);
    await as(boss, "POST", `${base}/888888`, { action: "activate", confirm: true }, 404);

    // Recusa: a chave ruim não entra no lugar da boa nem aparece no erro.
    replies.set("graph.facebook.com/v27.0/act_999999", () => ({
      status: 400,
      body: { error: { message: `Token ${TOKEN}-novo inválido` } },
    }));
    const refused = await as(
      boss,
      "PATCH",
      `/backoffice/connections/${row!.id}`,
      { fields: { token: `${TOKEN}-novo`, accountId: "999999" } },
      400,
    );
    expect(refused.error.message).toContain("Nada foi alterado");
    expect(refused.error.message).not.toContain(TOKEN);
    await as(boss, "POST", `/backoffice/connections/${row!.id}/sync`);
  });

  it("lê Google Ads, Analytics, TikTok e LinkedIn no formato de cada um", async () => {
    replies.set("oauth2.googleapis.com/token", (_url, body) => {
      const [head, payload, signature] = new URLSearchParams(body).get("assertion")!.split(".");
      const valid = createVerify("RSA-SHA256")
        .update(`${head}.${payload}`)
        .verify(keys.publicKey, signature!, "base64url");
      return valid ? { body: { access_token: "acesso-google" } } : { status: 400, body: {} };
    });
    const day = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    replies.set("googleads.googleapis.com/v26/customers/1234567890/", () => ({
      body: [
        {
          results: [
            {
              campaign: { id: "1", name: "Pesquisa" },
              customer: { currencyCode: "BRL" },
              segments: { date: day },
              metrics: { costMicros: "12340000", impressions: "50", clicks: "5", conversions: 1.5 },
            },
          ],
        },
      ],
    }));
    replies.set("analyticsdata.googleapis.com/v1beta/properties/4444:runReport", () => ({
      body: {
        rowCount: 1,
        rows: [
          {
            dimensionValues: [{ value: day.replaceAll("-", "") }, { value: "(organic)" }],
            metricValues: [{ value: "40" }, { value: "3" }, { value: "0" }],
          },
        ],
      },
    }));
    replies.set("business-api.tiktok.com/open_api/v1.3/report/integrated/get/", () => ({
      body: {
        code: 0,
        data: {
          page_info: { total_page: 1 },
          list: [
            {
              dimensions: { campaign_id: "9", stat_time_day: `${day} 00:00:00` },
              metrics: { campaign_name: "Vídeo", spend: "3.20", impressions: "9", clicks: "1" },
            },
          ],
        },
      },
    }));
    replies.set("api.linkedin.com/rest/adAccounts/55555/adCampaigns", () => ({
      body: { elements: [{ id: 8, name: "Escritórios" }] },
    }));
    replies.set("api.linkedin.com/rest/adAccounts/55555", () => ({ body: { currency: "BRL" } }));
    const [year, month, date] = day.split("-").map(Number);
    replies.set("api.linkedin.com/rest/adAnalytics", () => ({
      body: {
        elements: [
          {
            pivotValues: ["urn:li:sponsoredCampaign:8"],
            dateRange: { start: { year, month, day: date } },
            costInLocalCurrency: "7.77",
            impressions: 10,
            clicks: 2,
          },
        ],
      },
    }));
    for (const [provider, fields] of [
      ["google_ads", { serviceAccount, accountId: "123-456-7890", version: "v26" }],
      ["ga4", { serviceAccount, accountId: "4444" }],
      ["tiktok_ads", { token: TOKEN, accountId: "66666", version: "v1.3" }],
      ["linkedin_ads", { token: TOKEN, accountId: "55555", version: "202611" }],
    ] as const) {
      await as(boss, "POST", "/backoffice/areas/marketing/connections", {
        provider,
        name: provider,
        fields,
      });
    }
    const ads = await as(boss, "GET", "/backoffice/areas/marketing/ads?days=7");
    const of = (provider: string) =>
      ads.connections.find((item: Json) => item.provider === provider).campaigns[0];
    expect(of("google_ads")).toMatchObject({ spendCents: 1_234, conversions: 1.5 });
    expect(of("ga4")).toMatchObject({ name: "Busca orgânica", sessions: 40, conversions: 3 });
    expect(of("tiktok_ads")).toMatchObject({ name: "Vídeo", spendCents: 320 });
    expect(of("linkedin_ads")).toMatchObject({ name: "Escritórios", spendCents: 777 });
    await as(
      boss,
      "POST",
      "/backoffice/areas/marketing/connections",
      { provider: "ga4", name: "Errada", fields: { serviceAccount: "{}", accountId: "4444" } },
      400,
    );
    expect(await database.db.select().from(backofficeConnections)).toHaveLength(5);
  });

  it("traz de outra API sem desfazer a edição da equipe", async () => {
    let title = "Trocar logo";
    replies.set("api.exemplo.com.br/v1/itens", () => ({
      body: { data: { rows: [{ code: 1, info: { title }, status: "A fazer" }] } },
    }));
    const page = await as(boss, "GET", "/backoffice/areas/operacional");
    const list = listOf(page, "Tarefas");
    const input = {
      provider: "api",
      name: "Sistema antigo",
      listId: list.id,
      fields: {
        url: "https://api.exemplo.com.br/v1/itens",
        token: "Bearer abcdef",
        itemsPath: "data.rows",
        idPath: "code",
      },
      mapping: { nome: "info.title" },
    };
    await as(
      boss,
      "POST",
      "/backoffice/areas/operacional/connections",
      { ...input, fields: { ...input.fields, itemsPath: "data" } },
      400,
    );
    await as(boss, "POST", "/backoffice/areas/operacional/connections", input);
    const records = () => as(boss, "GET", `/backoffice/lists/${list.id}/records`);
    const [first] = (await records()).items;
    expect(first.values).toMatchObject({ nome: "Trocar logo", status: "A fazer" });
    await as(boss, "PATCH", `/backoffice/records/${first.id}`, { values: { status: "Fazendo" } });
    title = "Trocar logo do site";
    const past = new Date(Date.now() - 24 * 3_600_000);
    await database.db
      .update(backofficeConnections)
      .set({ lastSyncAt: past })
      .where(eq(backofficeConnections.provider, "api"));
    await pulse();
    const { items } = await records();
    expect(items).toHaveLength(1);
    expect(items[0].values).toMatchObject({ nome: "Trocar logo do site", status: "Fazendo" });
  });

  it("recebe por endereço secreto e avisa outro sistema com assinatura", async () => {
    const page = await as(boss, "GET", "/backoffice/areas/comercial");
    const list = listOf(page, "Funil de vendas");
    const hooks: string[] = [];
    replies.set("hooks.exemplo.com.br/aviso", (_url, body) => {
      hooks.push(body);
      return { body: "ok" };
    });
    const out = await as(boss, "POST", "/backoffice/areas/comercial/connections", {
      provider: "webhook_out",
      name: "Zapier",
      listId: list.id,
      fields: { url: "https://hooks.exemplo.com.br/aviso" },
    });
    expect(JSON.parse(hooks[0]!).event).toBe("test");
    const inn = await as(boss, "POST", "/backoffice/areas/comercial/connections", {
      provider: "webhook_in",
      name: "Formulário",
      listId: list.id,
    });
    const path = new URL(inn.reveal.value).pathname.replace("/api/v1", "/v1");
    const post = (url: string, payload: Json) =>
      app.inject({ method: "POST", url, payload, headers: { "content-type": "application/json" } });
    const lead = { id: 5, Negócio: "Escritório Sol", "E-mail": "SOL@ex.com", valor: "1.500,00" };
    expect((await post(path, lead)).json()).toMatchObject({ created: 1 });
    expect((await post(path, { ...lead, valor: 2000 })).json()).toMatchObject({ updated: 1 });
    expect((await post(path, { nada: "x" })).statusCode).toBe(400);
    expect((await post(`${path}x`, lead)).statusCode).toBe(404);
    const { items } = await as(boss, "GET", `/backoffice/lists/${list.id}/records`);
    expect(items).toHaveLength(1);
    expect(items[0].values).toMatchObject({ email: "sol@ex.com", valor: 200_000 });

    await as(boss, "PATCH", `/backoffice/records/${items[0].id}`, { values: { status: "Ganho" } });
    await pulse();
    const last = calls.filter((item) => item.url.host === "hooks.exemplo.com.br").at(-1)!;
    expect(JSON.parse(last.body)).toMatchObject({
      event: "updated",
      record: { title: "Escritório Sol", fields: { Etapa: "Ganho", Valor: 2000 } },
    });
    const [t, v1] = last.headers["x-verasjuris-signature"]!.split(",").map((part) =>
      part.slice(part.indexOf("=") + 1),
    );
    expect(v1).toBe(
      createHmac("sha256", out.reveal.value).update(`${t}.${last.body}`).digest("hex"),
    );
    expect(await database.db.select().from(backofficeOutbox)).toHaveLength(0);

    const { id } = inn.page.connections.find((item: Json) => item.provider === "webhook_in");
    await as(boss, "POST", `/backoffice/connections/${id}/address`);
    expect((await post(path, lead)).statusCode).toBe(404);
  });

  it("traz contas novas do próprio sistema sem e-mail nem documento", async () => {
    const page = await as(boss, "GET", "/backoffice/areas/marketing");
    const list = listOf(page, "Contatos interessados");
    await as(boss, "POST", "/backoffice/areas/marketing/connections", {
      provider: "sistema",
      name: "Contas novas",
      listId: list.id,
      fields: { source: "accounts" },
    });
    const { items } = await as(boss, "GET", `/backoffice/lists/${list.id}/records`);
    expect(items).toHaveLength(3);
    expect(JSON.stringify(items)).not.toContain("@ex.com");
    expect(items[0].values.origem).toBe("Cadastro no site");
  });

  it("edita o site e só publica formato válido", async () => {
    const empty = (await call(app, "GET", "/v1/public/site")).json<Json>();
    expect(empty.company.legalName).toBe("");
    await as(finance, "PUT", "/site", {}, 403);
    await as(boss, "PUT", "/site", { tracking: { ga4: "<script>" } }, 400);
    await as(boss, "PUT", "/site", { home: { noticeLink: "javascript:alert(1)" } }, 400);
    await as(boss, "PUT", "/site", {
      company: { legalName: "Empresa Teste Ltda" },
      home: { title: "Novo título" },
      tracking: { ga4: "G-ABC1234" },
    });
    const live = (await call(app, "GET", "/v1/public/site")).json<Json>();
    expect(live).toMatchObject({
      company: { legalName: "Empresa Teste Ltda" },
      home: { title: "Novo título" },
      tracking: { ga4: "G-ABC1234", meta: "" },
    });
  });

  it("edita pessoas e equipe sem deixar o sistema sem administrador", async () => {
    const outsiderId = (await database.db.select().from(users)).find(
      (row) => row.email === "olga@ex.com",
    )!.id;
    const renamed = await as(boss, "PATCH", `/users/${outsiderId}`, { displayName: "Olga Lima" });
    expect(renamed).toMatchObject({ displayName: "Olga Lima", openSessions: 1 });
    await as(finance, "PATCH", `/users/${outsiderId}`, { displayName: "Outra" }, 403);
    await as(boss, "POST", `/users/${outsiderId}/reset`);
    expect(email.outbox.at(-1)!.to).toBe("olga@ex.com");
    await as(boss, "POST", `/users/${outsiderId}/end-sessions`);
    expect((await as(boss, "GET", `/users/${outsiderId}`)).openSessions).toBe(0);

    const { items } = await as(boss, "GET", "/staff");
    const own = items.find((item: Json) => item.userId === bossId);
    const other = items.find((item: Json) => item.userId === financeId);
    await as(boss, "PATCH", `/staff/${own.id}`, { status: "suspended" }, 400);
    await as(boss, "PATCH", `/staff/${other.id}`, { roleKey: "SUPORTE" });
    // A função antiga cai na hora.
    await as(finance, "GET", "/backoffice", undefined, 401);
    await as(boss, "POST", "/staff/invites", { email: "novo@ex.com", roleKey: "SUPORTE" });
    const [invite] = (await as(boss, "GET", "/staff/invites")).items;
    expect((await as(boss, "DELETE", `/staff/invites/${invite.id}`)).items).toHaveLength(0);
  });

  it("não refaz as áreas que a equipe mudou", async () => {
    const other = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: WEB,
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
    });
    await call(other, "GET", "/v1/platform/backoffice", undefined, boss);
    const [row] = await database.db
      .select()
      .from(backofficeAreas)
      .where(eq(backofficeAreas.key, "design"));
    expect(row).toMatchObject({ name: "Criação", hidden: true });
    await other.close();
  });
});
