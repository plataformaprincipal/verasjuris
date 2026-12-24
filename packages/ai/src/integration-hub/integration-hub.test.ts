import {
  INTEGRATION_CATEGORIES,
  type IntegrationAuthConfig,
  type IntegrationOperation,
} from "@verasjuris/types";
import { XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import { interpretHubResponse } from "./engine.js";
import {
  assertSafeHubUrl,
  buildHubRequest,
  COURT_PRESETS,
  courtConnector,
  executeHubCall,
  HubTransportError,
  INTEGRATION_CATALOG,
  INTEGRATION_SAMPLES,
  processImportedDocument,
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

  const wellFormed = (xml: string) => expect(XMLValidator.validate(xml)).toBe(true);
  const files = {
    peticao_mime: "application/pdf",
    anexos: [
      { base64: "QUJD", mime: "application/pdf", name: "rg & cpf.pdf" },
      { base64: "REVG", mime: "application/pdf", name: "{{cred.senha}}.pdf" },
    ],
  };

  it("monta a petição intercorrente escapando XML, com todos os anexos", () => {
    const base = call("pje", "peticionar", { ...PETITION, tipo_anexo: "3", anexos: files.anexos });
    const body = String(buildHubRequest({ ...base, params: { ...base.params, ...files } }).body);
    wellFormed(body);
    expect(body).toContain("<tip:senhaManifestante>s&amp;nha&lt;1&gt;</tip:senhaManifestante>");
    expect(body).toContain('descricao="Petição &quot;simples&quot;"');
    expect(body).toContain('descricao="rg &amp; cpf.pdf"');
    // Conteúdo do usuário nunca é tratado como modelo.
    expect(body).toContain('descricao="{{cred.senha}}.pdf"');
    expect(body.match(/<tip:documento /g)).toHaveLength(3);
    expect(body).toMatch(/<tip:dataEnvio>\d{14}<\/tip:dataEnvio>/);
  });

  it("monta a petição inicial com partes, assuntos e valor", () => {
    const { numero: _numero, ...petition } = PETITION;
    const person = {
      sexo: "F",
      tipoPessoa: "fisica",
      nascimento: "19900131",
      documento: "52998224725",
    };
    const base = call("pje", "peticao_inicial", {
      ...petition,
      classe: "7",
      assunto: "10433",
      outros_assuntos: [{ codigo: "10439" }],
      localidade: "2001",
      valor_causa: "1500.00",
      justica_gratuita: "true",
      autores: [{ ...person, nome: "Ana <Souza>", cep: "58013420", logradouro: "Av. D. Pedro II" }],
      reus: [{ nome: "Empresa & Cia", sexo: "D", tipoPessoa: "juridica", documento: "" }],
      advogado_nome: "Dra. Lia",
      advogado_oab: "PB12345",
    });
    const body = String(
      buildHubRequest({ ...base, params: { ...base.params, peticao_mime: "application/pdf" } })
        .body,
    );
    wellFormed(body);
    expect(body).not.toContain("{{");
    expect(body).not.toContain("numeroProcesso>");
    expect(body).toContain('nome="Ana &lt;Souza&gt;"');
    expect(body).toContain('dataNascimento="19900131"');
    expect(body).toContain('assistenciaJudiciaria="true"');
    expect(body.match(/<int:assunto /g)).toHaveLength(2);
    expect(body.match(/<int:advogado /g)).toHaveLength(1);
    expect(body.match(/<int:endereco /g)).toHaveLength(1);
    expect(body).not.toContain("competencia=");
  });

  it("envia arquivo em multipart e em binário", () => {
    const upload = call("autentique", "criar_documento", {
      titulo: "Contrato",
      documento: Buffer.from("%PDF-1").toString("base64"),
      signatario_email: "a@b.com",
    });
    const params = {
      ...upload.params,
      documento_mime: "application/pdf",
      documento_name: 'c"1.pdf',
    };
    const request = buildHubRequest({ ...upload, params });
    const text = String(request.body);
    const boundary = /boundary=(.+)$/.exec(request.headers["content-type"]!)![1]!;
    expect(text.split(`--${boundary}`)).toHaveLength(5);
    expect(text).toContain('filename="c_1.pdf"');
    expect(text).toContain("%PDF-1");
    expect(text).toContain('"file":null');

    const drive = call("onedrive", "salvar_arquivo", {
      nome: "Minha petição.pdf",
      documento: "JVBE",
    });
    const raw = buildHubRequest(drive);
    expect(raw.url).toContain("/root:/Minha%20peti%C3%A7%C3%A3o.pdf:/content");
    expect(raw.body).toEqual(Buffer.from("JVBE", "base64"));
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

  it("autentica no Serpro com Basic, certificado e jwt_token", async () => {
    const seen: HubHttpRequest[] = [];
    const base = call("ecac", "consultar", {
      contribuinte: "00000000000191",
      sistema: "SITFIS",
      servico: "X",
    });
    await executeHubCall(
      {
        ...base,
        credentials: {
          client_id: "k",
          client_secret: "s",
          cnpj_contratante: "11222333000181",
          pfx_base64: "AAAA",
          pfx_password: "p",
        },
      },
      async (request) => {
        seen.push(request);
        return {
          status: 200,
          headers: {},
          body: '{"access_token":"t","jwt_token":"j","expires_in":9}',
        };
      },
    );
    expect(seen[0]!.headers.authorization).toBe(`Basic ${Buffer.from("k:s").toString("base64")}`);
    expect(seen[0]!.headers["Role-Type"]).toBe("TERCEIROS");
    expect(String(seen[0]!.body)).not.toContain("client_secret");
    expect(seen.every((r) => r.clientCertificate?.passphrase === "p")).toBe(true);
    expect(seen[1]!.headers.jwt_token).toBe("j");
    expect(JSON.parse(String(seen[1]!.body)).contribuinte).toEqual({
      numero: "00000000000191",
      tipo: 2,
    });
  });
});

describe("amostras de homologação", () => {
  it("são válidas e cobrem toda API pública com operação", () => {
    for (const [key, samples] of Object.entries(INTEGRATION_SAMPLES)) {
      for (const sample of samples) {
        const definition = op(key, sample.operation);
        expect(definition.mutating, key).toBe(false);
        expect(() => validateHubParams(definition, sample.params), key).not.toThrow();
      }
    }
    const open = INTEGRATION_CATALOG.filter(
      (item) => item.accessMode === "public_api" && item.operations.length > 0,
    );
    for (const item of open) expect(INTEGRATION_SAMPLES[item.key], item.key).toBeDefined();
  });
});

describe("fontes públicas corrigidas", () => {
  const build = (key: string, params: Record<string, string>) => {
    const connector = INTEGRATION_CATALOG.find((item) => item.key === key)!;
    return {
      operation: connector.operations[0]!,
      request: buildHubRequest({
        baseUrl: connector.baseUrl!,
        auth: connector.auth,
        operation: connector.operations[0]!,
        params,
        credentials: { token: "t" },
        timeoutMs: 1_000,
      }),
    };
  };

  it("EUR-Lex pede o formato que o Cellar aceita e os endereços extintos saíram", () => {
    expect(build("eur_lex", { celex: "32016R0679" }).request.headers.accept).toBe(
      "application/sparql-results+json",
    );
    const urls = INTEGRATION_CATALOG.map((item) => item.baseUrl).join();
    expect(urls).not.toContain("dados.mj.gov.br");
    expect(urls).not.toContain("queridodiario.ok.org.br");
  });

  it("diz a causa: página no lugar dos dados, acesso recusado e endereço extinto", async () => {
    const { operation } = build("eur_lex", { celex: "32016R0679" });
    const answer = (status: number, body: string) =>
      interpretHubResponse(operation, { status, headers: {}, body });
    expect(answer(200, "<!DOCTYPE html><html></html>").errorCode).toBe("HTML_PAGE");
    expect(answer(403, "").message).toContain("HTTP 403");
    const source = INTEGRATION_CATALOG.find((item) => item.key === "eur_lex")!;
    const outcome = await executeHubCall(
      {
        baseUrl: source.baseUrl!,
        auth: source.auth,
        operation,
        params: { celex: "32016R0679" },
        credentials: {},
        timeoutMs: 1_000,
      },
      async () => {
        throw new HubTransportError("network", false, "ENOTFOUND");
      },
    );
    // Leitura pública repete em 5xx; com credencial, não: pode ser consulta paga.
    const count = async (auth: typeof source.auth) => {
      let calls = 0;
      const result = await executeHubCall(
        {
          baseUrl: source.baseUrl!,
          auth,
          operation,
          params: { celex: "32016R0679" },
          credentials: { token: "t" },
          timeoutMs: 1_000,
        },
        async () => {
          calls += 1;
          return { status: calls < 3 ? 503 : 200, headers: {}, body: "{}" };
        },
      );
      return [calls, result.status];
    };
    expect(await count(source.auth)).toEqual([3, "succeeded"]);
    expect(
      await count({ type: "static", fields: [], headers: { "x-key": "{{cred.token}}" } }),
    ).toEqual([1, "failed"]);
    expect(outcome.message).toContain("não existe mais");
  });
});

describe("importação de documentos", () => {
  const read = (text: string, connectorKey: string) =>
    processImportedDocument({ data: Buffer.from(text), mimeType: "text/plain", connectorKey });

  it("reconhece o CNIS, valida números e lê vínculos", async () => {
    const result = await read(
      [
        "INSS - CNIS - Cadastro Nacional de Informações Sociais",
        "NIT: 123.45678.90-0 CPF: 529.982.247-25 Nome: ANA SOUZA",
        "Vínculo Tipo Filiado Competência Remuneração",
        "1 11.222.333/0001-81 EMPRESA MODELO LTDA 01/02/2010 31/12/2015",
        "2 11.111.111/1111-11 OUTRA EMPRESA 05/01/2016",
        "Emitido em 20/12/2026 R$ 1.234,56 CPF 111.111.111-11",
      ].join("\n"),
      "cnis",
    );
    expect(result).toMatchObject({
      status: "processed",
      kind: { key: "cnis", confidence: "high" },
      matchesSource: true,
    });
    expect(result.fields).toMatchObject({
      cpfs: ["52998224725"],
      cnpjs: ["11222333000181"],
      amountsCents: [123456],
      issuedAt: "2026-12-20",
    });
    expect(result.employment).toEqual([
      {
        employer: "EMPRESA MODELO LTDA",
        cnpj: "11222333000181",
        start: "2010-02-01",
        end: "2015-12-31",
        affiliation: null,
        earnings: [],
      },
      {
        employer: "OUTRA EMPRESA",
        cnpj: null,
        start: "2016-01-05",
        end: null,
        affiliation: null,
        earnings: [],
      },
    ]);
    expect(result.warnings.join()).toContain("dígito verificador");
  });

  it("lê competências do vínculo e do contribuinte individual", async () => {
    const { employment } = await read(
      [
        "CNIS - Cadastro Nacional de Informações Sociais NIT Vínculo",
        "1 123.45678.90-0 11.222.333/0001-81 EMPRESA MODELO LTDA Empregado 01/02/2010 31/12/2015",
        "Competência Remuneração Indicadores",
        "02/2010 1.234,56 03/2010 1.300,00 PREM-EXT",
        "2 123.45678.90-0 RECOLHIMENTO Contribuinte Individual 01/01/2016",
        "Competência Data Pgto. Contribuição Salário Contribuição",
        "01/2016 15/02/2016 176,00 880,00",
      ].join("\n"),
      "cnis",
    );
    expect(employment).toMatchObject([
      {
        employer: "EMPRESA MODELO LTDA",
        affiliation: "Empregado",
        earnings: [
          { competence: "2010-02", remunerationCents: 123_456 },
          { competence: "2010-03", remunerationCents: 130_000 },
        ],
      },
      {
        employer: "RECOLHIMENTO",
        affiliation: "Contribuinte Individual",
        earnings: [{ competence: "2016-01", contributionCents: 17_600, remunerationCents: 88_000 }],
      },
    ]);
  });

  it("avisa quando o arquivo não é do sistema escolhido ou não tem texto", async () => {
    const other = await read("Contrato social. Junta Comercial. NIRE 123. Capital social.", "cnis");
    expect(other.matchesSource).toBe(false);
    const image = await processImportedDocument({
      data: Buffer.from([0x89, 0x50]),
      mimeType: "image/png",
      connectorKey: "cnis",
    });
    expect(image.status).not.toBe("processed");
    expect(image.fields.cpfs).toEqual([]);
  });

  it("diretório de tribunais: endereços seguros, eproc com serviço e senha diária", () => {
    expect(new Set(COURT_PRESETS.map((court) => court.key)).size).toBe(COURT_PRESETS.length);
    const request = (key: string) => {
      const court = COURT_PRESETS.find((item) => item.key === key)!;
      return buildHubRequest({
        baseUrl: court.baseUrl,
        auth: { type: "none", fields: [] },
        operation: courtConnector(court).operations[0]!,
        params: { numero: "08000012220268150001" },
        credentials: { login: "u", senha: "codigo" },
        timeoutMs: 1_000,
      });
    };
    expect(request("tjmrs-eproc-1g").url).toBe(
      "https://eproc1g.tjmrs.jus.br/eproc/ws/controlador_ws.php?srv=intercomunicacao2.2",
    );
    const projudi = String(request("tjpr-projudi-1g").body);
    expect(projudi).toMatch(/senhaConsultante>[0-9a-f]{32}</);
    expect(projudi).not.toContain("codigo");
    expect(String(request("tjpb-pje-1g").body)).toContain("senhaConsultante>codigo<");
    for (const court of COURT_PRESETS) {
      const mutating = courtConnector(court).operations.some((item) => item.mutating);
      expect(mutating, court.key).toBe(!court.queryOnly);
    }
  });
});
