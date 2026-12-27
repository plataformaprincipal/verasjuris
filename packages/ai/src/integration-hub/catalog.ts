import type {
  IntegrationAccessMode,
  IntegrationAuthConfig,
  IntegrationCategory,
  IntegrationCredentialScope,
  IntegrationModule,
  IntegrationOperation,
  IntegrationOperationParam,
  IntegrationProtocol,
} from "@verasjuris/types";
import { MNI_AUTH, MNI_OPERATIONS } from "./mni.js";

/**
 * Catálogo inicial da Central. Tudo nasce "estruturado": nenhuma entrada é
 * apresentada como funcional antes de configurar, testar e homologar no Admin.
 * Só há `operations` onde o fornecedor documenta o endpoint; as demais entradas
 * registram o modo de acesso e o site oficial.
 */
export type CatalogConnector = {
  key: string;
  name: string;
  category: IntegrationCategory;
  modules: IntegrationModule[];
  purpose: string;
  accessMode: IntegrationAccessMode;
  protocol: IntegrationProtocol;
  officialUrl: string | null;
  docsUrl: string | null;
  baseUrl: string | null;
  auth: IntegrationAuthConfig;
  credentialScope: IntegrationCredentialScope;
  operations: IntegrationOperation[];
  limitations: string | null;
  cacheTtlSeconds: number;
  timeoutMs: number;
  /** Página do VerasJuris que já atende este sistema por um módulo próprio. */
  nativePath: string | null;
};

/** Consulta de prova usada na homologação assistida das fontes públicas. */
export type CatalogSample = {
  operation: string;
  params: Record<string, string>;
  /** Caminho (JSON) ou saída (mapa) que precisa vir preenchido para valer como prova. */
  expect: string;
};

/** Conectores que reaproveitam a credencial da plataforma de outro (mesma API e mesma chave). */
export const SHARED_PLATFORM_CREDENTIAL: Readonly<Record<string, string>> = {
  ceis: "portal_transparencia",
  cnep: "portal_transparencia",
  procons: "consumidor_gov",
};

const NO_AUTH: IntegrationAuthConfig = { type: "none", fields: [] };
const HOUR = 3_600;

type Extra = Partial<Omit<CatalogConnector, "key" | "name" | "category" | "purpose">>;

function entry(
  category: IntegrationCategory,
  key: string,
  name: string,
  purpose: string,
  accessMode: IntegrationAccessMode,
  officialUrl: string | null,
  extra: Extra = {},
): CatalogConnector {
  return {
    key,
    name,
    category,
    purpose,
    accessMode,
    officialUrl,
    modules: [],
    protocol: extra.operations?.length ? "rest" : "none",
    docsUrl: null,
    baseUrl: null,
    auth: NO_AUTH,
    credentialScope: "none",
    operations: [],
    limitations: null,
    cacheTtlSeconds: 0,
    timeoutMs: 15_000,
    nativePath: null,
    ...extra,
  };
}

function token(
  header: string,
  template: string,
  label: string,
  extra: Partial<IntegrationAuthConfig> = {},
): IntegrationAuthConfig {
  return {
    type: "static",
    fields: [{ key: "token", label, secret: true, required: true }],
    headers: { [header]: template },
    ...extra,
  };
}

function oauthRefresh(tokenUrl: string, extra: Partial<IntegrationAuthConfig> = {}) {
  return {
    type: "oauth2_refresh_token",
    tokenUrl,
    fields: [
      { key: "client_id", label: "Client ID", secret: false, required: true },
      { key: "client_secret", label: "Client secret", secret: true, required: true },
      { key: "refresh_token", label: "Refresh token", secret: true, required: true },
    ],
    headers: { Authorization: "Bearer {{cred.access_token}}" },
    ...extra,
  } satisfies IntegrationAuthConfig;
}

function text(
  key: string,
  label: string,
  required = true,
  extra: Partial<IntegrationOperationParam> = {},
): IntegrationOperationParam {
  return { key, label, type: "string", required, ...extra };
}

const page = (extra: Partial<IntegrationOperationParam> = {}): IntegrationOperationParam => ({
  key: "pagina",
  label: "Página",
  type: "number",
  required: false,
  default: "1",
  ...extra,
});

function get(
  key: string,
  name: string,
  path: string,
  params: IntegrationOperationParam[],
  query: Record<string, string> = {},
  extra: Partial<IntegrationOperation> = {},
): IntegrationOperation {
  return {
    key,
    name,
    method: "GET",
    path,
    params,
    query,
    bodyType: "none",
    mutating: false,
    response: { format: "json" },
    ...extra,
  };
}

const CNJ = text("numero", "Número do processo (CNJ)", true, {
  pattern: "\\d{7}-\\d{2}\\.\\d{4}\\.\\d\\.\\d{2}\\.\\d{4}",
  help: "Use o formato 0000000-00.0000.0.00.0000.",
});

const COMPACT_DATE = { pattern: "\\d{8}", help: "Use AAAAMMDD, por exemplo 20270131." };

/** Portais CKAN de dados abertos compartilham a mesma busca. */
const ckanSearch = get(
  "buscar_conjuntos",
  "Buscar conjuntos de dados",
  "/api/3/action/package_search",
  [
    text("termo", "Termo de busca"),
    { ...page({ key: "linhas", label: "Resultados", default: "10" }) },
  ],
  { q: "{{param.termo}}", rows: "{{param.linhas}}" },
  { response: { format: "json", success: { path: "success", equals: "true" } } },
);

/** Catálogo nacional: recebeu os conjuntos do dados.mj.gov.br, portal que saiu do ar. */
const nationalOpenData: Extra = {
  docsUrl: "https://dados.gov.br/swagger-ui/index.html",
  baseUrl: "https://dados.gov.br/dados/api/publico",
  auth: token(
    "chave-api-dados-abertos",
    "{{cred.token}}",
    "Chave da API do dados.gov.br (gratuita)",
  ),
  credentialScope: "platform",
  protocol: "rest",
  cacheTtlSeconds: 24 * HOUR,
  timeoutMs: 30_000,
  operations: [
    get(
      "buscar_conjuntos",
      "Buscar conjuntos de dados",
      "/conjuntos-dados",
      [text("termo", "Termo de busca"), page()],
      {
        isPrivado: "false",
        nomeConjuntoDados: "{{param.termo}}",
        pagina: "{{param.pagina}}",
      },
    ),
    get("conjunto", "Arquivos de um conjunto", "/conjuntos-dados/{{param.id}}", [
      text("id", "Identificador do conjunto", true, { pattern: "[0-9a-fA-F-]{36}" }),
    ]),
  ],
};

const PAID_CREDENTIALS = "Exige contrato e credencial próprios no fornecedor.";
const NO_API = "Não há API pública conhecida: o acesso é pelo site oficial.";
const GOV_AGREEMENT =
  "O acesso por sistema depende de convênio ou autorização do órgão e do titular dos dados.";
const VARIES = "Cada unidade tem sistema e regras próprios. Duplique o conector para cada uma.";

const judicial: CatalogConnector[] = [
  ...(
    [
      ["pje", "PJe", "https://www.pje.jus.br"],
      ["eproc", "eproc", "https://www.cnj.jus.br/tecnologia-da-informacao-e-comunicacao/"],
      ["esaj", "e-SAJ", "https://esaj.tjsp.jus.br"],
      ["projudi", "Projudi", "https://projudi.tjpr.jus.br/projudi/"],
      ["seeu", "SEEU", "https://seeu.pje.jus.br/seeu/"],
    ] as const
  ).map(([key, name, url]) =>
    entry(
      "judicial",
      key,
      name,
      "Consulta processual e peticionamento eletrônico pelo Modelo Nacional de Interoperabilidade (MNI).",
      "accreditation",
      url,
      {
        protocol: "soap",
        docsUrl:
          "https://www.cnj.jus.br/tecnologia-da-informacao-e-comunicacao/comite-nacional-de-gestao-de-tecnologia-da-informacao-e-comunicacao-do-poder-judiciario/modelo-nacional-de-interoperabilidade/",
        auth: MNI_AUTH,
        timeoutMs: 60_000,
        credentialScope: "organization",
        operations: MNI_OPERATIONS,
        limitations:
          "Modelo: duplique para cada tribunal e informe o endereço MNI dele. Cada tribunal decide se libera o acesso, para quem e em qual versão. Códigos de classe, assunto, localidade e documento são os do tribunal.",
      },
    ),
  ),
  entry(
    "judicial",
    "djen",
    "DJEN",
    "Captura de intimações e publicações do Diário de Justiça Eletrônico Nacional.",
    "public_api",
    "https://comunica.pje.jus.br",
    { nativePath: "/app/intimacoes", limitations: "Atendido pelo módulo Intimações." },
  ),
  entry(
    "judicial",
    "datajud",
    "Datajud (CNJ)",
    "Metadados e movimentações processuais da base nacional do CNJ.",
    "public_api",
    "https://datajud-wiki.cnj.jus.br",
    {
      nativePath: "/app/casos",
      docsUrl: "https://datajud-wiki.cnj.jus.br/api-publica/acesso/",
      auth: token("Authorization", "APIKey {{cred.token}}", "Chave pública do CNJ"),
      credentialScope: "platform",
      limitations: "Atendido na página do processo judicial. Não traz partes nem documentos.",
    },
  ),
  entry(
    "judicial",
    "escavador",
    "Escavador",
    "Pesquisa de processos e movimentações em vários tribunais.",
    "contracted_api",
    "https://www.escavador.com/business/api",
    {
      docsUrl: "https://api.escavador.com/v2/docs/",
      baseUrl: "https://api.escavador.com/api",
      auth: token("Authorization", "Bearer {{cred.token}}", "Token da API"),
      credentialScope: "either",
      cacheTtlSeconds: HOUR,
      limitations:
        "Cada consulta é cobrada pelo Escavador. Defina custo e créditos antes de ativar.",
      operations: [
        get(
          "saldo",
          "Consultar saldo",
          "/v1/quantidade-creditos",
          [],
          {},
          {
            headers: { "X-Requested-With": "XMLHttpRequest" },
          },
        ),
        get(
          "processo",
          "Consultar processo",
          "/v2/processos/numero_cnj/{{param.numero}}",
          [CNJ],
          {},
          {
            headers: { "X-Requested-With": "XMLHttpRequest" },
          },
        ),
        get(
          "movimentacoes",
          "Listar movimentações",
          "/v2/processos/numero_cnj/{{param.numero}}/movimentacoes",
          [CNJ],
          {},
          { headers: { "X-Requested-With": "XMLHttpRequest" } },
        ),
        get(
          "processos_oab",
          "Processos por OAB",
          "/v2/advogado/processos",
          [
            text("oab_estado", "UF da OAB", true, {
              pattern: "[A-Z]{2}",
              help: "Use a sigla, como PB.",
            }),
            text("oab_numero", "Número da OAB", true, { pattern: "\\d{1,6}", help: "Só números." }),
          ],
          { oab_estado: "{{param.oab_estado}}", oab_numero: "{{param.oab_numero}}" },
          { headers: { "X-Requested-With": "XMLHttpRequest" } },
        ),
      ],
    },
  ),
];

const PORTAL_KEY = token("chave-api-dados", "{{cred.token}}", "Chave da API (gratuita)");
const PORTAL_URL = "https://api.portaldatransparencia.gov.br/api-de-dados";
const sanctionList = (list: "ceis" | "cnep") =>
  get(
    list,
    `Consultar ${list.toUpperCase()}`,
    `/${list}`,
    [
      text("documento", "CNPJ ou CPF", false, { pattern: "\\d{11}|\\d{14}", help: "Só números." }),
      text("nome", "Nome do sancionado", false),
      page(),
    ],
    {
      codigoSancionado: "{{param.documento}}",
      nomeSancionado: "{{param.nome}}",
      pagina: "{{param.pagina}}",
    },
  );
const sanctionConnector = (list: "ceis" | "cnep"): Extra => ({
  docsUrl: "https://api.portaldatransparencia.gov.br",
  baseUrl: PORTAL_URL,
  auth: PORTAL_KEY,
  credentialScope: "platform",
  cacheTtlSeconds: 6 * HOUR,
  protocol: "rest",
  operations: [sanctionList(list)],
  limitations: "Usa a mesma chave gratuita do conector Portal da Transparência.",
});

const government: CatalogConnector[] = [
  entry(
    "government",
    "govbr",
    "GOV.BR",
    "Acesso a serviços digitais e assinatura avançada do governo federal.",
    "external_redirect",
    "https://www.gov.br/pt-br/servicos/assinatura-eletronica",
    {
      limitations:
        "O Login Único e a API de assinatura atendem órgãos públicos. Para escritórios, o caminho é o portal.",
    },
  ),
  entry(
    "government",
    "portal_transparencia",
    "Portal da Transparência",
    "Sanções, contratos e gastos do governo federal.",
    "public_api",
    "https://portaldatransparencia.gov.br",
    {
      docsUrl: "https://api.portaldatransparencia.gov.br",
      baseUrl: "https://api.portaldatransparencia.gov.br/api-de-dados",
      auth: PORTAL_KEY,
      credentialScope: "platform",
      modules: ["licitacoes", "compliance"],
      cacheTtlSeconds: 6 * HOUR,
      operations: [sanctionList("ceis"), sanctionList("cnep")],
    },
  ),
  entry(
    "government",
    "inss",
    "INSS (Meu INSS)",
    "Requerimentos, benefícios e exigências previdenciárias.",
    "external_redirect",
    "https://meu.inss.gov.br",
    {
      modules: ["previdencia"],
      limitations: `${NO_API} Advogados usam o Meu INSS com procuração ou o convênio OAB–INSS.`,
    },
  ),
];

const DOCUMENT: IntegrationOperationParam = {
  key: "documento",
  label: "Documento (PDF)",
  type: "document",
  required: true,
};
const SIGNER_NAME = text("signatario_nome", "Nome do signatário");
const SIGNER_EMAIL = text("signatario_email", "E-mail do signatário", true, {
  pattern: "[^@\\s]+@[^@\\s]+\\.[^@\\s]+",
  help: "Informe um e-mail válido.",
});

/** Operação que cria ou altera algo no fornecedor. */
function write(
  key: string,
  name: string,
  method: "POST" | "PUT" | "PATCH",
  path: string,
  body: unknown,
  params: IntegrationOperationParam[],
  map: Record<string, string>,
  extra: Partial<IntegrationOperation> = {},
): IntegrationOperation {
  return {
    key,
    name,
    method,
    path,
    bodyType: "json",
    body,
    params,
    mutating: true,
    response: { format: "json", map, requiredOutputs: Object.keys(map).slice(0, 1) },
    ...extra,
  };
}

const CLICKSIGN = {
  headers: { Accept: "application/vnd.api+json", "Content-Type": "application/vnd.api+json" },
};
const clicksignRequirement = (key: string, name: string, attributes: Record<string, string>) =>
  write(
    key,
    name,
    "POST",
    "/envelopes/{{param.envelope_id}}/requirements",
    {
      data: {
        type: "requirements",
        attributes,
        relationships: {
          document: { data: { type: "documents", id: "{{param.documento_id}}" } },
          signer: { data: { type: "signers", id: "{{param.signatario_id}}" } },
        },
      },
    },
    [
      text("envelope_id", "ID do envelope"),
      text("documento_id", "ID do documento"),
      text("signatario_id", "ID do signatário"),
    ],
    { requisito_id: "data.id" },
    CLICKSIGN,
  );

const signature: CatalogConnector[] = [
  entry(
    "signature",
    "clicksign",
    "Clicksign",
    "Assinatura de contratos, procurações e documentos.",
    "contracted_api",
    "https://www.clicksign.com",
    {
      docsUrl: "https://developers.clicksign.com",
      baseUrl: "https://app.clicksign.com/api/v3",
      auth: token("Authorization", "{{cred.token}}", "Access token"),
      credentialScope: "either",
      limitations: "Para testar sem efeito real, troque o endereço base pelo do sandbox.",
      operations: [
        get(
          "listar_envelopes",
          "Listar envelopes",
          "/envelopes",
          [],
          {},
          {
            headers: { Accept: "application/vnd.api+json" },
          },
        ),
        {
          key: "criar_envelope",
          name: "Criar envelope em rascunho",
          method: "POST",
          path: "/envelopes",
          headers: {
            Accept: "application/vnd.api+json",
            "Content-Type": "application/vnd.api+json",
          },
          bodyType: "json",
          body: {
            data: {
              type: "envelopes",
              attributes: { name: "{{param.nome}}", locale: "pt-BR", auto_close: true },
            },
          },
          params: [text("nome", "Nome do envelope")],
          mutating: true,
          response: {
            format: "json",
            map: { envelope_id: "data.id" },
            requiredOutputs: ["envelope_id"],
          },
        },
        write(
          "incluir_documento",
          "Incluir documento no envelope",
          "POST",
          "/envelopes/{{param.envelope_id}}/documents",
          {
            data: {
              type: "documents",
              attributes: {
                filename: "{{param.documento_name}}",
                content_base64: "data:application/pdf;base64,{{param.documento}}",
              },
            },
          },
          [text("envelope_id", "ID do envelope"), DOCUMENT],
          { documento_id: "data.id" },
          CLICKSIGN,
        ),
        write(
          "incluir_signatario",
          "Incluir signatário no envelope",
          "POST",
          "/envelopes/{{param.envelope_id}}/signers",
          {
            data: {
              type: "signers",
              attributes: {
                name: "{{param.signatario_nome}}",
                email: "{{param.signatario_email}}",
              },
            },
          },
          [text("envelope_id", "ID do envelope"), SIGNER_NAME, SIGNER_EMAIL],
          { signatario_id: "data.id" },
          CLICKSIGN,
        ),
        clicksignRequirement("exigir_assinatura", "Pedir a assinatura do signatário", {
          action: "agree",
          role: "sign",
        }),
        clicksignRequirement("exigir_token_email", "Autenticar o signatário por e-mail", {
          action: "provide_evidence",
          auth: "email",
        }),
        write(
          "enviar_envelope",
          "Ativar o envelope para assinatura",
          "PATCH",
          "/envelopes/{{param.envelope_id}}",
          {
            data: {
              id: "{{param.envelope_id}}",
              type: "envelopes",
              attributes: { status: "running" },
            },
          },
          [text("envelope_id", "ID do envelope")],
          { situacao: "data.attributes.status" },
          CLICKSIGN,
        ),
      ],
    },
  ),
  entry(
    "signature",
    "zapsign",
    "ZapSign",
    "Assinatura eletrônica integrada.",
    "contracted_api",
    "https://zapsign.com.br",
    {
      docsUrl: "https://docs.zapsign.com.br",
      baseUrl: "https://api.zapsign.com.br/api/v1",
      auth: token("Authorization", "Bearer {{cred.token}}", "Token da API"),
      credentialScope: "either",
      operations: [
        {
          key: "criar_documento",
          name: "Enviar documento para assinatura",
          method: "POST",
          path: "/docs/",
          bodyType: "json",
          body: {
            name: "{{param.titulo}}",
            base64_pdf: "{{param.documento}}",
            signers: [
              {
                name: "{{param.signatario_nome}}",
                email: "{{param.signatario_email}}",
                send_automatic_email: "{{param.enviar_email}}",
              },
            ],
          },
          params: [
            text("titulo", "Título do documento"),
            { key: "documento", label: "Documento (PDF)", type: "document", required: true },
            text("signatario_nome", "Nome do signatário"),
            text("signatario_email", "E-mail do signatário", false, {
              pattern: "[^@\\s]+@[^@\\s]+\\.[^@\\s]+",
              help: "Informe um e-mail válido.",
            }),
            {
              key: "enviar_email",
              label: "Enviar o convite por e-mail",
              type: "boolean",
              required: false,
              default: "false",
            },
          ],
          mutating: true,
          response: {
            format: "json",
            map: {
              documento_token: "token",
              situacao: "status",
              link_assinatura: "signers.0.sign_url",
            },
            requiredOutputs: ["documento_token"],
          },
        },
        get("listar_documentos", "Listar documentos", "/docs/", [page()], {
          page: "{{param.pagina}}",
        }),
        get("detalhar_documento", "Consultar documento", "/docs/{{param.documento_token}}/", [
          text("documento_token", "Token do documento"),
        ]),
      ],
    },
  ),
  entry(
    "signature",
    "d4sign",
    "D4Sign",
    "Assinatura e gestão documental.",
    "contracted_api",
    "https://d4sign.com.br",
    {
      docsUrl: "https://docapi.d4sign.com.br",
      baseUrl: "https://secure.d4sign.com.br/api/v1",
      auth: {
        type: "static",
        fields: [
          { key: "token", label: "tokenAPI", secret: true, required: true },
          { key: "crypt_key", label: "cryptKey", secret: true, required: true },
        ],
        query: { tokenAPI: "{{cred.token}}", cryptKey: "{{cred.crypt_key}}" },
      },
      credentialScope: "either",
      operations: [
        get("listar_cofres", "Listar cofres", "/safes", []),
        write(
          "enviar_documento",
          "Enviar documento para um cofre",
          "POST",
          "/documents/{{param.cofre}}/uploadbinary",
          {
            base64_binary_file: "{{param.documento}}",
            mime_type: "{{param.documento_mime}}",
            name: "{{param.titulo}}",
          },
          [text("cofre", "ID do cofre"), text("titulo", "Título"), DOCUMENT],
          { documento_id: "uuid" },
        ),
        write(
          "incluir_signatario",
          "Incluir signatário",
          "POST",
          "/documents/{{param.documento_id}}/createlist",
          {
            signers: [
              {
                email: "{{param.signatario_email}}",
                act: "1",
                foreign: "0",
                certificadoicpbr: "0",
              },
            ],
          },
          [text("documento_id", "ID do documento"), SIGNER_EMAIL],
          { signatario: "message.0.key_signer" },
        ),
        write(
          "enviar_assinatura",
          "Enviar para assinatura",
          "POST",
          "/documents/{{param.documento_id}}/sendtosigner",
          { message: "{{param.mensagem}}", workflow: "0", skip_email: "0" },
          [text("documento_id", "ID do documento"), text("mensagem", "Mensagem", false)],
          { situacao: "message" },
        ),
      ],
    },
  ),
  entry(
    "signature",
    "docusign",
    "DocuSign",
    "Contratos nacionais e internacionais.",
    "contracted_api",
    "https://www.docusign.com/pt-br",
    {
      docsUrl: "https://developers.docusign.com",
      modules: ["global"],
      auth: {
        ...oauthRefresh("https://account.docusign.com/oauth/token"),
        fields: [
          ...oauthRefresh("https://account.docusign.com/oauth/token").fields,
          { key: "account_id", label: "Account ID", secret: false, required: true },
          {
            key: "servidor",
            label: "Servidor da conta",
            secret: false,
            required: true,
            help: "Ex.: na3.docusign.net. Aparece no endereço quando você entra na DocuSign.",
          },
        ],
      },
      baseUrl: "https://{{cred.servidor}}",
      credentialScope: "either",
      limitations: "O servidor muda por conta. Use o da conta contratada.",
      operations: [
        get(
          "listar_envelopes",
          "Listar envelopes",
          "/restapi/v2.1/accounts/{{cred.account_id}}/envelopes",
          [{ key: "desde", label: "Alterados desde", type: "date", required: true }],
          { from_date: "{{param.desde}}" },
        ),
        write(
          "enviar_envelope",
          "Enviar documento para assinatura",
          "POST",
          "/restapi/v2.1/accounts/{{cred.account_id}}/envelopes",
          {
            emailSubject: "{{param.assunto}}",
            status: "sent",
            documents: [
              {
                documentBase64: "{{param.documento}}",
                name: "{{param.documento_name}}",
                fileExtension: "pdf",
                documentId: "1",
              },
            ],
            recipients: {
              signers: [
                {
                  name: "{{param.signatario_nome}}",
                  email: "{{param.signatario_email}}",
                  recipientId: "1",
                  routingOrder: "1",
                },
              ],
            },
          },
          [text("assunto", "Assunto do e-mail"), DOCUMENT, SIGNER_NAME, SIGNER_EMAIL],
          { envelope_id: "envelopeId", situacao: "status" },
        ),
      ],
    },
  ),
  entry(
    "signature",
    "bry",
    "BRy",
    "Assinaturas digitais com certificado ICP-Brasil.",
    "contracted_api",
    "https://www.bry.com.br",
    {
      credentialScope: "either",
      limitations:
        "Uso assistido, no portal da BRy. A ligação automática depende de contrato com o fornecedor.",
    },
  ),
  entry(
    "signature",
    "autentique",
    "Autentique",
    "Assinatura eletrônica.",
    "contracted_api",
    "https://www.autentique.com.br",
    {
      protocol: "graphql",
      docsUrl: "https://docs.autentique.com.br/api",
      baseUrl: "https://api.autentique.com.br/v2/graphql",
      auth: token("Authorization", "Bearer {{cred.token}}", "Token da API"),
      credentialScope: "either",
      operations: [
        {
          key: "listar_documentos",
          name: "Listar documentos",
          method: "POST",
          path: "",
          bodyType: "graphql",
          body: {
            query:
              "query($limit: Int!, $page: Int!) { documents(limit: $limit, page: $page) { total data { id name created_at } } }",
            variables: { limit: 20, page: "{{param.pagina}}" },
          },
          params: [page()],
          mutating: false,
          response: { format: "json" },
        },
        write(
          "criar_documento",
          "Enviar documento para assinatura",
          "POST",
          "",
          {
            operations: {
              query:
                "mutation($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!) { createDocument(document: $document, signers: $signers, file: $file) { id name } }",
              variables: {
                document: { name: "{{param.titulo}}" },
                signers: [{ email: "{{param.signatario_email}}", action: "SIGN" }],
                file: null,
              },
            },
            map: { file: ["variables.file"] },
            file: { file: "documento" },
          },
          [text("titulo", "Título do documento"), DOCUMENT, SIGNER_EMAIL],
          { documento_id: "data.createDocument.id" },
          { bodyType: "multipart" },
        ),
      ],
    },
  ),
];

const documents: CatalogConnector[] = [
  entry(
    "documents",
    "pdfco",
    "PDF.co",
    "Processamento automatizado de PDFs.",
    "contracted_api",
    "https://pdf.co",
    {
      docsUrl: "https://docs.pdf.co",
      baseUrl: "https://api.pdf.co",
      auth: token("x-api-key", "{{cred.token}}", "API key"),
      credentialScope: "either",
      limitations: "O arquivo é lido por um endereço acessível ao PDF.co. Avalie o sigilo antes.",
      operations: [
        get("saldo", "Consultar saldo", "/v1/account/credit/balance", []),
        {
          key: "info_pdf",
          name: "Ler dados de um PDF",
          method: "POST",
          path: "/v1/pdf/info",
          bodyType: "json",
          body: { url: "{{param.url}}" },
          params: [
            text("url", "Endereço do PDF", true, { pattern: "https://.+", help: "Use https://" }),
          ],
          mutating: false,
          response: {
            format: "json",
            success: { path: "error", equals: "false", messagePath: "message" },
          },
        },
      ],
    },
  ),
  entry(
    "documents",
    "google_drive",
    "Google Drive",
    "Armazenamento documental.",
    "contracted_api",
    "https://drive.google.com",
    {
      docsUrl: "https://developers.google.com/drive/api",
      baseUrl: "https://www.googleapis.com",
      auth: oauthRefresh("https://oauth2.googleapis.com/token"),
      credentialScope: "organization",
      operations: [
        get(
          "buscar_arquivos",
          "Buscar arquivos",
          "/drive/v3/files",
          [
            text("termo", "Nome contém", true, {
              pattern: "[^'\\\\]+",
              help: "Sem aspas simples.",
            }),
          ],
          {
            q: "name contains '{{param.termo}}' and trashed = false",
            pageSize: "25",
            fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
          },
        ),
        write(
          "salvar_arquivo",
          "Salvar documento",
          "POST",
          "/upload/drive/v3/files",
          { metadata: { name: "{{param.nome}}" }, file: { file: "documento" } },
          [text("nome", "Nome do arquivo"), DOCUMENT],
          { arquivo_id: "id" },
          { bodyType: "multipart", query: { uploadType: "multipart" } },
        ),
      ],
    },
  ),
  entry(
    "documents",
    "google_calendar",
    "Google Calendário",
    "Audiências, reuniões e prazos na agenda.",
    "contracted_api",
    "https://calendar.google.com",
    {
      docsUrl: "https://developers.google.com/calendar/api",
      baseUrl: "https://www.googleapis.com/calendar/v3",
      auth: oauthRefresh("https://oauth2.googleapis.com/token"),
      credentialScope: "organization",
      operations: [
        get(
          "listar_eventos",
          "Listar eventos",
          "/calendars/primary/events",
          [{ key: "desde", label: "A partir de", type: "date", required: true }],
          {
            timeMin: "{{param.desde}}T00:00:00-03:00",
            singleEvents: "true",
            orderBy: "startTime",
            maxResults: "50",
          },
        ),
        {
          key: "criar_evento",
          name: "Criar evento",
          method: "POST",
          path: "/calendars/primary/events",
          bodyType: "json",
          body: {
            summary: "{{param.titulo}}",
            description: "{{param.descricao}}",
            start: {
              dateTime: "{{param.data}}T{{param.inicio}}:00",
              timeZone: "America/Sao_Paulo",
            },
            end: { dateTime: "{{param.data}}T{{param.fim}}:00", timeZone: "America/Sao_Paulo" },
          },
          params: [
            text("titulo", "Título"),
            text("descricao", "Descrição", false),
            { key: "data", label: "Data", type: "date", required: true },
            text("inicio", "Início", true, { pattern: "[0-2]\\d:[0-5]\\d", help: "Use HH:MM." }),
            text("fim", "Fim", true, { pattern: "[0-2]\\d:[0-5]\\d", help: "Use HH:MM." }),
          ],
          mutating: true,
          response: {
            format: "json",
            map: { evento_id: "id", link: "htmlLink" },
            requiredOutputs: ["evento_id"],
          },
        },
      ],
    },
  ),
  entry(
    "documents",
    "onedrive",
    "OneDrive",
    "Armazenamento documental.",
    "contracted_api",
    "https://onedrive.live.com",
    {
      docsUrl: "https://learn.microsoft.com/graph/onedrive-concept-overview",
      baseUrl: "https://graph.microsoft.com/v1.0",
      auth: oauthRefresh("https://login.microsoftonline.com/common/oauth2/v2.0/token"),
      credentialScope: "organization",
      operations: [
        get("buscar_arquivos", "Buscar arquivos", "/me/drive/root/search(q='{{param.termo}}')", [
          text("termo", "Nome contém", true, { pattern: "[^'\\\\]+", help: "Sem aspas simples." }),
        ]),
        write(
          "salvar_arquivo",
          "Salvar documento",
          "PUT",
          "/me/drive/root:/{{param.nome}}:/content",
          "documento",
          [
            text("nome", "Nome do arquivo", true, {
              pattern: '[^/\\\\:*?"<>|]+',
              help: "Sem barras.",
            }),
            DOCUMENT,
          ],
          { arquivo_id: "id", link: "webUrl" },
          { bodyType: "binary" },
        ),
      ],
    },
  ),
  entry(
    "documents",
    "dropbox",
    "Dropbox",
    "Armazenamento documental.",
    "contracted_api",
    "https://www.dropbox.com",
    {
      docsUrl: "https://www.dropbox.com/developers/documentation/http/documentation",
      baseUrl: "https://api.dropboxapi.com/2",
      auth: oauthRefresh("https://api.dropboxapi.com/oauth2/token"),
      credentialScope: "organization",
      operations: [
        {
          key: "buscar_arquivos",
          name: "Buscar arquivos",
          method: "POST",
          path: "/files/search_v2",
          bodyType: "json",
          body: { query: "{{param.termo}}" },
          params: [text("termo", "Nome contém")],
          mutating: false,
          response: { format: "json" },
        },
      ],
    },
  ),
];

type Row = [
  key: string,
  name: string,
  purpose: string,
  mode: IntegrationAccessMode,
  url: string | null,
  extra?: Extra,
];

const rows = (category: IntegrationCategory, module: IntegrationModule | null, list: Row[]) =>
  list.map(([key, name, purpose, mode, url, extra]) =>
    entry(category, key, name, purpose, mode, url, {
      ...(module ? { modules: [module] } : {}),
      ...(mode === "external_redirect" && !extra?.limitations ? { limitations: NO_API } : {}),
      ...(mode === "accreditation" && !extra?.limitations ? { limitations: GOV_AGREEMENT } : {}),
      ...(mode === "contracted_api" && !extra?.limitations
        ? { limitations: PAID_CREDENTIALS, credentialScope: "either" as const }
        : {}),
      ...extra,
    }),
  );

const embargoes = (
  key: string,
  name: string,
  param: IntegrationOperationParam,
  where: string,
): IntegrationOperation =>
  get(key, name, "/query", [param], {
    where,
    outFields:
      "num_tad,serie_tad,nome_embargado,municipio,uf,nome_imovel,num_auto_infracao,num_processo,des_infracao,dat_embargo,qtd_area_embargada",
    returnGeometry: "false",
    orderByFields: "dat_embargo DESC",
    resultRecordCount: "50",
    f: "json",
  });

const ESOCIAL_WSDL =
  "http://www.esocial.gov.br/servicos/empregador/consulta/identificadores-eventos/v1_0_0";
/** Consulta de recibos do eSocial (manual do desenvolvedor 1.16, item 7.7). Só leitura. */
const esocialQuery = (
  key: string,
  name: string,
  subject: "Empregador" | "Tabela" | "Trabalhador",
  fields: string,
  params: IntegrationOperationParam[],
): IntegrationOperation => ({
  key,
  name,
  method: "POST",
  path: "/WsConsultarIdentificadoresEventos.svc",
  headers: {
    SOAPAction: `"${ESOCIAL_WSDL}/ServicoConsultarIdentificadoresEventos/ConsultarIdentificadoresEventos${subject}"`,
  },
  bodyType: "xml",
  signElement: "eSocial",
  body:
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:v1="${ESOCIAL_WSDL}"><soapenv:Header/><soapenv:Body>` +
    `<v1:ConsultarIdentificadoresEventos${subject}><v1:consultaEventos${subject}>` +
    `<eSocial xmlns="http://www.esocial.gov.br/schema/consulta/identificadores-eventos/${subject.toLowerCase()}/v1_0_0">` +
    `<consultaIdentificadoresEvts><ideEmpregador><tpInsc>1</tpInsc><nrInsc>{{cred.cnpj_raiz}}</nrInsc></ideEmpregador>` +
    `<consultaEvts${subject}>${fields}</consultaEvts${subject}></consultaIdentificadoresEvts></eSocial>` +
    `</v1:consultaEventos${subject}></v1:ConsultarIdentificadoresEventos${subject}></soapenv:Body></soapenv:Envelope>`,
  params,
  mutating: false,
  response: {
    format: "xml",
    success: { path: "cdResposta", equals: "200|201|202", messagePath: "descResposta" },
    map: { situacao: "descResposta", total: "qtdeTotEvtsConsulta", ultimo: "dhUltimoEvtRetornado" },
  },
});
const esocialEvent = text("evento", "Código do evento", true, {
  pattern: "S-\\d{4}",
  help: "Ex.: S-1200 para remuneração, S-2200 para admissão.",
});

const NFE_WSDL = "http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe";
/** Distribuição nacional de NF-e (NT 2014.002). Só leitura. */
const nfeQuery = (
  key: string,
  name: string,
  group: string,
  param: IntegrationOperationParam,
  equals: string,
): IntegrationOperation => ({
  key,
  name,
  method: "POST",
  path: "/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx",
  headers: { SOAPAction: `"${NFE_WSDL}/nfeDistDFeInteresse"` },
  bodyType: "xml",
  body:
    `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>` +
    `<nfeDistDFeInteresse xmlns="${NFE_WSDL}"><nfeDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01">` +
    `<tpAmb>1</tpAmb><cUFAutor>{{cred.uf}}</cUFAutor><CNPJ>{{cred.cnpj}}</CNPJ>${group}` +
    `</distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap:Body></soap:Envelope>`,
  params: [param],
  mutating: false,
  response: {
    format: "xml",
    success: { path: "cStat", equals, messagePath: "xMotivo" },
    map: { situacao: "xMotivo", ultimo_nsu: "ultNSU", maior_nsu: "maxNSU" },
  },
});

const R = "external_redirect" as const;
const A = "accreditation" as const;
const C = "contracted_api" as const;
const P = "public_api" as const;
const D = "document_import" as const;

const registry = rows("registry", "registry", [
  [
    "onr_saec",
    "ONR / SAEC",
    "Registro eletrônico de imóveis.",
    A,
    "https://www.registrodeimoveis.org.br",
  ],
  ["censec", "CENSEC", "Escrituras, procurações e testamentos.", R, "https://censec.org.br"],
  [
    "e_notariado",
    "e-Notariado",
    "Atos notariais eletrônicos.",
    R,
    "https://www.e-notariado.org.br",
  ],
  [
    "crc_nacional",
    "CRC Nacional",
    "Certidões de nascimento, casamento e óbito.",
    R,
    "https://www.registrocivil.org.br",
  ],
  ["cenprot", "CENPROT", "Consulta de protestos.", R, "https://www.pesquisaprotesto.com.br"],
  [
    "serp",
    "SERP",
    "Sistema Eletrônico dos Registros Públicos.",
    R,
    "https://serp.registros.org.br",
  ],
  [
    "rtdpj_brasil",
    "RTDPJ Brasil",
    "Registro de títulos, documentos e pessoas jurídicas.",
    R,
    "https://www.rtdbrasil.org.br",
  ],
  [
    "cnib",
    "CNIB",
    "Consulta de indisponibilidade de bens, conforme autorização.",
    A,
    "https://www.indisponibilidade.org.br",
  ],
]);

const corporate = [
  ...rows("corporate_ip", "intellectual", [
    [
      "inpi",
      "INPI",
      "Marcas, patentes, desenhos industriais e programas de computador.",
      P,
      "https://www.gov.br/inpi/pt-br",
      {
        nativePath: "/app/inpi",
        limitations:
          "Atendido pelo módulo INPI (despachos de marca pela RPI). Depósitos seguem pelo e-INPI.",
      },
    ],
    [
      "wipo",
      "WIPO",
      "Propriedade intelectual internacional.",
      R,
      "https://www.wipo.int/portal/en/",
      { modules: ["intellectual", "global"] },
    ],
    [
      "euipo",
      "EUIPO",
      "Marcas e desenhos industriais europeus.",
      A,
      "https://www.euipo.europa.eu",
      {
        modules: ["intellectual", "global"],
        docsUrl: "https://dev.euipo.europa.eu",
        limitations:
          "Cadastre um aplicativo grátis em dev.euipo.europa.eu e peça acesso à produção. A aprovação leva até uma semana.",
        baseUrl: "https://api.euipo.europa.eu/trademark-search",
        protocol: "rest",
        credentialScope: "either",
        cacheTtlSeconds: HOUR,
        auth: {
          type: "oauth2_client_credentials",
          tokenUrl: "https://euipo.europa.eu/cas-server-webapp/oidc/accessToken",
          scope: "uid",
          fields: [
            { key: "client_id", label: "Client ID", secret: false, required: true },
            { key: "client_secret", label: "Client secret", secret: true, required: true },
          ],
          headers: {
            Authorization: "Bearer {{cred.access_token}}",
            "X-IBM-Client-Id": "{{cred.client_id}}",
          },
        },
        operations: [
          get(
            "buscar_marcas",
            "Buscar marcas da União Europeia",
            "/trademarks",
            [
              text("nome", "Nome da marca", true, {
                pattern: "[^\"'\\\\;,()<>=!]+",
                help: "Só letras, números e espaços.",
              }),
            ],
            { query: 'wordMarkSpecification.verbalElement=="{{param.nome}}"', size: "25" },
          ),
        ],
      },
    ],
    [
      "uspto",
      "USPTO",
      "Marcas e patentes nos Estados Unidos.",
      A,
      "https://www.uspto.gov",
      {
        modules: ["intellectual", "global"],
        docsUrl: "https://data.uspto.gov",
        limitations:
          "Crie a chave grátis em data.uspto.gov. A busca cobre patentes; marcas continuam no site do USPTO.",
        baseUrl: "https://api.uspto.gov/api/v1",
        protocol: "rest",
        credentialScope: "either",
        cacheTtlSeconds: HOUR,
        auth: token("X-API-KEY", "{{cred.token}}", "Chave do Open Data Portal"),
        operations: [
          get(
            "buscar_patentes",
            "Buscar patentes",
            "/patent/applications/search",
            [text("termo", "Assunto, titular ou inventor")],
            { q: "{{param.termo}}", limit: "10" },
          ),
          get(
            "consultar_pedido",
            "Consultar pedido de patente",
            "/patent/applications/{{param.numero}}/meta-data",
            [
              text("numero", "Número do pedido", true, {
                pattern: "\\d{8}",
                help: "Oito dígitos, sem barra ou vírgula.",
              }),
            ],
          ),
        ],
      },
    ],
    [
      "registro_br",
      "Registro.br",
      "Consultas de domínios nacionais.",
      P,
      "https://registro.br",
      {
        docsUrl: "https://registro.br/rdap/",
        baseUrl: "https://rdap.registro.br",
        protocol: "rest",
        cacheTtlSeconds: HOUR,
        operations: [
          get("dominio", "Consultar domínio", "/domain/{{param.dominio}}", [
            text("dominio", "Domínio", true, {
              pattern: "[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.br",
              help: "Informe um domínio terminado em .br.",
            }),
          ]),
        ],
      },
    ],
  ]),
  ...rows("corporate_ip", "corporate", [
    [
      "redesim",
      "REDESIM",
      "Constituição e regularização empresarial.",
      R,
      "https://www.gov.br/empresas-e-negocios/pt-br/redesim",
    ],
    [
      "juntas_comerciais",
      "Juntas Comerciais",
      "Registros e alterações societárias.",
      R,
      "https://www.gov.br/empresas-e-negocios/pt-br/drei",
      { limitations: VARIES },
    ],
    [
      "cvm",
      "CVM",
      "Informações societárias e mercado de capitais.",
      P,
      "https://www.gov.br/cvm/pt-br",
      {
        baseUrl: "https://dados.cvm.gov.br",
        protocol: "rest",
        operations: [ckanSearch],
        cacheTtlSeconds: 24 * HOUR,
      },
    ],
    [
      "cade",
      "CADE",
      "Processos administrativos concorrenciais.",
      R,
      "https://www.gov.br/cade/pt-br",
    ],
  ]),
];

const tax = rows("tax_finance", "tax", [
  [
    "ecac",
    "Receita Federal – e-CAC",
    "Situação fiscal, pagamentos e procedimentos, pelo Integra Contador.",
    C,
    "https://cav.receita.fazenda.gov.br",
    {
      docsUrl: "https://apicenter.estaleiro.serpro.gov.br/documentacao/api-integra-contador/",
      baseUrl: "https://gateway.apiserpro.serpro.gov.br/integra-contador/v1",
      protocol: "rest",
      credentialScope: "either",
      auth: {
        type: "oauth2_client_credentials",
        tokenUrl: "https://autenticacao.sapi.serpro.gov.br/authenticate",
        tokenBasic: true,
        tokenHeaders: { "Role-Type": "TERCEIROS" },
        clientCertificate: true,
        fields: [
          { key: "client_id", label: "Consumer key", secret: false, required: true },
          { key: "client_secret", label: "Consumer secret", secret: true, required: true },
          { key: "cnpj_contratante", label: "CNPJ do contratante", secret: false, required: true },
          { key: "pfx_base64", label: "e-CNPJ A1 (.pfx em Base64)", secret: true, required: true },
          { key: "pfx_password", label: "Senha do certificado", secret: true, required: true },
        ],
        headers: {
          Authorization: "Bearer {{cred.access_token}}",
          jwt_token: "{{cred.jwt_token}}",
        },
      },
      limitations:
        "Serviço pago do Serpro. Exige e-CNPJ do contratante e procuração eletrônica do contribuinte.",
      operations: [
        {
          key: "consultar",
          name: "Consultar serviço do Integra Contador",
          method: "POST",
          path: "/Consultar",
          bodyType: "json",
          body: {
            contratante: { numero: "{{cred.cnpj_contratante}}", tipo: 2 },
            autorPedidoDados: { numero: "{{cred.cnpj_contratante}}", tipo: 2 },
            contribuinte: { numero: "{{param.contribuinte}}", tipo: "{{param.tipo}}" },
            pedidoDados: {
              idSistema: "{{param.sistema}}",
              idServico: "{{param.servico}}",
              versaoSistema: "{{param.versao}}",
              dados: "{{param.dados}}",
            },
          },
          params: [
            text("contribuinte", "CPF ou CNPJ do contribuinte", true, {
              pattern: "\\d{11}|\\d{14}",
              help: "Só números.",
            }),
            {
              key: "tipo",
              label: "Tipo (1 CPF, 2 CNPJ)",
              type: "number",
              required: true,
              default: "2",
            },
            text("sistema", "Sistema", true, { help: "Ex.: PGDASD, DCTFWEB, SITFIS." }),
            text("servico", "Serviço", true, {
              help: "Código do serviço na documentação do Serpro.",
            }),
            text("versao", "Versão", true, { default: "1.0" }),
            text("dados", "Dados do pedido (JSON em texto)", true, { default: "{}" }),
          ],
          mutating: false,
          response: { format: "json" },
        },
      ],
    },
  ],
  [
    "receita_cnpj",
    "Receita Federal – CNPJ",
    "Situação cadastral, sócios e atividades de empresas.",
    P,
    "https://solucoes.receita.fazenda.gov.br",
    {
      docsUrl: "https://cnpja.com/api/open",
      baseUrl: "https://api.cnpja.com/v2",
      protocol: "rest",
      cacheTtlSeconds: 24 * HOUR,
      modules: ["tax", "corporate"],
      limitations:
        "Usa a API aberta da CNPJá, empresa privada que republica dados da Receita. Não substitui o comprovante oficial. Confira os termos antes de uso em volume.",
      operations: [
        get("empresa", "Consultar CNPJ", "/establishments/{{param.cnpj}}", [
          text("cnpj", "CNPJ", true, {
            pattern: "[0-9A-Z]{12}\\d{2}",
            help: "14 caracteres, sem pontuação.",
          }),
        ]),
      ],
    },
  ],
  [
    "pgfn_regularize",
    "PGFN – REGULARIZE",
    "Dívidas, negociações e regularização.",
    R,
    "https://www.regularize.pgfn.gov.br",
  ],
  ["carf", "CARF", "Jurisprudência administrativa tributária.", R, "https://carf.fazenda.gov.br"],
  [
    "simples_nacional",
    "Simples Nacional",
    "Consultas e regularização tributária.",
    R,
    "https://www8.receita.fazenda.gov.br/simplesnacional/",
  ],
  [
    "sefaz_estaduais",
    "SEFAZ estaduais",
    "Notas fiscais emitidas contra o seu CNPJ, em todos os estados.",
    A,
    "https://www.nfe.fazenda.gov.br",
    {
      docsUrl: "https://www.nfe.fazenda.gov.br/portal/principal.aspx",
      baseUrl: "https://www1.nfe.fazenda.gov.br",
      protocol: "soap",
      credentialScope: "organization",
      limitations:
        "Usa o certificado A1 da empresa. Quando não há nota nova, espere uma hora: consultar antes bloqueia o CNPJ por uma hora. Débitos e processos continuam no site de cada SEFAZ.",
      auth: {
        type: "static",
        clientCertificate: true,
        fields: [
          {
            key: "cnpj",
            label: "CNPJ da empresa (só números)",
            secret: false,
            required: true,
          },
          {
            key: "uf",
            label: "Código do estado no IBGE",
            secret: false,
            required: true,
            help: "Dois dígitos. Paraíba é 25, Pernambuco é 26, São Paulo é 35.",
          },
          {
            key: "pfx_base64",
            label: "Certificado A1 (.pfx em Base64)",
            secret: true,
            required: true,
          },
          { key: "pfx_password", label: "Senha do certificado", secret: true, required: true },
        ],
      },
      operations: [
        nfeQuery(
          "listar_notas",
          "Listar notas novas",
          "<distNSU><ultNSU>{{param.ultimo_nsu}}</ultNSU></distNSU>",
          text("ultimo_nsu", "Último número recebido (NSU)", true, {
            pattern: "\\d{1,15}",
            help: "Use 0 na primeira vez. Depois, o número devolvido na consulta anterior.",
            default: "0",
          }),
          "137|138",
        ),
        nfeQuery(
          "consultar_nota",
          "Baixar nota pela chave",
          "<consChNFe><chNFe>{{param.chave}}</chNFe></consChNFe>",
          text("chave", "Chave de acesso (44 caracteres)", true, {
            pattern: "[0-9A-Z]{44}",
            help: "São 44 caracteres, sem espaços.",
          }),
          "138",
        ),
      ],
    },
  ],
  [
    "banco_central",
    "Banco Central",
    "Informações financeiras e regulatórias.",
    P,
    "https://www.bcb.gov.br",
    {
      docsUrl: "https://dadosabertos.bcb.gov.br",
      baseUrl: "https://api.bcb.gov.br",
      protocol: "rest",
      cacheTtlSeconds: 12 * HOUR,
      operations: [
        get(
          "serie",
          "Consultar série (Selic, IPCA, INPC e outras)",
          "/dados/serie/bcdata.sgs.{{param.codigo}}/dados",
          [
            text("codigo", "Código da série no SGS", true, {
              pattern: "\\d{1,6}",
              help: "Ex.: 433 para o IPCA.",
            }),
            text("inicio", "Data inicial", true, {
              pattern: "\\d{2}/\\d{2}/\\d{4}",
              help: "Use DD/MM/AAAA.",
            }),
            text("fim", "Data final", true, {
              pattern: "\\d{2}/\\d{2}/\\d{4}",
              help: "Use DD/MM/AAAA.",
            }),
          ],
          { formato: "json", dataInicial: "{{param.inicio}}", dataFinal: "{{param.fim}}" },
        ),
      ],
    },
  ],
  [
    "registrato",
    "Registrato",
    "Relatórios financeiros mediante autorização do titular.",
    D,
    "https://www.bcb.gov.br/meubc/registrato",
    { limitations: "O titular emite o relatório com a conta GOV.BR e envia o arquivo." },
  ],
  [
    "serasa_experian",
    "Serasa Experian",
    "Consultas cadastrais e análise de crédito.",
    C,
    "https://www.serasaexperian.com.br",
    {
      limitations:
        "Uso assistido: consulta e contestação do próprio cadastro. Consultar terceiros exige contrato com a Serasa Experian.",
    },
  ],
  [
    "spc_brasil",
    "SPC Brasil",
    "Consultas de crédito.",
    C,
    "https://www.spcbrasil.org.br",
    {
      limitations:
        "Uso assistido: consulta e contestação do próprio cadastro. Consultar terceiros exige contrato com o SPC Brasil.",
    },
  ],
  [
    "tesouro_nacional",
    "Tesouro Nacional",
    "Informações financeiras públicas (Siconfi).",
    P,
    "https://www.gov.br/tesouronacional/pt-br",
    {
      baseUrl: "https://apidatalake.tesouro.gov.br/ords/siconfi/tt",
      protocol: "rest",
      cacheTtlSeconds: 24 * HOUR,
      operations: [get("entes", "Listar entes da Federação", "/entes", [])],
    },
  ],
]);

const social = rows("social_labor", "previdencia", [
  [
    "cnis",
    "CNIS",
    "Histórico contributivo autorizado.",
    D,
    "https://meu.inss.gov.br",
    {
      limitations:
        "O titular baixa o extrato no Meu INSS; o VerasJuris importa e revisa o arquivo.",
      nativePath: "/app/previdenciario",
    },
  ],
  [
    "crps",
    "CRPS",
    "Recursos administrativos previdenciários.",
    R,
    "https://www.gov.br/previdencia/pt-br",
  ],
  [
    "esocial",
    "eSocial",
    "Informações trabalhistas e previdenciárias.",
    A,
    "https://www.gov.br/esocial/pt-br",
    {
      docsUrl: "https://www.gov.br/esocial/pt-br/documentacao-tecnica",
      baseUrl: "https://webservices.download.esocial.gov.br/servicos/empregador/dwlcirurgico",
      protocol: "soap",
      timeoutMs: 45_000,
      credentialScope: "organization",
      limitations:
        "Consulta os recibos enviados pela empresa, com o certificado A1 dela. O eSocial aceita até 10 consultas por dia e nenhuma entre os dias 1 e 7 do mês. O envio de eventos continua no sistema da folha.",
      auth: {
        type: "static",
        clientCertificate: true,
        fields: [
          {
            key: "cnpj_raiz",
            label: "CNPJ da empresa (8 primeiros números)",
            secret: false,
            required: true,
          },
          {
            key: "pfx_base64",
            label: "Certificado A1 (.pfx em Base64)",
            secret: true,
            required: true,
          },
          { key: "pfx_password", label: "Senha do certificado", secret: true, required: true },
        ],
      },
      operations: [
        esocialQuery(
          "recibos_mes",
          "Recibos do mês",
          "Empregador",
          "<tpEvt>{{param.evento}}</tpEvt><perApur>{{param.periodo}}</perApur>",
          [
            esocialEvent,
            text("periodo", "Mês de apuração", true, {
              pattern: "\\d{4}-\\d{2}",
              help: "Ex.: 2026-11.",
            }),
          ],
        ),
        esocialQuery(
          "recibos_trabalhador",
          "Recibos de um trabalhador",
          "Trabalhador",
          "<cpfTrab>{{param.cpf}}</cpfTrab><dtIni>{{param.inicio}}T00:00:00</dtIni><dtFim>{{param.fim}}T00:00:00</dtFim>",
          [
            text("cpf", "CPF do trabalhador", true, { pattern: "\\d{11}", help: "Só números." }),
            { key: "inicio", label: "Enviados a partir de", type: "date", required: true },
            {
              key: "fim",
              label: "Enviados até",
              type: "date",
              required: true,
              help: "Intervalo máximo de 31 dias.",
            },
          ],
        ),
        esocialQuery(
          "recibos_tabela",
          "Recibos de tabelas da empresa",
          "Tabela",
          "<tpEvt>{{param.evento}}</tpEvt>",
          [
            text("evento", "Tabela", true, {
              pattern: "S-10\\d{2}",
              help: "Ex.: S-1000 empresa, S-1010 rubricas.",
              default: "S-1000",
            }),
          ],
        ),
      ],
    },
  ],
  [
    "fgts_digital",
    "FGTS Digital",
    "Gestão de obrigações relacionadas ao FGTS.",
    R,
    "https://www.gov.br/trabalho-e-emprego/pt-br/servicos/empregador/fgtsdigital",
  ],
  [
    "dataprev",
    "DATAPREV",
    "Serviços e informações previdenciárias autorizadas.",
    A,
    "https://www.dataprev.gov.br",
  ],
  [
    "ministerio_trabalho",
    "Ministério do Trabalho",
    "Consultas e procedimentos administrativos.",
    R,
    "https://www.gov.br/trabalho-e-emprego/pt-br",
  ],
  [
    "sistema_mediador",
    "Sistema Mediador",
    "Convenções e acordos coletivos.",
    R,
    "https://www3.mte.gov.br/sistemas/mediador/",
  ],
  ["mpt", "MPT", "Consultas de procedimentos públicos.", R, "https://mpt.mp.br"],
  [
    "cadunico",
    "CadÚnico",
    "Informações socioeconômicas mediante autorização.",
    A,
    "https://cadunico.dataprev.gov.br",
  ],
  [
    "calculo_juridico",
    "Cálculo Jurídico",
    "Cálculos previdenciários e trabalhistas.",
    D,
    "https://calculojuridico.com.br",
    { limitations: "Importe o relatório gerado na plataforma contratada." },
  ],
  [
    "pje_calc",
    "PJe-Calc",
    "Cálculos judiciais trabalhistas.",
    D,
    "https://www.csjt.jus.br/web/csjt/pje-calc-cidadao",
    { limitations: "Programa instalado no computador. Importe o arquivo exportado." },
  ],
]);

const procurement = rows("public_procurement", "licitacoes", [
  [
    "pncp",
    "PNCP",
    "Licitações e contratos públicos.",
    P,
    "https://pncp.gov.br",
    {
      docsUrl: "https://pncp.gov.br/api/consulta/swagger-ui/index.html",
      baseUrl: "https://pncp.gov.br/api/consulta",
      protocol: "rest",
      cacheTtlSeconds: HOUR,
      operations: [
        get(
          "propostas_abertas",
          "Contratações recebendo propostas",
          "/v1/contratacoes/proposta",
          [
            text("data_final", "Propostas até", true, COMPACT_DATE),
            text("modalidade", "Código da modalidade", true, {
              pattern: "\\d{1,2}",
              help: "Ex.: 6 para pregão eletrônico.",
            }),
            text("uf", "UF", false, { pattern: "[A-Z]{2}", help: "Use a sigla, como PB." }),
            page(),
          ],
          {
            dataFinal: "{{param.data_final}}",
            codigoModalidadeContratacao: "{{param.modalidade}}",
            uf: "{{param.uf}}",
            pagina: "{{param.pagina}}",
            tamanhoPagina: "20",
          },
        ),
        get(
          "contratos",
          "Contratos por data de publicação",
          "/v1/contratos",
          [
            text("data_inicial", "Data inicial", true, COMPACT_DATE),
            text("data_final", "Data final", true, COMPACT_DATE),
            text("cnpj_orgao", "CNPJ do órgão", false, { pattern: "\\d{14}", help: "Só números." }),
            page(),
          ],
          {
            dataInicial: "{{param.data_inicial}}",
            dataFinal: "{{param.data_final}}",
            cnpjOrgao: "{{param.cnpj_orgao}}",
            pagina: "{{param.pagina}}",
            tamanhoPagina: "20",
          },
        ),
      ],
    },
  ],
  [
    "compras_gov",
    "Compras.gov.br",
    "Contratações governamentais.",
    P,
    "https://www.gov.br/compras/pt-br",
    {
      docsUrl: "https://dadosabertos.compras.gov.br/swagger-ui/index.html",
      baseUrl: "https://dadosabertos.compras.gov.br",
      protocol: "rest",
      cacheTtlSeconds: HOUR,
      operations: [
        get(
          "contratacoes",
          "Contratações publicadas",
          "/modulo-contratacoes/1_consultarContratacoes_PNCP_14133",
          [
            { key: "data_inicial", label: "Publicadas desde", type: "date", required: true },
            { key: "data_final", label: "Publicadas até", type: "date", required: true },
            text("modalidade", "Código da modalidade", true, {
              pattern: "\\d{1,3}",
              help: "Ex.: 5 para pregão.",
            }),
            page(),
          ],
          {
            dataPublicacaoPncpInicial: "{{param.data_inicial}}",
            dataPublicacaoPncpFinal: "{{param.data_final}}",
            codigoModalidade: "{{param.modalidade}}",
            pagina: "{{param.pagina}}",
            tamanhoPagina: "20",
          },
        ),
      ],
    },
  ],
  [
    "tcu",
    "TCU",
    "Jurisprudência e fiscalização.",
    P,
    "https://portal.tcu.gov.br",
    {
      docsUrl: "https://sites.tcu.gov.br/dados-abertos/",
      baseUrl: "https://dados-abertos.apps.tcu.gov.br",
      protocol: "rest",
      cacheTtlSeconds: 6 * HOUR,
      operations: [
        get(
          "acordaos",
          "Listar acórdãos recentes",
          "/api/acordao/recupera-acordaos",
          [page({ key: "inicio", label: "A partir do registro", default: "0" })],
          { inicio: "{{param.inicio}}", quantidade: "20" },
        ),
      ],
    },
  ],
  [
    "tces",
    "Tribunais de Contas estaduais",
    "Processos e decisões administrativas.",
    R,
    null,
    { limitations: VARIES },
  ],
  ["cgu", "CGU", "Fiscalização e transparência.", R, "https://www.gov.br/cgu/pt-br"],
  [
    "ceis",
    "CEIS",
    "Empresas inidôneas e suspensas.",
    P,
    "https://portaldatransparencia.gov.br/sancoes/consulta",
    sanctionConnector("ceis"),
  ],
  [
    "cnep",
    "CNEP",
    "Empresas punidas.",
    P,
    "https://portaldatransparencia.gov.br/sancoes/consulta",
    sanctionConnector("cnep"),
  ],
  [
    "transferegov",
    "Transferegov.br",
    "Convênios e transferências públicas.",
    P,
    "https://www.gov.br/transferegov/pt-br",
    {
      docsUrl:
        "https://www.gov.br/transferegov/pt-br/ferramentas-gestao/api-de-dados-abertos-transferegov.br",
      baseUrl: "https://api-publica.transferegov.gestao.gov.br",
      cacheTtlSeconds: 6 * HOUR,
      timeoutMs: 30_000,
      limitations:
        "Dados abertos, atualizados uma vez ao dia. Não envia propostas nem prestações de contas.",
      operations: [
        get(
          "convenio",
          "Consultar convênio pelo número",
          "/discricionarias/instrumento",
          [
            text("numero", "Número do convênio", true, {
              pattern: "\\d{1,10}",
              help: "Só dígitos.",
            }),
          ],
          { nr_convenio: "{{param.numero}}", pagina: "1", tamanho_da_pagina: "20" },
        ),
        get(
          "propostas",
          "Propostas de convênio por UF",
          "/discricionarias/propostas",
          [
            text("uf", "UF", true, { pattern: "[A-Z]{2}", help: "Sigla em maiúsculas, como PB." }),
            text("ano", "Ano", false, { pattern: "\\d{4}", help: "Quatro dígitos." }),
            text("ibge", "Código IBGE do município", false, {
              pattern: "\\d{7}",
              help: "Sete dígitos.",
            }),
            page(),
          ],
          {
            uf_proponente: "{{param.uf}}",
            ano_prop: "{{param.ano}}",
            cod_munic_ibge: "{{param.ibge}}",
            pagina: "{{param.pagina}}",
            tamanho_da_pagina: "20",
          },
        ),
        get(
          "parcerias",
          "Propostas de parceria por UF",
          "/parcerias/proposta",
          [
            text("uf", "UF", true, { pattern: "[A-Z]{2}", help: "Sigla em maiúsculas, como PB." }),
            page(),
          ],
          {
            sg_uf_recebedor: "{{param.uf}}",
            pagina: "{{param.pagina}}",
            tamanho_da_pagina: "20",
          },
        ),
      ],
    },
  ],
  [
    "sei",
    "SEI",
    "Processos administrativos eletrônicos.",
    A,
    "https://www.gov.br/gestao/pt-br/assuntos/processo-eletronico-nacional",
    { limitations: VARIES },
  ],
  ["fala_br", "Fala.BR", "Ouvidorias e acesso à informação.", R, "https://falabr.cgu.gov.br"],
  [
    "imprensa_nacional",
    "Imprensa Nacional",
    "Monitoramento do Diário Oficial da União.",
    R,
    "https://www.in.gov.br",
  ],
  [
    "diarios_oficiais",
    "Diários Oficiais estaduais e municipais",
    "Atos, publicações e prazos administrativos.",
    P,
    "https://queridodiario.ok.org.br",
    {
      docsUrl: "https://docs.queridodiario.ok.org.br/en/latest/using/public-api.html",
      baseUrl: "https://api.queridodiario.org.br",
      protocol: "rest",
      cacheTtlSeconds: 6 * HOUR,
      limitations:
        "Usa o Querido Diário, da Open Knowledge Brasil. Cobre os municípios já coletados pelo projeto; não substitui o diário oficial para contagem de prazo.",
      operations: [
        get(
          "buscar_diarios",
          "Buscar em diários municipais",
          "/gazettes",
          [
            text("termo", "Termo"),
            text("municipio", "Código IBGE do município", true, {
              pattern: "\\d{7}",
              help: "Ex.: 2507507 para João Pessoa.",
            }),
          ],
          {
            querystring: "{{param.termo}}",
            territory_ids: "{{param.municipio}}",
            excerpt_size: "500",
            number_of_excerpts: "1",
            size: "20",
          },
        ),
      ],
    },
  ],
]);

const realEstate = rows("real_estate_environment", "imobiliario", [
  ["incra", "INCRA", "Regularização fundiária.", R, "https://www.gov.br/incra/pt-br"],
  ["sigef", "SIGEF", "Georreferenciamento de imóveis rurais.", R, "https://sigef.incra.gov.br"],
  [
    "sicar",
    "SICAR",
    "Cadastro Ambiental Rural.",
    P,
    "https://www.car.gov.br",
    {
      baseUrl: "https://geoserver.car.gov.br/geoserver",
      timeoutMs: 60_000,
      protocol: "rest",
      cacheTtlSeconds: 24 * HOUR,
      limitations: "Dados públicos do imóvel. Não informa o proprietário.",
      operations: [
        get(
          "imoveis_municipio",
          "Imóveis por município",
          "/sicar/ows",
          [
            text("uf", "UF (minúscula)", true, { pattern: "[a-z]{2}", help: "Ex.: pb." }),
            text("municipio", "Município", true, {
              pattern: "[^'\\\\]+",
              help: "Sem aspas simples.",
            }),
          ],
          {
            service: "WFS",
            version: "2.0.0",
            request: "GetFeature",
            typeNames: "sicar:sicar_imoveis_{{param.uf}}",
            count: "20",
            outputFormat: "application/json",
            propertyName: "cod_imovel,status_imovel,condicao,area,municipio",
            cql_filter: "municipio='{{param.municipio}}'",
          },
        ),
      ],
    },
  ],
  [
    "ibama",
    "IBAMA",
    "Autos de infração e informações ambientais.",
    P,
    "https://www.gov.br/ibama/pt-br",
    {
      docsUrl:
        "https://pamgia.ibama.gov.br/server/rest/services/01_Publicacoes_Bases/adm_embargos_ibama_a/MapServer/0",
      baseUrl:
        "https://pamgia.ibama.gov.br/server/rest/services/01_Publicacoes_Bases/adm_embargos_ibama_a/MapServer/0",
      protocol: "rest",
      timeoutMs: 45_000,
      cacheTtlSeconds: 24 * HOUR,
      limitations:
        "Áreas embargadas publicadas pelo IBAMA, com o auto de infração ligado a cada uma. Não substitui a certidão de embargo.",
      operations: [
        embargoes(
          "embargos_nome",
          "Buscar embargos por nome",
          text("nome", "Nome da pessoa ou empresa", true, {
            pattern: "[^'%_\\\\]{4,100}",
            help: "Ao menos quatro letras, sem aspas.",
          }),
          "UPPER(nome_embargado) LIKE UPPER('%{{param.nome}}%')",
        ),
        embargoes(
          "embargos_uf",
          "Últimos embargos por UF",
          text("uf", "UF", true, { pattern: "[A-Z]{2}", help: "Ex.: PB." }),
          "uf='{{param.uf}}'",
        ),
        embargoes(
          "embargos_processo",
          "Buscar embargo por processo",
          text("processo", "Número do processo no IBAMA", true, {
            pattern: "[0-9./-]{10,20}",
            help: "Como aparece no auto. Ex.: 02016.000123/2020-11.",
          }),
          "num_processo='{{param.processo}}'",
        ),
      ],
    },
  ],
  [
    "icmbio",
    "ICMBio",
    "Informações sobre unidades de conservação.",
    R,
    "https://www.gov.br/icmbio/pt-br",
  ],
  [
    "anm",
    "ANM",
    "Processos e direitos minerários.",
    P,
    "https://www.gov.br/anm/pt-br",
    {
      baseUrl: "https://geo.anm.gov.br/arcgis/rest/services/SIGMINE/dados_anm/MapServer/0",
      protocol: "rest",
      cacheTtlSeconds: 24 * HOUR,
      limitations: "Consulta o Sigmine. Vistas e protocolos seguem no site da agência.",
      operations: [
        get(
          "processos_uf",
          "Processos minerários por UF",
          "/query",
          [text("uf", "UF", true, { pattern: "[A-Z]{2}", help: "Ex.: PB." })],
          {
            where: "UF='{{param.uf}}'",
            outFields: "PROCESSO,NUMERO,ANO,FASE,NOME,SUBS,UF",
            returnGeometry: "false",
            resultRecordCount: "50",
            f: "json",
          },
        ),
      ],
    },
  ],
  ["ana", "ANA", "Recursos hídricos e outorgas.", R, "https://www.gov.br/ana/pt-br"],
  [
    "spu",
    "SPU",
    "Patrimônio imobiliário da União.",
    R,
    "https://www.gov.br/gestao/pt-br/assuntos/patrimonio-da-uniao",
  ],
  ["sncr", "SNCR", "Cadastro de imóveis rurais.", R, "https://sncr.serpro.gov.br"],
]);

const regulatory = [
  ...rows("consumer_regulatory", "consumer", [
    [
      "consumidor_gov",
      "Consumidor.gov.br",
      "Reclamações e resolução de conflitos.",
      P,
      "https://www.consumidor.gov.br",
      {
        ...nationalOpenData,
        limitations:
          "Consulta os conjuntos publicados pelo Ministério da Justiça no dados.gov.br. Registrar reclamação é só no site.",
      },
    ],
    [
      "procons",
      "PROCONs",
      "Reclamações fundamentadas e procedimentos.",
      P,
      "https://www.gov.br/mj/pt-br/assuntos/seus-direitos/consumidor",
      {
        ...nationalOpenData,
        limitations:
          "Consulta os conjuntos de Procons no dados.gov.br. Cada Procon mantém canal próprio para abrir reclamação.",
      },
    ],
  ]),
  ...rows("consumer_regulatory", "compliance", [
    ["ans", "ANS", "Saúde suplementar.", R, "https://www.gov.br/ans/pt-br"],
    ["anvisa", "ANVISA", "Regulação sanitária.", R, "https://www.gov.br/anvisa/pt-br"],
    ["anatel", "ANATEL", "Telecomunicações.", R, "https://www.gov.br/anatel/pt-br"],
    [
      "aneel",
      "ANEEL",
      "Energia elétrica.",
      P,
      "https://www.gov.br/aneel/pt-br",
      {
        baseUrl: "https://dadosabertos.aneel.gov.br",
        protocol: "rest",
        operations: [ckanSearch],
        cacheTtlSeconds: 24 * HOUR,
      },
    ],
    [
      "antt",
      "ANTT",
      "Transportes terrestres.",
      P,
      "https://www.gov.br/antt/pt-br",
      {
        baseUrl: "https://dados.antt.gov.br",
        protocol: "rest",
        operations: [ckanSearch],
        cacheTtlSeconds: 24 * HOUR,
        limitations: "A API cobre os dados abertos. Processos e recursos seguem no site.",
      },
    ],
    ["anac", "ANAC", "Aviação civil.", R, "https://www.gov.br/anac/pt-br"],
    ["susep", "SUSEP", "Seguros e previdência privada.", R, "https://www.gov.br/susep/pt-br"],
    [
      "anpd",
      "ANPD",
      "Proteção de dados e conformidade com a LGPD.",
      R,
      "https://www.gov.br/anpd/pt-br",
    ],
  ]),
];

const legalResearch = [
  ...rows("legal_research", null, [
    ["stf", "STF", "Jurisprudência constitucional.", R, "https://jurisprudencia.stf.jus.br"],
    [
      "stj",
      "STJ",
      "Jurisprudência infraconstitucional e dados abertos.",
      P,
      "https://scon.stj.jus.br/SCON/",
      {
        baseUrl: "https://dadosabertos.web.stj.jus.br",
        protocol: "rest",
        operations: [ckanSearch],
        cacheTtlSeconds: 24 * HOUR,
        limitations:
          "A API cobre os dados abertos, como íntegras e espelhos de acórdãos. A pesquisa livre segue no site.",
      },
    ],
    ["tst", "TST", "Jurisprudência trabalhista.", R, "https://jurisprudencia.tst.jus.br"],
    [
      "tse",
      "TSE",
      "Jurisprudência e dados eleitorais.",
      P,
      "https://www.tse.jus.br/jurisprudencia",
      {
        baseUrl: "https://dadosabertos.tse.jus.br",
        protocol: "rest",
        operations: [ckanSearch],
        cacheTtlSeconds: 24 * HOUR,
        limitations:
          "A API cobre os dados abertos eleitorais. A pesquisa de jurisprudência segue no site.",
      },
    ],
    ["cjf", "CJF", "Temas e jurisprudência federal.", R, "https://www.cjf.jus.br/juris/unificada/"],
    [
      "tnu",
      "TNU",
      "Uniformização de jurisprudência dos JEFs.",
      R,
      "https://www.cjf.jus.br/cjf/corregedoria-da-justica-federal/turma-nacional-de-uniformizacao",
    ],
    [
      "camara",
      "Câmara dos Deputados",
      "Legislação e tramitação legislativa.",
      P,
      "https://www.camara.leg.br",
      {
        docsUrl: "https://dadosabertos.camara.leg.br/swagger/api.html",
        baseUrl: "https://dadosabertos.camara.leg.br/api/v2",
        protocol: "rest",
        cacheTtlSeconds: HOUR,
        operations: [
          get(
            "proposicoes",
            "Buscar proposição",
            "/proposicoes",
            [
              text("sigla", "Tipo", true, { pattern: "[A-Z]{2,6}", help: "Ex.: PL, PEC, PLP." }),
              text("numero", "Número", true, { pattern: "\\d{1,6}", help: "Só números." }),
              text("ano", "Ano", true, { pattern: "\\d{4}", help: "Use quatro dígitos." }),
            ],
            { siglaTipo: "{{param.sigla}}", numero: "{{param.numero}}", ano: "{{param.ano}}" },
          ),
          get("tramitacoes", "Ver tramitação", "/proposicoes/{{param.id}}/tramitacoes", [
            text("id", "ID da proposição", true, { pattern: "\\d{1,10}", help: "Vem da busca." }),
          ]),
        ],
      },
    ],
    [
      "senado",
      "Senado Federal",
      "Legislação e proposições.",
      P,
      "https://www12.senado.leg.br",
      {
        docsUrl: "https://legis.senado.leg.br/dadosabertos/docs/",
        baseUrl: "https://legis.senado.leg.br/dadosabertos",
        protocol: "rest",
        cacheTtlSeconds: HOUR,
        operations: [
          get(
            "processos",
            "Buscar proposição",
            "/processo",
            [
              text("sigla", "Tipo", true, { pattern: "[A-Z]{2,6}", help: "Ex.: PL, PEC, PLP." }),
              text("numero", "Número", true, { pattern: "\\d{1,6}", help: "Só números." }),
              text("ano", "Ano", true, { pattern: "\\d{4}", help: "Use quatro dígitos." }),
            ],
            { sigla: "{{param.sigla}}", numero: "{{param.numero}}", ano: "{{param.ano}}" },
          ),
        ],
      },
    ],
    ["planalto", "Planalto", "Legislação federal.", R, "https://www4.planalto.gov.br/legislacao/"],
    [
      "lexml",
      "LexML",
      "Busca unificada de legislação, jurisprudência e doutrina.",
      R,
      "https://www.lexml.gov.br",
      { limitations: "O LexML bloqueia consulta por sistema. A busca abre no site oficial." },
    ],
  ]),
  ...rows("legal_research", "global", [
    [
      "eur_lex",
      "EUR-Lex",
      "Legislação europeia.",
      P,
      "https://eur-lex.europa.eu",
      {
        docsUrl: "https://op.europa.eu/en/web/cellar/cellar-data/metadata/knowledge-graph",
        timeoutMs: 45_000,
        baseUrl: "https://publications.europa.eu/webapi/rdf",
        protocol: "rest",
        cacheTtlSeconds: 24 * HOUR,
        limitations:
          "Consulta o repositório oficial Cellar pelo número CELEX. Títulos em português.",
        operations: [
          get(
            "ato_celex",
            "Consultar ato pelo CELEX",
            "/sparql",
            [
              text("celex", "Número CELEX", true, {
                pattern: "[0-9A-Z()]{6,20}",
                help: "Ex.: 32016R0679.",
              }),
            ],
            {
              query:
                "PREFIX cdm: <http://publications.europa.eu/ontology/cdm#> PREFIX xsd: <http://www.w3.org/2001/XMLSchema#> SELECT ?titulo ?data WHERE { ?obra cdm:resource_legal_id_celex '{{param.celex}}'^^xsd:string . ?expressao cdm:expression_belongs_to_work ?obra ; cdm:expression_uses_language <http://publications.europa.eu/resource/authority/language/POR> ; cdm:expression_title ?titulo . OPTIONAL { ?obra cdm:work_date_document ?data } } LIMIT 5",
              format: "application/sparql-results+json",
            },
            // O Cellar responde 406 a `Accept: application/json`.
            { headers: { Accept: "application/sparql-results+json" } },
          ),
        ],
      },
    ],
    [
      "hudoc",
      "HUDOC",
      "Jurisprudência europeia de direitos humanos.",
      R,
      "https://hudoc.echr.coe.int",
    ],
    ["corte_idh", "Corte IDH", "Jurisprudência interamericana.", R, "https://www.corteidh.or.cr"],
    ["uncitral", "UNCITRAL", "Direito comercial internacional.", R, "https://uncitral.un.org"],
    ["oit", "OIT", "Normas internacionais do trabalho.", R, "https://normlex.ilo.org"],
    ["hcch", "HCCH", "Convenções de direito internacional privado.", R, "https://www.hcch.net"],
  ]),
];

const profession = rows("legal_profession", null, [
  [
    "cna_oab",
    "Cadastro Nacional dos Advogados – OAB",
    "Verificação profissional.",
    R,
    "https://cna.oab.org.br",
  ],
  [
    "cnsa_oab",
    "Cadastro Nacional das Sociedades de Advogados",
    "Verificação de escritórios.",
    R,
    "https://cnsa.oab.org.br",
  ],
  [
    "oab_seccionais",
    "OAB seccionais",
    "Serviços institucionais.",
    R,
    "https://www.oab.org.br",
    { limitations: VARIES },
  ],
  [
    "icp_brasil",
    "ICP-Brasil",
    "Certificação digital.",
    R,
    "https://www.gov.br/iti/pt-br/assuntos/icp-brasil",
  ],
  [
    "iti_validar",
    "ITI – Validar",
    "Validação de assinaturas digitais.",
    R,
    "https://validar.iti.gov.br",
  ],
  [
    "autoridades_certificadoras",
    "Autoridades certificadoras",
    "Autenticação e assinatura profissional.",
    C,
    null,
    {
      limitations:
        "Uso assistido: emissão e renovação no site da certificadora. O certificado A1 pronto entra em Minhas conexões.",
    },
  ],
]);

/** Contas que o escritório já tem em outros sistemas. A chave é de quem conecta. */
const OWN_ACCOUNT =
  "Usa a sua conta e o seu plano no serviço. O VerasJuris não cobra nem contrata.";
function own(
  category: IntegrationCategory,
  key: string,
  name: string,
  purpose: string,
  urls: { site: string; docs: string; api: string },
  auth: IntegrationAuthConfig,
  operations: IntegrationOperation[],
): CatalogConnector {
  return entry(category, key, name, purpose, "contracted_api", urls.site, {
    docsUrl: urls.docs,
    baseUrl: urls.api,
    auth,
    credentialScope: "organization",
    limitations: OWN_ACCOUNT,
    operations,
  });
}
const NOTION = { "Notion-Version": "2022-06-28" };

const prospecting: CatalogConnector[] = [
  own(
    "prospecting",
    "meta_ads_conta",
    "Meta Ads",
    "Gasto, cliques e contatos dos seus anúncios no Instagram e no Facebook.",
    {
      site: "https://www.facebook.com/business/tools/ads-manager",
      docs: "https://developers.facebook.com/docs/marketing-apis",
      api: "https://graph.facebook.com/v27.0",
    },
    token("Authorization", "Bearer {{cred.token}}", "Token de acesso do usuário do sistema"),
    [
      get("contas", "Contas de anúncio", "/me/adaccounts", [], {
        fields: "name,account_status,currency",
      }),
      get(
        "resultados",
        "Resultados do mês",
        "/{{param.conta}}/insights",
        [
          text("conta", "Conta de anúncio", true, {
            pattern: "act_\\d{5,20}",
            help: "Ex.: act_123456.",
          }),
        ],
        {
          fields: "campaign_name,spend,clicks,impressions,actions",
          level: "campaign",
          date_preset: "this_month",
        },
      ),
    ],
  ),
  own(
    "prospecting",
    "hubspot",
    "HubSpot",
    "Contatos e negócios do seu funil.",
    {
      site: "https://www.hubspot.com",
      docs: "https://developers.hubspot.com/docs/api/crm/contacts",
      api: "https://api.hubapi.com",
    },
    token("Authorization", "Bearer {{cred.token}}", "Token do aplicativo privado"),
    [
      get("contatos", "Listar contatos", "/crm/v3/objects/contacts", [], {
        limit: "50",
        properties: "firstname,lastname,email,phone,createdate",
      }),
      get("negocios", "Listar negócios", "/crm/v3/objects/deals", [], { limit: "50" }),
    ],
  ),
  own(
    "prospecting",
    "pipedrive",
    "Pipedrive",
    "Negócios e pessoas do seu funil.",
    {
      site: "https://www.pipedrive.com",
      docs: "https://developers.pipedrive.com/docs/api/v1",
      api: "https://api.pipedrive.com/v1",
    },
    token("x-api-token", "{{cred.token}}", "Token pessoal da API"),
    [
      get("negocios", "Listar negócios", "/deals", [], { limit: "50" }),
      get("pessoas", "Listar pessoas", "/persons", [], { limit: "50" }),
    ],
  ),
  own(
    "prospecting",
    "brevo",
    "Brevo",
    "Listas e campanhas de e-mail para quem autorizou receber.",
    {
      site: "https://www.brevo.com",
      docs: "https://developers.brevo.com/reference",
      api: "https://api.brevo.com/v3",
    },
    token("api-key", "{{cred.token}}", "Chave da API (v3)"),
    [
      get("contatos", "Listar contatos", "/contacts", [], { limit: "50" }),
      get("campanhas", "Listar campanhas", "/emailCampaigns", [], { limit: "50" }),
    ],
  ),
];

const officeAdmin: CatalogConnector[] = [
  own(
    "office_admin",
    "asaas_conta",
    "Asaas da sua conta",
    "Cobranças, clientes e saldo da conta do escritório.",
    {
      site: "https://www.asaas.com",
      docs: "https://docs.asaas.com",
      api: "https://api.asaas.com/v3",
    },
    token("access_token", "{{cred.token}}", "Chave da API"),
    [
      get("saldo", "Ver saldo", "/finance/balance", []),
      get("cobrancas", "Listar cobranças", "/payments", [], { limit: "50" }),
      get("clientes", "Listar clientes", "/customers", [], { limit: "50" }),
    ],
  ),
  own(
    "office_admin",
    "mercado_pago",
    "Mercado Pago",
    "Recebimentos da sua conta.",
    {
      site: "https://www.mercadopago.com.br",
      docs: "https://www.mercadopago.com.br/developers/pt/reference",
      api: "https://api.mercadopago.com",
    },
    token("Authorization", "Bearer {{cred.token}}", "Access token de produção"),
    [
      get("pagamentos", "Listar recebimentos", "/v1/payments/search", [], {
        sort: "date_created",
        criteria: "desc",
        limit: "50",
      }),
    ],
  ),
  own(
    "office_admin",
    "stripe_conta",
    "Stripe",
    "Pagamentos e faturas da sua conta.",
    {
      site: "https://stripe.com/br",
      docs: "https://docs.stripe.com/api",
      api: "https://api.stripe.com/v1",
    },
    token("Authorization", "Bearer {{cred.token}}", "Chave restrita, só leitura"),
    [
      get("saldo", "Ver saldo", "/balance", []),
      get("pagamentos", "Listar pagamentos", "/charges", [], { limit: "50" }),
      get("faturas", "Listar faturas", "/invoices", [], { limit: "50" }),
    ],
  ),
];

const workTools: CatalogConnector[] = [
  own(
    "work_tools",
    "trello",
    "Trello",
    "Quadros e cartões da sua equipe.",
    {
      site: "https://trello.com",
      docs: "https://developer.atlassian.com/cloud/trello/rest",
      api: "https://api.trello.com/1",
    },
    {
      type: "static",
      fields: [
        { key: "key", label: "Chave da API", secret: true, required: true },
        { key: "token", label: "Token", secret: true, required: true },
      ],
      headers: {
        Authorization: 'OAuth oauth_consumer_key="{{cred.key}}", oauth_token="{{cred.token}}"',
      },
    },
    [
      get("quadros", "Listar quadros", "/members/me/boards", [], { fields: "name,url,closed" }),
      get(
        "cartoes",
        "Cartões de um quadro",
        "/boards/{{param.quadro}}/cards",
        [text("quadro", "Código do quadro", true, { pattern: "[0-9A-Za-z]{8,24}" })],
        { fields: "name,due,url" },
      ),
    ],
  ),
  own(
    "work_tools",
    "clickup",
    "ClickUp",
    "Tarefas e espaços da sua equipe.",
    {
      site: "https://clickup.com",
      docs: "https://developer.clickup.com",
      api: "https://api.clickup.com/api/v2",
    },
    token("Authorization", "{{cred.token}}", "Token pessoal"),
    [
      get("equipes", "Listar equipes", "/team", []),
      get("tarefas", "Tarefas de uma equipe", "/team/{{param.equipe}}/task", [
        text("equipe", "Código da equipe", true, { pattern: "\\d{3,20}" }),
      ]),
    ],
  ),
  own(
    "work_tools",
    "notion",
    "Notion",
    "Procura páginas que você liberou para o VerasJuris.",
    {
      site: "https://www.notion.com",
      docs: "https://developers.notion.com/reference",
      api: "https://api.notion.com/v1",
    },
    token("Authorization", "Bearer {{cred.token}}", "Token da integração interna"),
    [
      get("conta", "Conferir a conta", "/users/me", [], {}, { headers: NOTION }),
      {
        key: "buscar",
        name: "Buscar páginas",
        method: "POST",
        path: "/search",
        headers: NOTION,
        params: [text("termo", "Texto do título")],
        bodyType: "json",
        body: { query: "{{param.termo}}", page_size: 20 },
        mutating: false,
        response: { format: "json" },
      },
    ],
  ),
];

export const INTEGRATION_CATALOG: readonly CatalogConnector[] = [
  ...judicial,
  ...government,
  ...signature,
  ...documents,
  ...registry,
  ...corporate,
  ...tax,
  ...social,
  ...procurement,
  ...realEstate,
  ...regulatory,
  ...legalResearch,
  ...profession,
  ...prospecting,
  ...officeAdmin,
  ...workTools,
];

const ckan = (key: string, termo: string): [string, CatalogSample[]] => [
  key,
  [{ operation: "buscar_conjuntos", params: { termo }, expect: "result.results.0.name" }],
];
const nationalData = (key: string, termo: string): [string, CatalogSample[]] => [
  key,
  [{ operation: "buscar_conjuntos", params: { termo, pagina: "1" }, expect: "0.id" }],
];
const sanction: CatalogSample["params"] = { pagina: "1" };

export const INTEGRATION_SAMPLES: Readonly<Record<string, CatalogSample[]>> = Object.fromEntries([
  [
    "camara",
    [
      {
        operation: "proposicoes",
        params: { sigla: "PL", numero: "2338", ano: "2023" },
        expect: "dados",
      },
      { operation: "tramitacoes", params: { id: "2192459" }, expect: "dados.0.dataHora" },
    ],
  ],
  [
    "senado",
    [
      {
        operation: "processos",
        params: { sigla: "PL", numero: "2338", ano: "2023" },
        expect: "0",
      },
    ],
  ],
  [
    "banco_central",
    [
      {
        operation: "serie",
        params: { codigo: "433", inicio: "01/01/2026", fim: "30/06/2026" },
        expect: "0.valor",
      },
    ],
  ],
  [
    "registro_br",
    [{ operation: "dominio", params: { dominio: "registro.br" }, expect: "ldhName" }],
  ],
  [
    "pncp",
    [
      {
        operation: "propostas_abertas",
        params: { data_final: "20271231", modalidade: "6", pagina: "1" },
        expect: "data.0",
      },
      {
        operation: "contratos",
        params: { data_inicial: "20261201", data_final: "20261202", pagina: "1" },
        expect: "data.0",
      },
    ],
  ],
  [
    "transferegov",
    [
      { operation: "convenio", params: { numero: "900000" }, expect: "data.0.nr_convenio" },
      { operation: "propostas", params: { uf: "PB" }, expect: "data.0.id_proposta" },
      { operation: "parcerias", params: { uf: "PB" }, expect: "data.0.id_proposta" },
    ],
  ],
  ["tesouro_nacional", [{ operation: "entes", params: {}, expect: "items.0.ente" }]],
  ["tcu", [{ operation: "acordaos", params: { inicio: "0" }, expect: "0" }]],
  ckan("cvm", "companhias"),
  ckan("aneel", "tarifas"),
  ["ibama", [{ operation: "embargos_uf", params: { uf: "PA" }, expect: "features.0.attributes" }]],
  ckan("stj", "acordaos"),
  ckan("tse", "candidatos"),
  ckan("antt", "transporte"),
  nationalData("consumidor_gov", "consumidor"),
  nationalData("procons", "Procon"),
  [
    "receita_cnpj",
    [{ operation: "empresa", params: { cnpj: "00000000000191" }, expect: "company.legalName" }],
  ],
  [
    "compras_gov",
    [
      {
        operation: "contratacoes",
        params: { data_inicial: "2026-12-01", data_final: "2026-12-02", modalidade: "5" },
        expect: "resultado",
      },
    ],
  ],
  [
    "diarios_oficiais",
    [
      {
        operation: "buscar_diarios",
        params: { termo: "licitação", municipio: "2507507" },
        expect: "gazettes",
      },
    ],
  ],
  ["anm", [{ operation: "processos_uf", params: { uf: "PB" }, expect: "features.0.attributes" }]],
  [
    "sicar",
    [
      {
        operation: "imoveis_municipio",
        params: { uf: "pb", municipio: "Areia" },
        expect: "features",
      },
    ],
  ],
  [
    "eur_lex",
    [
      {
        operation: "ato_celex",
        params: { celex: "32016R0679" },
        expect: "results.bindings.0.titulo.value",
      },
    ],
  ],
  [
    "portal_transparencia",
    (["ceis", "cnep"] as const).map((operation) => ({ operation, params: sanction, expect: "0" })),
  ],
  ["ceis", [{ operation: "ceis", params: sanction, expect: "0" }]],
  ["cnep", [{ operation: "cnep", params: sanction, expect: "0" }]],
]);
