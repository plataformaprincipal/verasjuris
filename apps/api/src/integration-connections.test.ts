import { gzipSync } from "node:zlib";
import type { HubHttpRequest, HubHttpResponse } from "@verasjuris/ai";
import {
  hubCertificates,
  hubConnections,
  notifications,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { makeTestCertificate } from "@verasjuris/security/testing";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { notifyExpiringCertificates } from "./modules/integration-hub/certificate-service.js";
import { call, registerVerified } from "./test-helpers.js";

// biome-ignore lint/suspicious/noExplicitAny: respostas heterogêneas nos testes.
type Json = Record<string, any>;

describe("Minhas conexões", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let cookie: string;
  let otherCookie: string;
  let userId: string;
  let otherId: string;
  let orgId: string;
  let sent: HubHttpRequest[] = [];
  let respond: (request: HubHttpRequest) => HubHttpResponse;
  const json = (body: unknown, status = 200): HubHttpResponse => ({
    status,
    headers: {},
    body: JSON.stringify(body),
  });
  const soap = (ok: boolean, message: string): HubHttpResponse => ({
    status: 200,
    headers: {},
    body: `<s:Envelope xmlns:s="x"><s:Body><r><sucesso>${ok}</sucesso><mensagem>${message}</mensagem></r></s:Body></s:Envelope>`,
  });
  const hub = (suffix: string) => `/v1/organizations/${orgId}/integration-hub${suffix}`;
  const root = (suffix: string) => `/v1/platform/integration-hub${suffix}`;
  const PROCESS = "0800001-22.2026.8.15.0001";

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "https://www.exemplo.com",
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
      integrationHub: {
        liveCalls: true,
        transport: async (request) => {
          sent.push(request);
          return respond(request);
        },
      },
    });
    const register = async (address: string, displayName: string) => {
      const session = await registerVerified(app, email, { displayName, email: address });
      const me = await call(app, "GET", "/v1/auth/session", undefined, session);
      return { session, id: me.json<Json>().account.user.id as string };
    };
    ({ session: cookie, id: userId } = await register("ana@exemplo.com", "Ana Souza"));
    ({ session: otherCookie, id: otherId } = await register("bia@exemplo.com", "Bia Lima"));
    const org = await call(app, "POST", "/v1/organizations", { name: "Escritório Ana" }, cookie);
    orgId = org.json<Json>().organization.id;
    await database.db
      .insert(platformStaff)
      .values({ userId, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("testa na hora, ativa só para quem conectou e nunca devolve a chave", async () => {
    respond = () => json({ data: [] });
    const connected = await call(
      app,
      "POST",
      hub("/connections/clicksign"),
      { credentials: { token: "chave-super-secreta-1234" } },
      cookie,
    );
    expect(connected.statusCode, connected.body).toBe(200);
    expect(connected.json()).toMatchObject({
      ok: true,
      connection: { status: "active", accountLabel: "Chave final 1234" },
    });
    expect(connected.body).not.toContain("super-secreta");
    expect(JSON.stringify(await database.db.select().from(hubConnections))).not.toContain(
      "super-secreta",
    );
    const catalog = await call(app, "GET", hub("/connectors"), undefined, cookie);
    const clicksign = catalog.json<{ items: Json[] }>().items.find((i) => i.key === "clicksign")!;
    expect(clicksign.status).toBe("structured");
    expect(clicksign.operations.every((operation: Json) => operation.available)).toBe(true);

    const run = await call(
      app,
      "POST",
      hub("/connectors/clicksign/operations/listar_envelopes/execute"),
      { params: {} },
      cookie,
    );
    expect(run.statusCode, run.body).toBe(200);
    // Outra organização continua sem acesso.
    const second = await call(app, "POST", "/v1/organizations", { name: "Outro" }, otherCookie);
    const denied = await call(
      app,
      "POST",
      `/v1/organizations/${second.json<Json>().organization.id}/integration-hub/connectors/clicksign/operations/listar_envelopes/execute`,
      { params: {} },
      otherCookie,
    );
    expect(denied.statusCode).toBe(503);
    expect(denied.body).toContain("Minhas conexões");
  });

  it("acesso recusado explica o motivo, não ativa e derruba uma conexão que parou", async () => {
    respond = () => json({}, 401);
    const refused = await call(
      app,
      "POST",
      hub("/connections/zapsign"),
      { credentials: { token: "errada-errada" } },
      cookie,
    );
    expect(refused.json()).toMatchObject({ ok: false, connection: { status: "failed" } });
    expect(refused.json<Json>().message).toContain("401");
    await call(
      app,
      "POST",
      hub("/connectors/clicksign/operations/listar_envelopes/execute"),
      { params: {} },
      cookie,
    );
    const list = await call(app, "GET", hub("/connections"), undefined, cookie);
    expect(
      list.json<{ connections: Json[] }>().connections.map((i) => [i.connectorKey, i.status]),
    ).toEqual([
      ["clicksign", "failed"],
      ["zapsign", "failed"],
    ]);
    respond = () => json({ data: [] });
    const again = await call(app, "POST", hub("/connections/clicksign/test"), {}, cookie);
    expect(again.json()).toMatchObject({ ok: true });
  });

  it("prova na hora todos os serviços que usam chave própria", async () => {
    respond = () => json({ data: { documents: { data: [] } }, documents: [], envelopes: [] });
    const services: Record<string, Record<string, string>> = {
      escavador: { token: "chave-escavador" },
      d4sign: { token: "chave-d4sign", crypt_key: "cript" },
      autentique: { token: "chave-autentique" },
      pdfco: { token: "chave-pdfco" },
    };
    for (const [key, credentials] of Object.entries(services)) {
      sent = [];
      const res = await call(app, "POST", hub(`/connections/${key}`), { credentials }, cookie);
      expect(res.json(), `${key} ${res.body}`).toMatchObject({ ok: true });
      expect(sent, key).toHaveLength(1);
      await call(app, "DELETE", hub(`/connectors/${key}/credentials`), undefined, cookie);
    }
  });

  it("conecta EUIPO, USPTO, SEFAZ, e-CAC e eSocial; as demais são assistidas", async () => {
    const connect = async (key: string, credentials: Json, extra: Json = {}) => {
      sent = [];
      const res = await call(
        app,
        "POST",
        hub(`/connections/${key}`),
        { credentials, ...extra },
        cookie,
      );
      return res.json<Json>();
    };
    respond = (request) =>
      request.url.includes("accessToken")
        ? json({ access_token: "tk" })
        : json({ trademarks: [], count: 0 });
    expect(await connect("euipo", { client_id: "app-1", client_secret: "s" })).toMatchObject({
      ok: true,
    });
    expect(sent[1]!.headers).toMatchObject({
      authorization: "Bearer tk",
      "x-ibm-client-id": "app-1",
    });
    expect(new URL(sent[1]!.url).searchParams.get("query")).toBe(
      'wordMarkSpecification.verbalElement=="OATLY"',
    );
    expect(await connect("uspto", { token: "chave-uspto" })).toMatchObject({ ok: true });
    expect(sent[0]!.headers["x-api-key"]).toBe("chave-uspto");

    const pfxBase64 = makeTestCertificate("ICP-Brasil", new Date("2040-01-01"));
    const saved = await call(
      app,
      "POST",
      hub("/certificates"),
      { pfxBase64, password: "senha", consent: true },
      cookie,
    );
    const certificateId = saved.json<Json>().certificate.id;
    const nfe = (cStat: string, inner = ""): HubHttpResponse => ({
      status: 200,
      headers: {},
      body: `<soap:Envelope xmlns:soap="x"><soap:Body><r><retDistDFeInt><cStat>${cStat}</cStat><xMotivo>motivo ${cStat}</xMotivo><ultNSU>7</ultNSU><maxNSU>9</maxNSU>${inner}</retDistDFeInt></r></soap:Body></soap:Envelope>`,
    });
    const sefaz = { cnpj: "11222333000181", uf: "25" };
    respond = () => nfe("656");
    expect(await connect("sefaz_estaduais", sefaz, { certificateId })).toMatchObject({
      ok: false,
      message: "motivo 656",
    });
    respond = () => nfe("137");
    expect(await connect("sefaz_estaduais", sefaz, { certificateId })).toMatchObject({ ok: true });
    expect(sent[0]!.clientCertificate?.passphrase).toBe("senha");
    expect(String(sent[0]!.body)).toContain("<CNPJ>11222333000181</CNPJ>");
    const zipped = gzipSync('<?xml version="1.0"?><resNFe><xNome>Fornecedor X</xNome></resNFe>');
    respond = () =>
      nfe("138", `<lote><docZip NSU="8">${zipped.toString("base64")}</docZip></lote>`);
    const notes = await call(
      app,
      "POST",
      hub("/connectors/sefaz_estaduais/operations/listar_notas/execute"),
      { params: { ultimo_nsu: "7" } },
      cookie,
    );
    expect(notes.json<Json>().output, notes.body).toMatchObject({ maior_nsu: "9" });
    expect(notes.body).toContain("Fornecedor X");

    respond = () => json({ access_token: "a", jwt_token: "j" });
    const ecac = { client_id: "k", client_secret: "s", cnpj_contratante: "11222333000181" };
    expect(await connect("ecac", ecac, { certificateId })).toMatchObject({
      ok: true,
      message: "Login confirmado. Conexão ativa.",
    });
    expect(sent.map((item) => item.url)).toEqual([
      "https://autenticacao.sapi.serpro.gov.br/authenticate",
    ]);

    respond = () => ({
      status: 200,
      headers: {},
      body: `<s:Envelope xmlns:s="x"><s:Body><r><eSocial><retornoConsultaIdentificadoresEvts><status><cdResposta>201</cdResposta><descResposta>Consulta realizada com sucesso.</descResposta></status><retornoIdentificadoresEvts><qtdeTotEvtsConsulta>1</qtdeTotEvtsConsulta></retornoIdentificadoresEvts></retornoConsultaIdentificadoresEvts></eSocial></r></s:Body></s:Envelope>`,
    });
    expect(await connect("esocial", { cnpj_raiz: "11222333" }, { certificateId })).toMatchObject({
      ok: true,
    });
    const signed = String(sent[0]!.body);
    expect(signed).toContain("<nrInsc>11222333</nrInsc>");
    expect(signed).toMatch(/<X509Certificate>[A-Za-z0-9+/=]+<\/X509Certificate>.*<\/eSocial>/);
    expect(sent[0]!.headers.soapaction).toContain("ConsultarIdentificadoresEventosTabela");

    const catalog = await call(app, "GET", hub("/connectors"), undefined, cookie);
    const items = catalog.json<{ items: Json[] }>().items;
    for (const key of ["bry", "serasa_experian", "spc_brasil", "autoridades_certificadoras"]) {
      const item = items.find((entry) => entry.key === key)!;
      expect(item, key).toMatchObject({ selfService: false, connectionStatus: null });
      expect(item.limitations, key).toMatch(/^Uso assistido/);
    }
    await call(app, "DELETE", hub(`/certificates/${certificateId}`), undefined, cookie);
    for (const key of ["euipo", "uspto", "sefaz_estaduais", "ecac", "esocial"]) {
      await call(app, "DELETE", hub(`/connectors/${key}/credentials`), undefined, cookie);
    }
  });

  it("restringe por pessoa", async () => {
    const stranger = await call(
      app,
      "PUT",
      hub("/connections/clicksign/access"),
      { allowedUserIds: [otherId] },
      cookie,
    );
    expect(stranger.statusCode).toBe(400);
    await database.db.update(hubConnections).set({ allowedUserIds: [otherId] });
    const blocked = await call(
      app,
      "POST",
      hub("/connectors/clicksign/operations/listar_envelopes/execute"),
      { params: {}, skipCache: true },
      cookie,
    );
    expect(blocked.statusCode).toBe(403);
    const opened = await call(
      app,
      "PUT",
      hub("/connections/clicksign/access"),
      { allowedUserIds: null },
      cookie,
    );
    expect(opened.statusCode, opened.body).toBe(200);
  });

  it("guarda o certificado cifrado, usa no tribunal e avisa antes de vencer", async () => {
    const soon = new Date(Date.now() + 20 * 86_400_000);
    const pfxBase64 = makeTestCertificate("ICP-Brasil", soon);
    const noConsent = await call(
      app,
      "POST",
      hub("/certificates"),
      { pfxBase64, password: "senha", consent: false },
      cookie,
    );
    expect(noConsent.statusCode).toBe(400);
    const saved = await call(
      app,
      "POST",
      hub("/certificates"),
      { pfxBase64, password: "senha", consent: true },
      cookie,
    );
    expect(saved.statusCode, saved.body).toBe(201);
    const { certificate } = saved.json<Json>();
    const [row] = await database.db.select().from(hubCertificates);
    expect(JSON.stringify(row)).not.toContain(pfxBase64.slice(0, 60));

    // Tribunal do diretório: conecta sem esperar o Admin, com um processo real como prova.
    const missing = await call(
      app,
      "POST",
      hub("/connections/tjpb-pje-1g"),
      { credentials: { login: "52998224725", senha: "s" } },
      cookie,
    );
    expect(missing.statusCode).toBe(400);
    respond = () => soap(false, "Usuário ou senha inválidos");
    const body = {
      credentials: { login: "52998224725", senha: "s" },
      certificateId: certificate.id,
      processNumber: PROCESS,
    };
    const wrong = await call(app, "POST", hub("/connections/tjpb-pje-1g"), body, cookie);
    expect(wrong.json()).toMatchObject({ ok: false, message: "Usuário ou senha inválidos" });
    respond = () => soap(true, "ok");
    sent = [];
    const court = await call(app, "POST", hub("/connections/tjpb-pje-1g"), body, cookie);
    expect(court.json(), court.body).toMatchObject({
      ok: true,
      connection: { usesCertificate: true, accountLabel: "***.982.247-**" },
    });
    expect(sent[0]!.clientCertificate?.passphrase).toBe("senha");
    expect(sent).toHaveLength(1);

    expect(await notifyExpiringCertificates(database.db)).toBe(1);
    expect(await notifyExpiringCertificates(database.db)).toBe(0);
    const [notice] = await database.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, "integration.certificate_expiring"));
    expect(notice).toMatchObject({ userId });
    const removed = await call(
      app,
      "DELETE",
      hub(`/certificates/${certificate.id}`),
      undefined,
      cookie,
    );
    expect(removed.statusCode, removed.body).toBe(200);
  });

  it("login autorizado: exige o aplicativo do VerasJuris, valida o retorno e renova a chave", async () => {
    const modeOf = async (key: string) => {
      const catalog = await call(app, "GET", hub("/connectors"), undefined, cookie);
      return catalog.json<{ items: Json[] }>().items.find((i) => i.key === key)!.fallbackMode;
    };
    // Sem cadastro ou chave, há sempre um caminho que funciona; com cadastro, ele sai de cena.
    expect(await modeOf("ceis")).toBe("lookup");
    expect(await modeOf("onedrive")).toBe("assisted");
    const early = await call(app, "POST", hub("/connections/onedrive/oauth"), {}, cookie);
    expect(early.statusCode).toBe(503);
    const saved = await call(
      app,
      "PUT",
      root("/connectors/onedrive/oauth-app"),
      { clientId: "app-id-1", clientSecret: "app-secret-1" },
      cookie,
    );
    expect(saved.json()).toEqual({
      ready: true,
      redirectUri: "https://www.exemplo.com/app/conexoes/autorizado",
    });
    expect(await modeOf("onedrive")).toBeNull();
    const start = await call(app, "POST", hub("/connections/onedrive/oauth"), {}, cookie);
    const url = new URL(start.json<Json>().url);
    expect(url.origin).toBe("https://login.microsoftonline.com");
    expect(start.body).not.toContain("app-secret-1");
    const state = url.searchParams.get("state")!;
    const complete = (value: string, session: string) =>
      call(
        app,
        "POST",
        "/v1/integration-hub/oauth/complete",
        { state: value, code: "codigo" },
        session,
      );
    expect((await complete(`${state}0`, cookie)).statusCode).toBe(400);
    expect((await complete(state, otherCookie)).statusCode).toBe(403);
    let refresh = 0;
    respond = (request) => {
      if (!request.url.includes("/token")) return json({ value: [] });
      refresh += 1;
      return json({ access_token: "acesso", refresh_token: `renovado-${refresh}` });
    };
    sent = [];
    const done = await complete(state, cookie);
    expect(done.json(), done.body).toMatchObject({ ok: true, connection: { status: "active" } });
    expect(sent[0]!.body).toContain("code_verifier=");
    const run = () =>
      call(
        app,
        "POST",
        hub("/connectors/onedrive/operations/buscar_arquivos/execute"),
        { params: { termo: "contrato" } },
        cookie,
      );
    expect((await run()).statusCode).toBe(200);
    sent = [];
    await run();
    // A Microsoft troca a chave de renovação: a seguinte usa sempre a última.
    expect(sent[0]!.body).toContain(`refresh_token=renovado-${refresh - 1}`);
  });
});
