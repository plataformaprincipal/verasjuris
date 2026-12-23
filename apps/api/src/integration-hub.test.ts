import type { HubHttpRequest, HubHttpResponse } from "@verasjuris/ai";
import {
  hubConnections,
  hubExecutions,
  hubRequests,
  jurisWorkCreditBalances,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { call, registerVerified } from "./test-helpers.js";

// biome-ignore lint/suspicious/noExplicitAny: respostas JSON inspecionadas nos testes.
type Json = Record<string, any>;

describe("Central Universal de Integrações", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let offline: FastifyInstance;
  let admin: string;
  let owner: string;
  let stranger: string;
  let orgId: string;
  let otherOrgId: string;
  let ownerId: string;
  let sent: HubHttpRequest[] = [];
  let respond: (request: HubHttpRequest) => HubHttpResponse | Promise<HubHttpResponse>;

  const ok = (body: unknown, status = 200): HubHttpResponse => ({
    status,
    headers: {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const hub = (path: string, org = orgId) => `/v1/organizations/${org}/integration-hub${path}`;
  const root = (path: string) => `/v1/platform/integration-hub${path}`;
  const run = (key: string, operation: string, body: Json, cookie = owner, org = orgId) =>
    call(app, "POST", hub(`/connectors/${key}/operations/${operation}/execute`, org), body, cookie);
  const transition = (key: string, action: string) =>
    call(app, "POST", root(`/connectors/${key}/transition`), { action, notes: "evidência" }, admin);
  const setup = async (name: string, address: string) => {
    const cookie = await registerVerified(app, email, { displayName: name, email: address });
    const session = await call(app, "GET", "/v1/auth/session", undefined, cookie);
    const userId = session.json<Json>().account.user.id as string;
    const org = await call(app, "POST", "/v1/organizations", { name: `Org ${name}` }, cookie);
    return { cookie, userId, org: org.json<Json>().organization.id as string };
  };
  const goLive = async (key: string, operation: string, params: Json) => {
    const test = await call(
      app,
      "POST",
      root(`/connectors/${key}/operations/${operation}/test`),
      { params },
      admin,
    );
    expect(test.json<Json>().status, test.body).toBe("succeeded");
    expect((await transition(key, "homologate")).statusCode).toBe(200);
    expect((await transition(key, "activate")).json<Json>().connector.status).toBe("operational");
  };

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    const options = {
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
    };
    app = await buildApp({
      ...options,
      integrationHub: {
        liveCalls: true,
        transport: async (request) => {
          sent.push(request);
          return respond(request);
        },
      },
    });
    offline = await buildApp({
      ...options,
      integrationHub: {
        liveCalls: false,
        transport: async () => {
          throw new Error("não deveria chamar");
        },
      },
    });
    const a = await setup("Hub Owner", "hub.owner@exemplo.com");
    const b = await setup("Hub Outro", "hub.outro@exemplo.com");
    const c = await setup("Hub Admin", "hub.admin@exemplo.com");
    [owner, orgId, ownerId] = [a.cookie, a.org, a.userId];
    [stranger, otherOrgId] = [b.cookie, b.org];
    admin = c.cookie;
    await database.db.insert(platformStaff).values({
      userId: c.userId,
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
    await database.db
      .insert(jurisWorkCreditBalances)
      .values({ organizationId: orgId, userId: ownerId, balance: 5 })
      .onConflictDoUpdate({
        target: [jurisWorkCreditBalances.organizationId, jurisWorkCreditBalances.userId],
        set: { balance: 5 },
      });
  });

  beforeEach(() => {
    sent = [];
    respond = () => ok({ dados: [] });
  });

  afterAll(async () => {
    await app.close();
    await offline.close();
    await database.close();
  });

  const balance = async () =>
    (await database.db.query.jurisWorkCreditBalances.findFirst({
      where: eq(jurisWorkCreditBalances.userId, ownerId),
    }))!.balance;

  it("entrega o catálogo estruturado, sem chamadas e sem dados internos ao usuário", async () => {
    const list = await call(app, "GET", hub("/connectors"), undefined, owner);
    expect(list.statusCode, list.body).toBe(200);
    const { items } = list.json<{ items: Json[] }>();
    expect(items.length).toBeGreaterThan(110);
    expect(items.every((item) => item.status === "structured")).toBe(true);
    expect(items.some((item) => "costCents" in item || "baseUrl" in item)).toBe(false);
    expect(sent).toHaveLength(0);
    const blocked = await run("camara", "proposicoes", {
      params: { sigla: "PL", numero: "1", ano: "2026" },
    });
    expect(blocked.statusCode).toBe(503);
    expect(sent).toHaveLength(0);
  });

  it("restringe a gestão ao Admin", async () => {
    expect((await call(app, "GET", root("/connectors"), undefined, owner)).statusCode).toBe(403);
    const patch = await call(app, "PATCH", root("/connectors/camara"), { priceCents: 1 }, owner);
    expect(patch.statusCode).toBe(403);
    expect((await run("camara", "proposicoes", { params: {} }, stranger)).statusCode).not.toBe(200);
  });

  it("só homologa depois de configurar e testar; mudança técnica derruba a homologação", async () => {
    const list = await call(app, "GET", root("/connectors"), undefined, admin);
    const camara = list.json<{ items: Json[] }>().items.find((item) => item.key === "camara")!;
    expect(camara.missing).toEqual([]);
    expect((await transition("camara", "activate")).statusCode).toBe(409);
    expect((await transition("camara", "homologate")).statusCode).toBe(409);

    const params = { sigla: "PL", numero: "2338", ano: "2023" };
    await goLive("camara", "proposicoes", params);
    expect((await run("camara", "proposicoes", { params })).statusCode).toBe(200);
    // Operação não testada continua fechada.
    expect((await run("camara", "tramitacoes", { params: { id: "1" } })).statusCode).toBe(503);

    const patched = await call(
      app,
      "PATCH",
      root("/connectors/camara"),
      { baseUrl: "https://dadosabertos.camara.leg.br/api/v3" },
      admin,
    );
    expect(patched.json<Json>().connector).toMatchObject({
      status: "configured",
      operationTests: {},
    });
    expect((await run("camara", "proposicoes", { params })).statusCode).toBe(503);
  });

  it("reaproveita a resposta por organização e respeita o limite mensal", async () => {
    await goLive("banco_central", "serie", {
      codigo: "433",
      inicio: "01/01/2026",
      fim: "30/06/2026",
    });
    sent = [];
    const params = { codigo: "433", inicio: "01/01/2026", fim: "31/01/2026" };
    expect((await run("banco_central", "serie", { params })).json<Json>().cached).toBe(false);
    expect((await run("banco_central", "serie", { params })).json<Json>().cached).toBe(true);
    expect(sent).toHaveLength(1);
    await run("banco_central", "serie", { params }, stranger, otherOrgId);
    expect(sent).toHaveLength(2);

    await call(app, "PATCH", root("/connectors/banco_central"), { monthlyLimitOrg: 1 }, admin);
    const over = await run("banco_central", "serie", { params: { ...params, codigo: "11" } });
    expect(over.statusCode).toBe(429);
    expect(sent).toHaveLength(2);
  });

  it("confirma custo antes, debita créditos e devolve na falha", async () => {
    const key = "escavador";
    const credential = await call(
      app,
      "PUT",
      root(`/connectors/${key}/credentials`),
      { credentials: { token: "token-da-plataforma" } },
      admin,
    );
    expect(credential.statusCode, credential.body).toBe(200);
    expect(credential.body).not.toContain("token-da-plataforma");
    const stored = await database.db.select().from(hubConnections);
    expect(JSON.stringify(stored)).not.toContain("token-da-plataforma");

    await call(
      app,
      "PATCH",
      root(`/connectors/${key}`),
      { creditsPerCall: 2, costCents: 10, priceCents: 30, cacheTtlSeconds: 0 },
      admin,
    );
    const params = { numero: "0800000-00.2026.8.15.0001" };
    await goLive(key, "processo", params);
    sent = [];

    const ask = await run(key, "processo", { params });
    expect(ask.statusCode).toBe(409);
    expect(ask.json<Json>().error.details).toContainEqual({
      path: "confirm.credits",
      message: "2",
    });
    expect(sent).toHaveLength(0);

    const confirm = { credits: 2, priceCents: 30 };
    expect((await run(key, "processo", { params, confirm })).statusCode).toBe(200);
    expect(sent[0]!.headers.authorization).toBe("Bearer token-da-plataforma");
    expect(await balance()).toBe(3);

    respond = () => ok({}, 500);
    const failed = await run(key, "processo", { params, confirm });
    expect(failed.json<Json>().execution).toMatchObject({ status: "failed", credits: 0 });
    expect(await balance()).toBe(3);

    // Contrato próprio da organização: sem preço do VerasJuris.
    respond = () => ok({});
    await call(
      app,
      "PUT",
      hub(`/connectors/${key}/credentials`),
      { credentials: { token: "token-do-escritorio" } },
      owner,
    );
    sent = [];
    const own = await run(key, "processo", { params, confirm: { credits: 2, priceCents: 0 } });
    expect(own.json<Json>().execution).toMatchObject({ status: "succeeded", priceCents: 0 });
    expect(sent[0]!.headers.authorization).toBe("Bearer token-do-escritorio");
    expect(await balance()).toBe(1);

    const broke = await run(key, "processo", { params, confirm: { credits: 2, priceCents: 0 } });
    expect(broke.statusCode).toBe(409);
    expect(await balance()).toBe(1);

    // Trocar o endereço apaga credenciais: elas nunca seguem para outro servidor.
    await call(
      app,
      "PATCH",
      root(`/connectors/${key}`),
      { baseUrl: "https://api.outro.com.br" },
      admin,
    );
    const left = await database.db.select().from(hubConnections);
    expect(left).toHaveLength(0);
  });

  describe("ato com efeito externo", () => {
    const key = "pje-tjpb";
    const soap = (inner: string) =>
      ok(`<s:Envelope xmlns:s="x"><s:Body><r>${inner}</r></s:Body></s:Envelope>`);
    const credentials = { login: "12345678900", senha: "senha-tribunal" };
    const operation = {
      key: "protocolar",
      name: "Protocolar",
      method: "POST",
      path: "",
      bodyType: "xml",
      body: "<a><u>{{cred.login}}</u><t>{{param.texto}}</t></a>",
      params: [{ key: "texto", label: "Texto", type: "string", required: true }],
      mutating: true,
      response: {
        format: "xml",
        success: { path: "sucesso", equals: "true", messagePath: "mensagem" },
        map: { protocolo: "protocoloRecebimento" },
        requiredOutputs: ["protocolo"],
      },
    };
    const confirm = { credits: 0, priceCents: 0, externalEffect: true };

    beforeAll(async () => {
      const copy = await call(
        app,
        "POST",
        root("/connectors/pje/duplicate"),
        { key, name: "PJe TJPB", baseUrl: "https://pje.tjpb.jus.br/pje/intercomunicacao" },
        admin,
      );
      expect(copy.statusCode, copy.body).toBe(201);
      expect(copy.json<Json>().connector.status).toBe("configured");
      await call(app, "PATCH", root(`/connectors/${key}`), { operations: [operation] }, admin);
      respond = () =>
        soap("<sucesso>true</sucesso><protocoloRecebimento>T1</protocoloRecebimento>");
      const path = root(`/connectors/${key}/operations/protocolar/test`);
      const body = { params: { texto: "teste" }, credentials };
      expect((await call(app, "POST", path, body, admin)).statusCode).toBe(409);
      const test = await call(app, "POST", path, { ...body, confirmExternalEffect: true }, admin);
      expect(test.json<Json>().status, test.body).toBe("succeeded");
      await transition(key, "homologate");
      await transition(key, "activate");
      const saved = await call(
        app,
        "PUT",
        hub(`/connectors/${key}/credentials`),
        { credentials },
        owner,
      );
      expect(saved.statusCode, saved.body).toBe(200);
    });

    it("exige confirmação, não repete o envio e guarda o protocolo cifrado", async () => {
      respond = () =>
        soap("<sucesso>true</sucesso><protocoloRecebimento>26000777</protocoloRecebimento>");
      const body = { params: { texto: "petição A" }, idempotencyKey: "envio-0001" };
      expect((await run(key, "protocolar", body)).statusCode).toBe(409);
      expect(sent).toHaveLength(0);

      const first = await run(key, "protocolar", { ...body, confirm });
      expect(first.json<Json>(), first.body).toMatchObject({
        output: { protocolo: "26000777" },
        replayed: false,
      });
      const again = await run(key, "protocolar", { ...body, confirm });
      expect(again.json<Json>()).toMatchObject({
        output: { protocolo: "26000777" },
        replayed: true,
      });
      const twin = await run(key, "protocolar", { ...body, idempotencyKey: "envio-0002", confirm });
      expect(twin.statusCode).toBe(409);
      expect(sent).toHaveLength(1);

      const rows = await database.db.select().from(hubExecutions);
      expect(JSON.stringify(rows)).not.toContain("26000777");
      const history = await call(app, "GET", hub("/executions"), undefined, owner);
      expect(history.body).toContain("26000777");
      const usage = await call(app, "GET", root("/usage"), undefined, admin);
      expect(usage.statusCode, usage.body).toBe(200);
      expect(usage.body).not.toContain("26000777");
    });

    it("não afirma sucesso nem falha quando o retorno é ilegível", async () => {
      respond = () => ok("gateway", 502);
      const result = await run(key, "protocolar", {
        params: { texto: "petição B" },
        idempotencyKey: "envio-0003",
        confirm,
      });
      expect(result.json<Json>().execution.status).toBe("uncertain");
    });

    it("bloqueia duas chamadas iguais simultâneas", async () => {
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      respond = async () => {
        await gate;
        return soap("<sucesso>true</sucesso><protocoloRecebimento>1</protocoloRecebimento>");
      };
      const send = (idempotencyKey: string) =>
        run(key, "protocolar", { params: { texto: "petição C" }, idempotencyKey, confirm });
      const one = send("envio-0004");
      while (sent.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
      const two = await send("envio-0005");
      release();
      expect([(await one).statusCode, two.statusCode]).toEqual([200, 409]);
      expect(sent).toHaveLength(1);
    });
  });

  it("atesta o ato externo em produção só com prova na homologação e consulta no novo endereço", async () => {
    const key = "pje-atesto";
    const xml = (inner: string) => ok(`<e><r>${inner}</r></e>`);
    const op = (name: string, mutating: boolean) => ({
      key: name,
      name,
      method: "POST",
      path: "",
      bodyType: "xml",
      body: "<a/>",
      params: [],
      mutating,
      response: { format: "xml", success: { path: "sucesso", equals: "true" } },
    });
    const created = await call(
      app,
      "POST",
      root("/connectors"),
      {
        key,
        name: "PJe atesto",
        category: "judicial",
        purpose: "Teste de atesto",
        accessMode: "accreditation",
        protocol: "soap",
        baseUrl: "https://hml.tribunal.jus.br/mni",
        operations: [op("consultar", false), op("protocolar", true)],
      },
      admin,
    );
    expect(created.statusCode, created.body).toBe(201);
    respond = () => xml("<sucesso>true</sucesso>");
    const test = (operation: string) =>
      call(
        app,
        "POST",
        root(`/connectors/${key}/operations/${operation}/test`),
        { confirmExternalEffect: true },
        admin,
      );
    const homologate = () =>
      call(
        app,
        "POST",
        root(`/connectors/${key}/transition`),
        { action: "homologate", notes: "aprovado", attestedOperations: ["protocolar"] },
        admin,
      );
    await test("consultar");
    expect((await homologate()).statusCode).toBe(409);
    await test("protocolar");
    await call(
      app,
      "PATCH",
      root(`/connectors/${key}`),
      { baseUrl: "https://pje.tribunal.jus.br/mni" },
      admin,
    );
    expect((await homologate()).statusCode).toBe(409);
    await test("consultar");
    const done = await homologate();
    expect(done.json<Json>().connector.status, done.body).toBe("homologated");
    expect(Object.keys(done.json<Json>().connector.operationTests).sort()).toEqual([
      "consultar",
      "protocolar",
    ]);
  });

  it("conduz a solicitação personalizada até ficar disponível, só para quem pediu", async () => {
    const created = await call(
      app,
      "POST",
      hub("/requests"),
      {
        systemName: "ERP do Escritório",
        purpose: "Consultar clientes do nosso ERP",
        protocol: "rest",
        baseUrl: "https://erp.exemplo.com.br/api",
        handlesPersonalData: true,
      },
      owner,
    );
    expect(created.statusCode, created.body).toBe(201);
    const request = created.json<Json>().request;
    const hours = (Date.parse(request.dueAt) - Date.parse(request.createdAt)) / 3_600_000;
    expect(Math.round(hours)).toBe(48);

    const review = (body: Json) =>
      call(app, "POST", root(`/requests/${request.id}/review`), body, admin);
    const approve = { action: "approve", notes: "tudo certo", connectorKey: "erp-escritorio" };
    expect((await review({ ...approve, technicalOk: true })).statusCode).toBe(400);
    expect(
      (await review({ action: "request_info", notes: "Envie a documentação" })).statusCode,
    ).toBe(200);
    await call(
      app,
      "POST",
      hub(`/requests/${request.id}/reply`),
      { message: "Segue o link" },
      owner,
    );
    const approved = await review({ ...approve, technicalOk: true, securityOk: true });
    expect(approved.json<Json>().request.status, approved.body).toBe("approved");

    const configured = await call(
      app,
      "PATCH",
      root("/connectors/erp-escritorio"),
      {
        credentialScope: "organization",
        auth: {
          type: "static",
          fields: [{ key: "chave", label: "Chave", secret: true, required: true }],
          headers: { "X-Api-Key": "{{cred.chave}}" },
        },
        operations: [
          {
            key: "clientes",
            name: "Listar clientes",
            method: "GET",
            path: "/clientes",
            bodyType: "none",
            params: [],
            mutating: false,
            response: { format: "json" },
          },
        ],
      },
      admin,
    );
    expect(configured.json<Json>().connector.status, configured.body).toBe("configured");
    const test = await call(
      app,
      "POST",
      root("/connectors/erp-escritorio/operations/clientes/test"),
      { credentials: { chave: "abc" } },
      admin,
    );
    expect(test.json<Json>().status, test.body).toBe("succeeded");
    await transition("erp-escritorio", "homologate");
    await transition("erp-escritorio", "activate");
    const row = await database.db.query.hubRequests.findFirst({
      where: eq(hubRequests.id, request.id),
    });
    expect(row?.status).toBe("available");

    const mine = await call(app, "GET", hub("/connectors"), undefined, owner);
    expect(mine.body).toContain("erp-escritorio");
    const theirs = await call(app, "GET", hub("/connectors", otherOrgId), undefined, stranger);
    expect(theirs.body).not.toContain("erp-escritorio");
    const denied = await run("erp-escritorio", "clientes", {}, stranger, otherOrgId);
    expect(denied.statusCode).toBe(404);
  });

  it("recebe webhook assinado, recusa assinatura errada e descarta repetição", async () => {
    const created = await call(
      app,
      "POST",
      hub("/connectors/erp-escritorio/webhooks"),
      { signatureHeader: "X-Signature", signingSecret: "segredo-do-webhook" },
      owner,
    );
    expect(created.statusCode, created.body).toBe(201);
    const { path, webhook } = created.json<Json>();
    const payload = '{"evento":"cliente.criado"}';
    const post = (signature: string) =>
      app.inject({
        method: "POST",
        url: path,
        payload,
        headers: { "content-type": "application/json", "x-signature": signature },
      });
    const good = createHmac("sha256", "segredo-do-webhook").update(payload).digest("hex");
    expect((await post("00")).statusCode).toBe(401);
    expect((await post(good)).json<Json>()).toEqual({ received: true, duplicate: false });
    expect((await post(`sha256=${good}`)).json<Json>().duplicate).toBe(true);
    const events = await call(app, "GET", hub(`/webhooks/${webhook.id}/events`), undefined, owner);
    expect(events.json<Json>().items).toHaveLength(1);
    expect(events.json<Json>().items[0].payload).toBe(payload);
    await call(app, "POST", hub(`/webhooks/${webhook.id}/deactivate`), {}, owner);
    expect((await post(good)).statusCode).toBe(404);
  });

  it("com a chave geral desligada, nenhuma chamada sai", async () => {
    const result = await call(
      offline,
      "POST",
      hub("/connectors/banco_central/operations/serie/execute"),
      { params: { codigo: "1", inicio: "01/01/2026", fim: "31/01/2026" } },
      owner,
    );
    expect(result.statusCode).toBe(503);
  });
});
