import {
  createHash,
  createHmac,
  generateKeyPairSync,
  sign as signBytes,
  type KeyObject,
} from "node:crypto";
import { AsaasCommerce, AsaasPaymentProvider, type HubTransport } from "@verasjuris/ai";
import {
  apiUsageDaily,
  auditEvents,
  chatThreads,
  courts,
  crmClients,
  dataImports,
  deadlines,
  judicialProcesses,
  legalMatters,
  organizationCommercialGrants,
  platformStaff,
  seedReferenceData,
  users,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { eq } from "drizzle-orm";
import type { FastifyInstance, InjectOptions } from "fastify";
import { zipSync, strToU8 } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { fakeAsaas, type Json } from "./asaas.fixtures.js";
import { bootstrapEtapa6, type Etapa6Setup } from "./etapa6.fixtures.js";
import { syncCommercialCatalog } from "./modules/commerce/catalog-sync.js";
import { EntitlementService } from "./modules/finance/entitlement-service.js";
import { parseCsv, readDate } from "./modules/imports/parse.js";
import { forgetBrands } from "./modules/corporate/brand-lookup.js";
import { call, sessionFrom, testPassword } from "./test-helpers.js";

const TOKEN = "token-de-teste-com-mais-de-32-letras";
const CRON = "segredo-do-cron";
const ISSUER = "https://login.empresa.com.br";
const WEB = "http://127.0.0.1:3000";

/** Provedor de login de mentira, com chave e assinatura de verdade. */
function fakeIdp() {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const codes = new Map<string, { claims: Json; challenge: string; redirect: string }>();
  const token = (claims: Json, key: KeyObject = pair.privateKey) => {
    const body = [{ alg: "RS256", kid: "k1" }, claims]
      .map((item) => Buffer.from(JSON.stringify(item)).toString("base64url"))
      .join(".");
    return `${body}.${signBytes("sha256", Buffer.from(body), key).toString("base64url")}`;
  };
  return {
    forged: false,
    /** Faz o papel da tela de login: recebe o endereço e devolve o código. */
    authorize(url: string, person: Json) {
      const query = new URL(url).searchParams;
      const code = `code-${codes.size + 1}`;
      codes.set(code, {
        challenge: query.get("code_challenge")!,
        redirect: query.get("redirect_uri")!,
        claims: {
          iss: ISSUER,
          aud: query.get("client_id"),
          exp: Math.floor(Date.now() / 1_000) + 300,
          nonce: query.get("nonce"),
          ...person,
        },
      });
      return { code, state: query.get("state")! };
    },
    answer(path: string, body: string | undefined, authorization?: string): Json | null {
      if (path === "/.well-known/openid-configuration") {
        return {
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          jwks_uri: `${ISSUER}/jwks`,
        };
      }
      if (path === "/jwks") {
        return { keys: [{ ...pair.publicKey.export({ format: "jwk" }), kid: "k1", use: "sig" }] };
      }
      if (path !== "/token") return null;
      const form = new URLSearchParams(body);
      const grant = codes.get(form.get("code")!);
      codes.delete(form.get("code")!);
      const verifier = createHash("sha256").update(form.get("code_verifier")!).digest("base64url");
      if (
        !grant ||
        grant.challenge !== verifier ||
        grant.redirect !== form.get("redirect_uri") ||
        authorization !== `Basic ${Buffer.from("app-1:segredo-1").toString("base64")}`
      ) {
        return null;
      }
      return { id_token: token(grant.claims, this.forged ? other.privateKey : pair.privateKey) };
    },
  };
}

describe("serviços, API e recursos corporativos", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  const { state, fetchImpl } = fakeAsaas();
  const options = { apiKey: "$aact_hmlg_x", environment: "sandbox" as const, webhookToken: TOKEN };
  const idp = fakeIdp();
  const dns = new Map<string, string>();
  const hooks: Array<{ headers: Record<string, string>; body: string }> = [];
  const online = new Set<string>();
  let hookStatus = 200;
  let app: FastifyInstance;
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let s: Etapa6Setup;

  const transport: HubTransport = async (request) => {
    const url = new URL(request.url);
    const reply = (status: number, body: unknown = {}) => ({
      status,
      headers: {},
      body: JSON.stringify(body),
    });
    if (url.origin === ISSUER) {
      const body = idp.answer(
        url.pathname,
        request.body?.toString(),
        request.headers.authorization,
      );
      return body ? reply(200, body) : reply(400);
    }
    if (url.host === "sistema.cliente.com.br") {
      hooks.push({ headers: request.headers, body: String(request.body) });
      return reply(hookStatus);
    }
    if (online.has(url.host)) return reply(200, { proof: "verasjuris-marca-propria" });
    throw new Error("sem resposta");
  };

  const org = (path = "", id = s.orgA) => `/v1/organizations/${id}${path}`;
  const owner = (method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: Json) =>
    call(app, method, org(path), body, s.ownerA);
  const admin = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: Json) =>
    call(app, method, `/v1/platform${path}`, body, s.ownerB);
  const inject = (request: InjectOptions) => app.inject(request);
  const pulse = async () => {
    const res = await inject({
      method: "GET",
      url: "/cron/pulse",
      headers: { authorization: `Bearer ${CRON}` },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Json>();
  };
  const can = async (featureKey: string) =>
    new EntitlementService(database.db).checkFeature({ organizationId: s.orgA, featureKey });

  /** Compra e paga de verdade pelo caminho da loja, como o cliente faria. */
  const purchase = async (sku: string, interval: string, extra: Json = {}) => {
    const res = await owner("POST", "/store/orders", {
      sku,
      interval,
      paymentMethod: "pix",
      payerName: "Ana Souza",
      payerDocument: "529.982.247-25",
      acceptTerms: true,
      idempotencyKey: `compra-${sku}-${Math.random()}`,
      ...extra,
    });
    expect(res.statusCode, res.body).toBe(201);
    const payment = [...state.payments.values()].at(-1)!;
    const paid = await inject({
      method: "POST",
      url: "/v1/webhooks/payments/asaas",
      headers: { "asaas-access-token": TOKEN, "content-type": "application/json" },
      payload: {
        id: `evt_${Math.random()}`,
        event: "PAYMENT_RECEIVED",
        payment: { ...payment, status: "RECEIVED" },
      },
    });
    expect(paid.statusCode).toBeLessThan(300);
    return res.json<Json>();
  };
  const byProposal = async (sku: string, interval: string, limits: Json = {}) => {
    const asked = await owner("POST", "/store/proposals", {
      sku,
      need: "Precisamos disto na empresa toda.",
    });
    expect(asked.statusCode, asked.body).toBe(201);
    const { id } = asked.json<Json>().items.find((item: Json) => item.sku === sku);
    const sent = await admin("POST", `/finance/proposals/${id}/send`, {
      amountCents: 500_000,
      interval,
      limits,
      conditions: "Tudo o que combinamos por escrito.",
      validDays: 10,
    });
    expect(sent.statusCode, sent.body).toBe(200);
    return purchase(sku, interval, { proposalId: id });
  };
  const jobs = async () => (await owner("GET", "/services")).json<Json>().items as Json[];
  const upload = (path: string, name: string, data: string | Uint8Array, cookie: string) => {
    const mark = "----teste";
    const content = Buffer.concat([
      Buffer.from(
        `--${mark}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      Buffer.from(data),
      Buffer.from(`\r\n--${mark}--\r\n`),
    ]);
    return inject({
      method: "POST",
      url: path,
      headers: {
        "x-verasjuris-request": "1",
        "content-type": `multipart/form-data; boundary=${mark}`,
        cookie: `vj_session=${cookie}`,
      },
      payload: content,
    });
  };

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    await syncCommercialCatalog(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: WEB,
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste-com-mais-de-32-caracteres",
      paymentProvider: new AsaasPaymentProvider({ ...options, fetchImpl }),
      asaas: new AsaasCommerce({ ...options, fetchImpl, wait: async () => {} }),
      cronSecret: CRON,
      integrationHub: {
        transport,
        liveCalls: true,
        resolveTxt: async (name) => (dns.has(name) ? [[dns.get(name)!]] : []),
      },
    });
    s = await bootstrapEtapa6(app, email, "negocio");
    const session = await call(app, "GET", "/v1/auth/session", undefined, s.ownerB);
    await database.db.insert(platformStaff).values({
      userId: session.json<Json>().account.user.id,
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
    await admin("POST", "/finance/check", { connectWebhook: true });
    const open = await admin("POST", "/finance/sales", { open: true, confirm: true });
    expect(open.json<Json>().sales.open).toBe(true);
  });
  afterAll(async () => {
    await app?.close();
    await database?.close();
  });

  describe("serviços e migração", () => {
    it("pagamento abre o trabalho; encontro, entrega e aceite", async () => {
      await purchase("SRV_IMPL_ESSENCIAL", "one_time");
      const [job] = await jobs();
      expect(job).toMatchObject({ sku: "SRV_IMPL_ESSENCIAL", status: "open", sessionsLeft: 1 });
      const ask = () =>
        owner("POST", `/services/${job!.id}/sessions`, {
          options: [new Date(Date.now() + 86_400_000).toISOString()],
          note: "",
        });
      const asked = await ask();
      expect(asked.statusCode, asked.body).toBe(201);
      expect((await ask()).statusCode).toBe(409);
      const session = (await jobs())[0]!.sessions[0];
      // O cliente não acessa a área da equipe.
      expect(
        (await call(app, "GET", "/v1/platform/services", undefined, s.ownerA)).statusCode,
      ).toBe(403);
      const confirmed = await admin("POST", `/services/${job!.id}/sessions/${session.id}/confirm`, {
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        durationMinutes: 60,
        meetingUrl: "https://meet.example.com/abc",
      });
      expect(confirmed.statusCode, confirmed.body).toBe(200);
      expect(email.outbox.some((m) => m.subject.startsWith("Encontro confirmado"))).toBe(true);
      const early = await admin("POST", `/services/${job!.id}/deliver`, { note: "Tudo pronto." });
      expect(early.statusCode).toBe(409);
      await admin("PATCH", `/services/${job!.id}`, {
        steps: job!.steps.map((step: Json) => ({ key: step.key, done: true })),
      });
      const done = await admin("POST", `/services/${job!.id}/deliver`, { note: "Tudo pronto." });
      expect(done.statusCode, done.body).toBe(200);
      const back = await owner("POST", `/services/${job!.id}/decision`, {
        accept: false,
        reason: "Falta convidar a Júlia.",
      });
      expect(back.statusCode, back.body).toBe(200);
      expect((await jobs())[0]!.status).toBe("open");
      await admin("POST", `/services/${job!.id}/deliver`, { note: "Agora sim." });
      await owner("POST", `/services/${job!.id}/decision`, { accept: true });
      expect((await jobs())[0]!.status).toBe("accepted");
      // Outra organização não enxerga.
      const stranger = await call(app, "GET", org("/services", s.orgB), undefined, s.ownerA);
      expect(stranger.statusCode).toBe(404);
    });

    it("lê planilhas difíceis", () => {
      expect(parseCsv('\uFEFFNome;Obs\r\n"Silva; Filho";"disse ""oi""\nlinha 2"\r\n')).toEqual([
        ["Nome", "Obs"],
        ["Silva; Filho", 'disse "oi"\nlinha 2'],
      ]);
      expect(readDate("31/12/2026")?.toISOString()).toBe("2027-01-01T02:59:00.000Z");
      expect(readDate("46387")?.toISOString()).toBe("2027-01-01T02:59:00.000Z");
      expect(readDate("31/02/2026")).toBeNull();
    });

    it("importa clientes, processos e prazos, aponta erros e desfaz", async () => {
      await database.db.insert(organizationCommercialGrants).values(
        ["clients.active", "matters.active", "processes.active"].map((featureKey) => ({
          organizationId: s.orgA,
          skuCode: "TESTE",
          featureKey,
          limitType: "count" as const,
          limitValue: 5_000,
        })),
      );
      await purchase("SRV_MIG_ESTRUTURADA", "one_time");
      const job = (await jobs()).find((item) => item.sku === "SRV_MIG_ESTRUTURADA")!;
      const base = org(`/services/${job.id}/imports`);
      const send = (kind: string, name: string, data: string | Uint8Array, cookie = s.ownerA) =>
        upload(`${base}?kind=${kind}`, name, data, cookie);

      const clients = await send(
        "clients",
        "clientes.csv",
        "Nome;CPF ou CNPJ;E-mail\nMaria da Silva;529.982.247-25;maria@exemplo.com\nPadaria Pão Bom;11.222.333/0001-81;\nJosé Errado;111.111.111-11;\nMaria de novo;52998224725;\n",
      );
      expect(clients.statusCode, clients.body).toBe(201);
      const preview = clients.json<Json>();
      expect(preview).toMatchObject({ total: 4, ready: 2, status: "preview" });
      expect(preview.problems.map((p: Json) => p.line)).toEqual([4, 5]);
      const before = await database.db.$count(crmClients);
      const saved = await call(app, "POST", `${base}/${preview.id}/confirm`, {}, s.ownerA);
      expect(saved.statusCode, saved.body).toBe(200);
      expect(await database.db.$count(crmClients)).toBe(before + 2);
      expect(
        (await call(app, "POST", `${base}/${preview.id}/confirm`, {}, s.ownerA)).statusCode,
      ).toBe(409);
      // Os dados da planilha não ficam guardados em dobro.
      const kept = await database.db.query.dataImports.findFirst({
        where: eq(dataImports.id, preview.id),
      });
      expect(kept!.rows).toEqual([]);

      // Excel com célula vazia no meio: a coluna não pode andar para o lado.
      const xlsx = zipSync({
        "xl/worksheets/sheet1.xml": strToU8(
          `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Número do processo</t></is></c><c r="B1" t="inlineStr"><is><t>Vara</t></is></c><c r="C1" t="inlineStr"><is><t>Cliente</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>0800001-32.2024.8.15.2001</t></is></c><c r="C2" t="inlineStr"><is><t>Maria da Silva</t></is></c></row></sheetData></worksheet>`,
        ),
      });
      const processes = (await send("processes", "processos.xlsx", xlsx)).json<Json>();
      expect(processes.problems).toEqual([]);
      const imported = await call(app, "POST", `${base}/${processes.id}/confirm`, {}, s.ownerA);
      expect(imported.statusCode, imported.body).toBe(200);
      const [process] = await database.db
        .select({ court: courts.code, matter: legalMatters.title })
        .from(judicialProcesses)
        .innerJoin(courts, eq(courts.id, judicialProcesses.tribunalId))
        .innerJoin(legalMatters, eq(legalMatters.id, judicialProcesses.legalMatterId))
        .where(eq(judicialProcesses.cnjNumberNormalized, "08000013220248152001"));
      expect(process).toEqual({ court: "TJPB", matter: "Processo 0800001-32.2024.8.15.2001" });

      const due = (
        await send(
          "deadlines",
          "prazos.csv",
          "Prazo,Vencimento,Número do processo\nContestação,20/01/2027,0800001-32.2024.8.15.2001\n",
        )
      ).json<Json>();
      await call(app, "POST", `${base}/${due.id}/confirm`, {}, s.ownerA);
      const deadline = await database.db.query.deadlines.findFirst({
        where: eq(deadlines.title, "Contestação"),
      });
      expect(deadline!.status).toBe("pending_confirmation");

      // Desfazer o que já tem ligação é recusado; do mais novo para o mais velho, funciona.
      const undo = (id: string) => call(app, "POST", `${base}/${id}/undo`, {}, s.ownerA);
      expect((await undo(preview.id)).statusCode).toBe(409);
      for (const id of [due.id, processes.id, preview.id]) {
        const res = await undo(id);
        expect(res.statusCode, res.body).toBe(200);
      }
      expect(await database.db.$count(crmClients)).toBe(before);

      expect((await send("clients", "x.pdf", "x")).statusCode).toBe(400);
      expect((await send("clients", "x.csv", "Telefone\n1\n")).statusCode).toBe(400);
      expect((await send("clients", "x.csv", "Nome\nA B\n", s.ownerB)).statusCode).toBe(403);
    });
  });

  describe("API", () => {
    const get = (path: string, key: string) =>
      inject({
        method: "GET",
        url: `/v1/public${path}`,
        headers: { authorization: `Bearer ${key}` },
      });

    it("sem plano não cria chave; com plano lê só o permitido e conta a cota", async () => {
      const wanted = { name: "ERP", scopes: ["clients.read", "matters.read"] };
      expect((await owner("POST", "/api-access/keys", wanted)).statusCode).toBe(402);
      await purchase("API_BASIC", "monthly");
      const made = await owner("POST", "/api-access/keys", wanted);
      expect(made.statusCode, made.body).toBe(201);
      const { key, keys } = made.json<Json>();
      expect(JSON.stringify((await owner("GET", "/api-access")).json())).not.toContain(key);

      const list = await get("/clients?limit=1", key);
      expect(list.statusCode, list.body).toBe(200);
      const page = list.json<Json>();
      expect(Object.keys(page.items[0]).sort()).toEqual(
        ["createdAt", "email", "id", "name", "phone", "status", "type", "updatedAt"].sort(),
      );
      const seen = new Set([page.items[0].id]);
      let cursor = page.nextCursor;
      while (cursor) {
        const next = (await get(`/clients?limit=1&cursor=${cursor}`, key)).json<Json>();
        for (const item of next.items) {
          expect(seen.has(item.id)).toBe(false);
          seen.add(item.id);
        }
        cursor = next.nextCursor;
      }
      const mine = await database.db.$count(crmClients, eq(crmClients.organizationId, s.orgA));
      expect(seen.size).toBe(mine);
      const future = new Date(Date.now() + 60_000).toISOString();
      expect((await get(`/clients?updatedSince=${future}`, key)).json<Json>().items).toHaveLength(
        0,
      );
      expect((await get(`/clients/${page.items[0].id}`, key)).statusCode).toBe(200);
      const [foreign] = await database.db
        .select({ id: crmClients.id })
        .from(crmClients)
        .where(eq(crmClients.organizationId, s.orgB));
      if (foreign) expect((await get(`/clients/${foreign.id}`, key)).statusCode).toBe(404);
      expect((await get("/deadlines", key)).statusCode).toBe(403);
      expect((await get("/clients", `${key}x`)).statusCode).toBe(401);
      expect((await inject({ method: "GET", url: "/v1/public/clients" })).statusCode).toBe(401);

      const usage = (await get("/usage", key)).json<Json>();
      expect(usage.limit).toBe(10_000);
      expect(usage.used).toBeGreaterThan(2);
      await database.db.update(apiUsageDaily).set({ calls: 10_000 });
      expect((await get("/clients", key)).statusCode).toBe(402);
      await database.db.update(apiUsageDaily).set({ calls: 1 });

      await owner("DELETE", `/api-access/keys/${keys[0].id}`);
      expect((await get("/clients", key)).statusCode).toBe(401);
      const manual = (await inject({ method: "GET", url: "/v1/public/openapi.json" })).json<Json>();
      expect(manual.paths["/clients"].get.description).toContain("clients.read");
    });

    it("respeita o limite por minuto do plano", async () => {
      const { key } = (
        await owner("POST", "/api-access/keys", { name: "Rápido", scopes: ["tasks.read"] })
      ).json<Json>();
      const codes = [];
      for (let i = 0; i < 65; i += 1) codes.push((await get("/tasks", key)).statusCode);
      expect(codes).toContain(429);
    });

    it("avisa o sistema do cliente uma vez, assinado e sem dado pessoal", async () => {
      const wanted = { url: "https://sistema.cliente.com.br/aviso", events: ["client.created"] };
      expect((await owner("POST", "/api-access/webhooks", wanted)).statusCode).toBe(402);
      await purchase("API_PRO", "monthly");
      expect(
        (await owner("POST", "/api-access/webhooks", { ...wanted, url: "https://10.0.0.1/x" }))
          .statusCode,
      ).toBe(400);
      const made = (await owner("POST", "/api-access/webhooks", wanted)).json<Json>();
      expect(made.secret).toMatch(/^whsec_/);
      const created = await owner("POST", "/crm/clients", {
        personType: "person",
        fullName: "Fulano Avisado",
      });
      expect(created.statusCode, created.body).toBe(201);
      await pulse();
      await pulse();
      expect(hooks).toHaveLength(1);
      const [hook] = hooks;
      expect(hook!.body).not.toContain("Fulano");
      expect(JSON.parse(hook!.body).event).toBe("client.created");
      const [, at, mac] = hook!.headers["x-verasjuris-signature"]!.match(/^t=(\d+),v1=(\w+)$/)!;
      expect(mac).toBe(
        createHmac("sha256", made.secret).update(`${at}.${hook!.body}`).digest("hex"),
      );
      // Falha fica na fila e o registro mostra a resposta.
      hookStatus = 500;
      await owner("POST", "/crm/clients", { personType: "person", fullName: "Outro" });
      await pulse();
      const log = (
        await owner("GET", `/api-access/webhooks/${made.webhooks[0].id}/deliveries`)
      ).json<Json>();
      expect(log.items[0]).toMatchObject({ status: "pending", attempts: 1, responseStatus: 500 });
      hookStatus = 200;
    });
  });

  describe("login corporativo", () => {
    const start = (address: string, origin = WEB) =>
      inject({
        method: "POST",
        url: "/v1/auth/sso/start",
        headers: { "x-verasjuris-request": "1", origin },
        payload: { email: address },
      });
    const enter = async (person: Json, address = person.email as string) => {
      const first = await start(address);
      const { url } = first.json<Json>();
      expect(url, first.body).toBeTruthy();
      const browser = first.cookies.find((item) => item.name === "vj_sso")!.value;
      const answer = idp.authorize(url, person);
      const finish = (cookies: Record<string, string> = { vj_sso: browser }) =>
        inject({
          method: "POST",
          url: "/v1/auth/sso/finish",
          headers: { "x-verasjuris-request": "1" },
          cookies,
          payload: answer,
        });
      return finish;
    };
    const settings = {
      issuer: ISSUER,
      clientId: "app-1",
      clientSecret: "segredo-1",
      enabled: true,
      autoProvision: true,
      required: false,
    };

    it("exige contrato, domínio provado e provedor válido", async () => {
      expect((await owner("PUT", "/enterprise/sso", settings)).statusCode).toBe(402);
      await byProposal("ENT_SSO_SCIM", "monthly");
      expect((await owner("PUT", "/enterprise/sso", settings)).statusCode).toBe(409);
      expect(
        (await owner("POST", "/enterprise/sso/domains", { domain: "gmail.com" })).statusCode,
      ).toBe(400);
      const { domains } = (
        await owner("POST", "/enterprise/sso/domains", { domain: "empresa.com.br" })
      ).json<Json>();
      const verify = `/enterprise/sso/domains/${domains[0].id}/verify`;
      expect((await owner("POST", verify, {})).statusCode).toBe(409);
      dns.set(domains[0].record.name, domains[0].record.value);
      expect((await owner("POST", verify, {})).json<Json>().domains[0].verified).toBe(true);
      const saved = await owner("PUT", "/enterprise/sso", settings);
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.body).not.toContain("segredo-1");
      expect(
        (await owner("PUT", "/enterprise/sso", { ...settings, required: true })).statusCode,
      ).toBe(409);
      expect((await start("alguem@outra.com.br")).json<Json>().url).toBeNull();
    });

    it("cria a conta no primeiro acesso e recusa o que não prova quem é", async () => {
      await database.db.insert(organizationCommercialGrants).values({
        organizationId: s.orgA,
        skuCode: "TESTE",
        featureKey: "seats",
        limitType: "count",
        limitValue: 50,
      });
      const julia = { sub: "u-1", email: "julia@empresa.com.br", name: "Júlia Lima" };
      const finish = await enter(julia);
      expect((await finish({ vj_sso: "outro-navegador" })).statusCode).toBe(401);
      const good = await (await enter(julia))();
      expect(good.statusCode, good.body).toBe(200);
      const session = await call(
        app,
        "GET",
        "/v1/auth/session",
        undefined,
        sessionFrom(good.headers),
      );
      const { account } = session.json<Json>();
      expect(account.user.email).toBe(julia.email);
      expect(account.memberships).toHaveLength(1);
      expect(account.memberships[0]).toMatchObject({ organizationId: s.orgA, roles: ["member"] });

      const outsider = await enter({ sub: "u-2", email: "x@outra.com.br" }, julia.email);
      expect((await outsider()).statusCode).toBe(403);
      const unverified = await enter({ ...julia, email_verified: false });
      expect((await unverified()).statusCode).toBe(401);
      const replay = await enter({ ...julia, nonce: "outro" });
      expect((await replay()).statusCode).toBe(401);
      idp.forged = true;
      expect((await (await enter(julia))()).statusCode).toBe(401);
      idp.forged = false;
    });

    it("nunca abre a conta de quem é da equipe", async () => {
      const [staff] = await database.db.select().from(platformStaff);
      await database.db
        .update(users)
        .set({ email: "chefe@empresa.com.br" })
        .where(eq(users.id, staff!.userId));
      const finish = await enter({ sub: "u-9", email: "chefe@empresa.com.br" });
      expect((await finish()).statusCode).toBe(403);
    });

    it("obrigatório bloqueia a senha dos membros, menos a do dono", async () => {
      const on = await owner("PUT", "/enterprise/sso", {
        ...settings,
        clientSecret: "",
        required: true,
      });
      expect(on.statusCode, on.body).toBe(200);
      const login = (address: string) =>
        call(app, "POST", "/v1/auth/login", { email: address, password: testPassword });
      const [julia, ana] = await Promise.all(
        ["julia@empresa.com.br", "ana@empresa.com.br"].map((address) =>
          database.db.query.users.findFirst({ where: eq(users.email, address) }),
        ),
      );
      expect(ana).toBeUndefined();
      const session = await call(app, "GET", "/v1/auth/session", undefined, s.ownerA);
      const me = session.json<Json>().account.user;
      const hash = (await database.db.query.users.findFirst({ where: eq(users.id, me.id) }))!;
      await database.db
        .update(users)
        .set({ passwordHash: hash.passwordHash })
        .where(eq(users.id, julia!.id));
      await database.db
        .update(users)
        .set({ email: "ana@empresa.com.br" })
        .where(eq(users.id, me.id));
      expect((await login("julia@empresa.com.br")).statusCode).toBe(403);
      expect((await login("ana@empresa.com.br")).statusCode).toBe(200);
    });

    it("SCIM cria, busca, suspende e protege o dono", async () => {
      const { token } = (await owner("POST", "/enterprise/scim/key", {})).json<Json>();
      const scim = (method: InjectOptions["method"], path: string, body?: Json, key = token) =>
        inject({
          method,
          url: `/v1/scim/v2${path}`,
          headers: {
            authorization: `Bearer ${key}`,
            ...(body ? { "content-type": "application/scim+json" } : {}),
          },
          ...(body ? { payload: JSON.stringify(body) } : {}),
        });
      expect((await scim("GET", "/Users", undefined, "errada")).statusCode).toBe(401);
      const created = await scim("POST", "/Users", {
        userName: "Rui@Empresa.com.br",
        externalId: "ext-7",
        name: { givenName: "Rui", familyName: "Costa" },
        active: true,
      });
      expect(created.statusCode, created.body).toBe(201);
      const rui = created.json<Json>();
      expect(rui).toMatchObject({ userName: "rui@empresa.com.br", active: true });
      expect((await scim("POST", "/Users", { userName: "rui@empresa.com.br" })).statusCode).toBe(
        409,
      );
      expect((await scim("POST", "/Users", { userName: "z@outra.com.br" })).statusCode).toBe(400);
      const found = await scim(
        "GET",
        `/Users?filter=${encodeURIComponent('userName eq "RUI@empresa.com.br"')}`,
      );
      expect(found.json<Json>()).toMatchObject({ totalResults: 1 });
      const byExternal = await scim(
        "GET",
        `/Users?filter=${encodeURIComponent('externalId eq "ext-7"')}`,
      );
      expect(byExternal.json<Json>().Resources[0].id).toBe(rui.id);

      // Como o Microsoft Entra manda: operação com maiúscula e "False" em texto.
      const off = await scim("PATCH", `/Users/${rui.id}`, {
        Operations: [{ op: "Replace", path: "active", value: "False" }],
      });
      expect(off.json<Json>().active).toBe(false);
      expect((await (await enter({ sub: "u-7", email: "rui@empresa.com.br" }))()).statusCode).toBe(
        403,
      );
      await scim("PATCH", `/Users/${rui.id}`, {
        Operations: [{ op: "replace", value: { active: true } }],
      });
      expect((await (await enter({ sub: "u-7", email: "rui@empresa.com.br" }))()).statusCode).toBe(
        200,
      );
      const boss = (
        await scim("GET", `/Users?filter=${encodeURIComponent('userName eq "ana@empresa.com.br"')}`)
      ).json<Json>().Resources[0];
      expect((await scim("DELETE", `/Users/${boss.id}`)).statusCode).toBe(409);
      expect((await scim("DELETE", `/Users/${rui.id}`)).statusCode).toBe(204);
      expect((await scim("GET", `/Users/${rui.id}`)).statusCode).toBe(404);
      await owner("DELETE", "/enterprise/scim/key");
      expect((await scim("GET", "/Users")).statusCode).toBe(401);
    });
  });

  describe("marca própria, ambiente e urgência", () => {
    const brand = {
      name: "Silva Jurídico",
      color: "#1A5F4A",
      supportEmail: "ajuda@silva.adv.br",
      domain: "painel.silva.adv.br",
      logo: "data:image/png;base64,iVBORw0KGgo=",
    };
    const at = async (host: string) =>
      (await inject({ method: "GET", url: `/v1/public/brand?host=${host}` })).json<Json>().brand;

    it("configura com a implantação e só vai ao ar com a mensalidade e o domínio provado", async () => {
      expect((await owner("PUT", "/enterprise/branding", brand)).statusCode).toBe(402);
      await byProposal("WL_SETUP", "one_time");
      expect((await jobs()).some((job) => job.sku === "WL_SETUP")).toBe(true);
      expect(
        (await owner("PUT", "/enterprise/branding", { ...brand, color: "#FFEE00" })).statusCode,
      ).toBe(400);
      expect(
        (await owner("PUT", "/enterprise/branding", { ...brand, domain: "x.verasjuris.com" }))
          .statusCode,
      ).toBe(400);
      const saved = await owner("PUT", "/enterprise/branding", brand);
      expect(saved.statusCode, saved.body).toBe(200);
      const { domain } = saved.json<Json>();
      const check = async () =>
        (await owner("POST", "/enterprise/branding/check", {})).json<Json>().domain.status;
      expect(await check()).toBe("verification_pending");
      dns.set(domain.records[0].name, domain.records[0].value);
      expect(await check()).toBe("verified");
      expect(email.outbox.some((m) => m.subject === "Domínio de cliente para ligar")).toBe(true);
      online.add(brand.domain);
      await pulse();
      expect(await at(brand.domain)).toBeNull();
      await byProposal("WL_MONTHLY", "monthly");
      forgetBrands(database.db);
      expect(await at(brand.domain)).toMatchObject({ name: brand.name, color: brand.color });
      expect(await at("outro.silva.adv.br")).toBeNull();
      const logo = await inject({
        method: "GET",
        url: (await at(brand.domain)).logoUrl.replace("/api", ""),
      });
      expect(logo.headers["content-type"]).toContain("image/png");
    });

    it("aceita o acesso pelo domínio do cliente e escreve e-mails com a marca", async () => {
      const post = (origin: string) =>
        inject({
          method: "POST",
          url: "/v1/auth/password-reset/request",
          headers: { "x-verasjuris-request": "1", origin },
          payload: { email: "julia@empresa.com.br" },
        });
      expect((await post("https://invasor.com.br")).statusCode).toBe(403);
      const sent = await post(`https://${brand.domain}`);
      expect(sent.statusCode, sent.body).toBe(200);
      const message = email.outbox.at(-1)!;
      expect(message.text).toContain(`https://${brand.domain}/redefinir-senha`);
      expect(message.fromName).toBe(brand.name);
      expect(message.html).toContain(brand.color);
      expect(`${message.subject}${message.text}${message.html}`).not.toContain("VerasJuris");
    });

    it("acompanha o ambiente dedicado e avisa quando cai", async () => {
      const input = { organizationId: s.orgA, url: "https://dedicado.silva.adv.br", region: "BR" };
      expect((await admin("POST", "/environments", input)).statusCode).toBe(402);
      await byProposal("ENV_DEDICATED", "monthly");
      online.add("dedicado.silva.adv.br");
      const added = await admin("POST", "/environments", input);
      expect(added.json<Json>().items[0].status, added.body).toBe("online");
      online.delete("dedicado.silva.adv.br");
      await pulse();
      expect((await owner("GET", "/enterprise/environments")).json<Json>().items[0].status).toBe(
        "offline",
      );
      expect(email.outbox.some((m) => m.subject === "Ambiente dedicado fora do ar")).toBe(true);
    });

    it("urgência tem hora, insiste até a resposta e entra na medição", async () => {
      const open = () =>
        call(
          app,
          "POST",
          "/v1/inbox/support",
          {
            audience: "client",
            subject: "Sistema parado",
            body: "Ninguém consegue entrar.",
            urgent: true,
          },
          s.ownerA,
        );
      expect((await open()).statusCode).toBe(402);
      await byProposal("ENT_CRITICAL_SUPPORT", "monthly", { "support.response_minutes": 30 });
      expect((await can("support.response_minutes")).limitValue).toBe(30);
      const res = await open();
      expect(res.statusCode, res.body).toBe(201);
      const { thread } = res.json<Json>();
      const alerts = () => email.outbox.filter((m) => /^urgente/i.test(m.subject)).length;
      expect(alerts()).toBe(1);
      await pulse();
      expect(alerts()).toBe(1);
      const past = (minutes: number) => new Date(Date.now() - minutes * 60_000);
      await database.db
        .update(chatThreads)
        .set({ createdAt: past(20), dueAt: past(-10) })
        .where(eq(chatThreads.id, thread.id));
      await pulse();
      await pulse();
      expect(alerts()).toBe(2);
      await admin("POST", `/support/${thread.id}/messages`, {
        body: "Estamos vendo.",
        mediaIds: [],
      });
      await database.db
        .update(chatThreads)
        .set({ dueAt: past(-1) })
        .where(eq(chatThreads.id, thread.id));
      await pulse();
      expect(alerts()).toBe(2);
      expect((await owner("GET", "/critical-support")).json<Json>()).toMatchObject({
        total: 1,
        onTime: 1,
      });
    });

    it("integração sob medida vira trabalho com etapas", async () => {
      await byProposal("ENT_CUSTOM_INTEGRATIONS", "one_time", { "service.sessions": 2 });
      const job = (await jobs()).find((item) => item.sku === "ENT_CUSTOM_INTEGRATIONS");
      expect(job).toMatchObject({ status: "open", sessionsLeft: 2 });
    });

    it("tudo fica registrado na auditoria", async () => {
      const rows = await database.db
        .selectDistinct({ action: auditEvents.action })
        .from(auditEvents);
      const actions = rows.map((row) => row.action);
      for (const action of [
        "service.delivered",
        "import.completed",
        "import.undone",
        "api.key_created",
        "corporate_login.saved",
        "corporate_login.member_suspended",
        "brand.updated",
        "environment.registered",
      ]) {
        expect(actions).toContain(action);
      }
    });
  });
});
