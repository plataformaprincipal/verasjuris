import {
  INTEGRATION_CATEGORIES,
  type IntegrationAuthConfig,
  type IntegrationOperation,
} from "@verasjuris/types";
import { describe, expect, it } from "vitest";
import {
  assertSafeHubUrl,
  buildHubRequest,
  executeHubCall,
  HubTransportError,
  INTEGRATION_CATALOG,
  isPublicAddress,
  validateHubParams,
  type HubCall,
  type HubHttpRequest,
  type HubTransport,
} from "./index.js";

const connector = (key: string) => {
  const found = INTEGRATION_CATALOG.find((item) => item.key === key);
  if (!found) throw new Error(`sem ${key}`);
  return found;
};
const op = (key: string, operation: string) => {
  const found = connector(key).operations.find((item) => item.key === operation);
  if (!found) throw new Error(`sem ${key}.${operation}`);
  return found;
};
const reply =
  (body: string, status = 200): HubTransport =>
  async () => ({ status, headers: {}, body });

function call(key: string, operation: string, params: Record<string, unknown>): HubCall {
  const item = connector(key);
  const definition = op(key, operation);
  return {
    baseUrl: item.baseUrl ?? "https://pje.tribunal.jus.br/pje/intercomunicacao",
    auth: item.auth,
    operation: definition,
    params: validateHubParams(definition, params),
    credentials: { token: "segredo-token", login: "12345678900", senha: "s&nha<1>" },
    timeoutMs: 1_000,
  };
}

const PETITION = {
  numero: "08000000020268150001",
  tipo_peticao: "57",
  descricao: 'Petição "simples"',
  peticao: "JVBERi0=",
};

describe("catálogo de integrações", () => {
  it("tem chaves únicas, categorias válidas e operações coerentes", () => {
    const keys = INTEGRATION_CATALOG.map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBeGreaterThan(110);
    for (const item of INTEGRATION_CATALOG) {
      expect(INTEGRATION_CATEGORIES).toContain(item.category);
      for (const url of [item.officialUrl, item.docsUrl, item.baseUrl]) {
        if (url) expect(() => assertSafeHubUrl(url), item.key).not.toThrow();
      }
      const params = (operation: IntegrationOperation) =>
        new Set([
          "sys_timestamp",
          ...operation.params.flatMap((p) => [p.key, `${p.key}_mime`, `${p.key}_name`]),
        ]);
      const creds = new Set([...item.auth.fields.map((f) => f.key), "access_token"]);
      for (const operation of item.operations) {
        const template = JSON.stringify([operation.path, operation.query, operation.body]);
        for (const [, name] of template.matchAll(/\{\{[#/]?param\.(\w+)\}\}/g)) {
          expect(params(operation), `${item.key}.${operation.key}`).toContain(name);
        }
        for (const [, name] of template.matchAll(/\{\{cred\.(\w+)\}\}/g)) {
          expect(creds, `${item.key}.${operation.key}`).toContain(name);
        }
      }
      if (["document_import", "external_redirect"].includes(item.accessMode)) {
        expect(item.operations, item.key).toHaveLength(0);
      }
    }
  });
});

describe("proteção de rede", () => {
  it("bloqueia endereços internos, http e credenciais na URL", () => {
    for (const url of [
      "http://api.exemplo.com",
      "https://127.0.0.1/x",
      "https://10.1.2.3",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/",
      "https://[::ffff:10.0.0.1]/",
      "https://2130706433/",
      "https://localhost",
      "https://servidor.internal",
      "https://user:pass@api.exemplo.com",
    ]) {
      expect(() => assertSafeHubUrl(url), url).toThrow();
    }
    expect(() => assertSafeHubUrl("https://api.exemplo.com/v1")).not.toThrow();
  });

  it("reconhece endereços públicos e privados", () => {
    for (const ip of ["8.8.8.8", "200.160.2.3", "2804:14c::1"]) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
    for (const ip of [
      "192.168.0.1",
      "100.64.0.1",
      "fd00::1",
      "fe80::1",
      "64:ff9b::a00:1",
      "2002:a00:1::",
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });
});

describe("montagem da requisição", () => {
  it("codifica parâmetros, omite vazios e aplica a credencial", () => {
    const request = buildHubRequest(
      call("escavador", "processo", { numero: "0800000-00.2026.8.15.0001" }),
    );
    expect(request.url).toBe(
      "https://api.escavador.com/api/v2/processos/numero_cnj/0800000-00.2026.8.15.0001",
    );
    expect(request.headers.authorization).toBe("Bearer segredo-token");

    const pncp = buildHubRequest(
      call("pncp", "propostas_abertas", { data_final: "20270131", modalidade: "6" }),
    );
    expect(new URL(pncp.url).searchParams.has("uf")).toBe(false);
    expect(new URL(pncp.url).searchParams.get("pagina")).toBe("1");
  });

  it("não deixa um parâmetro sair do endereço base", () => {
    const operation: IntegrationOperation = {
      key: "x",
      name: "X",
      method: "GET",
      path: "/a/{{param.id}}",
      params: [{ key: "id", label: "ID", type: "string", required: true }],
      bodyType: "none",
      mutating: false,
      response: { format: "json" },
    };
    const auth: IntegrationAuthConfig = { type: "none", fields: [] };
    const make = (id: string) =>
      buildHubRequest({
        baseUrl: "https://api.exemplo.com/v1",
        auth,
        operation,
        params: { id },
        credentials: {},
        timeoutMs: 1_000,
      });
    expect(make("../../admin?x=1").url).toBe(
      "https://api.exemplo.com/v1/a/..%2F..%2Fadmin%3Fx%3D1",
    );
    expect(() => make("..")).toThrow();
  });

  it("valida formato e recusa campos desconhecidos", () => {
    const operation = op("escavador", "processo");
    expect(() => validateHubParams(operation, { numero: "123" })).toThrow();
    expect(() => validateHubParams(operation, {})).toThrow(/Informe/);
    expect(() =>
      validateHubParams(operation, { numero: "0800000-00.2026.8.15.0001", extra: "1" }),
    ).toThrow();
  });

  it("monta o peticionamento MNI escapando XML e só com os anexos enviados", () => {
    const base = call("pje", "peticionar", { ...PETITION, tipo_anexo: "3", anexo1: "QUJD" });
    const body = buildHubRequest({
      ...base,
      params: {
        ...base.params,
        peticao_mime: "application/pdf",
        anexo1_mime: "application/pdf",
        anexo1_name: "rg & cpf.pdf",
      },
    }).body!;
    expect(body).toContain("<tip:senhaManifestante>s&amp;nha&lt;1&gt;</tip:senhaManifestante>");
    expect(body).toContain('descricao="Petição &quot;simples&quot;"');
    expect(body).toContain('descricao="rg &amp; cpf.pdf"');
    expect(body.match(/<tip:documento /g)).toHaveLength(2);
    expect(body).toMatch(/<tip:dataEnvio>\d{14}<\/tip:dataEnvio>/);
    expect(body).not.toContain("{{");
  });
});

describe("desfecho da chamada", () => {
  const soap = (inner: string) =>
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${inner}</s:Body></s:Envelope>`;
  const filing = () => call("pje", "peticionar", PETITION);

  it("só confirma o protocolo quando o tribunal devolve o número", async () => {
    const ok = await executeHubCall(
      filing(),
      reply(
        soap(
          "<n:r xmlns:n='x'><n:sucesso>true</n:sucesso><n:protocoloRecebimento>26000123</n:protocoloRecebimento></n:r>",
        ),
      ),
    );
    expect(ok.status).toBe("succeeded");
    expect(ok.output?.protocolo).toBe("26000123");

    const semNumero = await executeHubCall(filing(), reply(soap("<r><sucesso>true</sucesso></r>")));
    expect(semNumero.status).toBe("uncertain");

    const recusado = await executeHubCall(
      filing(),
      reply(soap("<r><sucesso>false</sucesso><mensagem>Senha inválida</mensagem></r>")),
    );
    expect(recusado).toMatchObject({ status: "failed", message: "Senha inválida" });
  });

  it("lê resposta MTOM e falha SOAP", async () => {
    const mtom = `--b\r\nContent-Type: application/xop+xml\r\n\r\n${soap(
      "<r><sucesso>true</sucesso><protocoloRecebimento>9</protocoloRecebimento></r>",
    )}\r\n--b--`;
    expect((await executeHubCall(filing(), reply(mtom))).status).toBe("succeeded");
    const fault = soap("<s:Fault><faultstring>Acesso negado</faultstring></s:Fault>");
    expect(await executeHubCall(filing(), reply(fault, 500))).toMatchObject({
      status: "failed",
      message: "Acesso negado",
    });
  });

  it("queda depois do envio é incerta em ato externo e falha em consulta", async () => {
    const drop: HubTransport = async () => {
      throw new HubTransportError("timeout", true);
    };
    expect((await executeHubCall(filing(), drop)).status).toBe("uncertain");
    const consulta = call("pje", "consultar_processo", { numero: PETITION.numero });
    expect((await executeHubCall(consulta, drop)).status).toBe("failed");
    const antes: HubTransport = async () => {
      throw new HubTransportError("network", false);
    };
    expect((await executeHubCall(filing(), antes)).status).toBe("failed");
    expect((await executeHubCall(filing(), reply("erro", 502))).status).toBe("uncertain");
  });

  it("não segue redirecionamento e traduz recusa de credencial", async () => {
    const query = call("escavador", "processo", { numero: "0800000-00.2026.8.15.0001" });
    expect((await executeHubCall(query, reply("", 302))).errorCode).toBe("REDIRECT");
    expect((await executeHubCall(query, reply("{}", 401))).errorCode).toBe("AUTH_REJECTED");
  });

  it("troca o refresh token por acesso antes da chamada", async () => {
    const seen: HubHttpRequest[] = [];
    const transport: HubTransport = async (request) => {
      seen.push(request);
      return {
        status: 200,
        headers: {},
        body: request.url.includes("/token") ? '{"access_token":"abc"}' : '{"files":[]}',
      };
    };
    const base = call("google_drive", "buscar_arquivos", { termo: "contrato" });
    const outcome = await executeHubCall(
      { ...base, credentials: { client_id: "i", client_secret: "s", refresh_token: "r" } },
      transport,
    );
    expect(outcome.status).toBe("succeeded");
    expect(seen).toHaveLength(2);
    expect(seen[1]!.headers.authorization).toBe("Bearer abc");
  });
});
