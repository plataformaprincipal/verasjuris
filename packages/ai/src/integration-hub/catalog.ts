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
  /** Página do VerasJuris que já atende este sistema por um módulo próprio. */
  nativePath: string | null;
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
        credentialScope: "organization",
        operations: MNI_OPERATIONS,
        limitations:
          "Modelo: duplique para cada tribunal e informe o endereço MNI dele. Cada tribunal decide se libera o acesso, para quem e em qual versão. O peticionamento cobre processos já distribuídos; a petição inicial segue pelo portal.",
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
      baseUrl: "https://api.escavador.com/api/v2",
      auth: token("Authorization", "Bearer {{cred.token}}", "Token da API"),
      credentialScope: "either",
      cacheTtlSeconds: HOUR,
      limitations:
        "Cada consulta é cobrada pelo Escavador. Defina custo e créditos antes de ativar.",
      operations: [
        get(
          "processo",
          "Consultar processo",
          "/processos/numero_cnj/{{param.numero}}",
          [CNJ],
          {},
          {
            headers: { "X-Requested-With": "XMLHttpRequest" },
          },
        ),
        get(
          "movimentacoes",
          "Listar movimentações",
          "/processos/numero_cnj/{{param.numero}}/movimentacoes",
          [CNJ],
          {},
          { headers: { "X-Requested-With": "XMLHttpRequest" } },
        ),
        get(
          "processos_oab",
          "Processos por OAB",
          "/advogado/processos",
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
      auth: token("chave-api-dados", "{{cred.token}}", "Chave da API (gratuita)"),
      credentialScope: "platform",
      modules: ["licitacoes", "compliance"],
      cacheTtlSeconds: 6 * HOUR,
      operations: (["ceis", "cnep"] as const).map((list) =>
        get(
          list,
          `Consultar ${list.toUpperCase()}`,
          `/${list}`,
          [
            text("documento", "CNPJ ou CPF", false, {
              pattern: "\\d{11}|\\d{14}",
              help: "Só números.",
            }),
            text("nome", "Nome do sancionado", false),
            page(),
          ],
          {
            codigoSancionado: "{{param.documento}}",
            nomeSancionado: "{{param.nome}}",
            pagina: "{{param.pagina}}",
          },
        ),
      ),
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
      operations: [get("listar_cofres", "Listar cofres", "/safes", [])],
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
        ],
      },
      credentialScope: "either",
      limitations: "O endereço base muda por conta. Informe o da conta contratada.",
      operations: [
        get(
          "listar_envelopes",
          "Listar envelopes",
          "/restapi/v2.1/accounts/{{cred.account_id}}/envelopes",
          [{ key: "desde", label: "Alterados desde", type: "date", required: true }],
          { from_date: "{{param.desde}}" },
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
    { credentialScope: "either", limitations: PAID_CREDENTIALS },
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
      limitations: "O envio de documento usa upload multipart, ainda fora do motor declarativo.",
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
      baseUrl: "https://www.googleapis.com/drive/v3",
      auth: oauthRefresh("https://oauth2.googleapis.com/token"),
      credentialScope: "organization",
      operations: [
        get(
          "buscar_arquivos",
          "Buscar arquivos",
          "/files",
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
        limitations: "A API exige cadastro no portal de desenvolvedores da EUIPO.",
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
        limitations: "A API exige chave obtida no Open Data Portal do USPTO.",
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
    "Procedimentos fiscais.",
    C,
    "https://cav.receita.fazenda.gov.br",
    {
      docsUrl: "https://apicenter.estaleiro.serpro.gov.br/documentacao/api-integra-contador/",
      limitations:
        "A via por API é o Integra Contador, do Serpro: pago, com e-CNPJ do contratante e procuração eletrônica do contribuinte.",
    },
  ],
  [
    "receita_cnpj",
    "Receita Federal – CNPJ",
    "Situação cadastral de empresas.",
    C,
    "https://solucoes.receita.fazenda.gov.br",
    {
      docsUrl: "https://apicenter.estaleiro.serpro.gov.br",
      limitations:
        "A consulta por API é vendida pelo Serpro. No site da Receita, é gratuita e manual.",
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
    "Obrigações e processos fiscais.",
    A,
    null,
    { limitations: VARIES },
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
  ],
  ["spc_brasil", "SPC Brasil", "Consultas de crédito.", C, "https://www.spcbrasil.org.br"],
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
    { limitations: "Os web services exigem certificado do empregador ou procuração eletrônica." },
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
      limitations: "A API é aberta; cadastre as operações desejadas pelo Swagger oficial.",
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
    R,
    "https://portaldatransparencia.gov.br/sancoes/consulta",
    { limitations: "A consulta por API está no conector Portal da Transparência." },
  ],
  [
    "cnep",
    "CNEP",
    "Empresas punidas.",
    R,
    "https://portaldatransparencia.gov.br/sancoes/consulta",
    { limitations: "A consulta por API está no conector Portal da Transparência." },
  ],
  [
    "transferegov",
    "Transferegov.br",
    "Convênios e transferências públicas.",
    P,
    "https://www.gov.br/transferegov/pt-br",
    {
      docsUrl: "https://docs.api.transferegov.gestao.gov.br",
      limitations: "Cadastre as operações desejadas pela documentação oficial.",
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
    R,
    null,
    { limitations: VARIES },
  ],
]);

const realEstate = rows("real_estate_environment", "imobiliario", [
  ["incra", "INCRA", "Regularização fundiária.", R, "https://www.gov.br/incra/pt-br"],
  ["sigef", "SIGEF", "Georreferenciamento de imóveis rurais.", R, "https://sigef.incra.gov.br"],
  ["sicar", "SICAR", "Cadastro Ambiental Rural.", R, "https://www.car.gov.br"],
  [
    "ibama",
    "IBAMA",
    "Autos de infração e informações ambientais.",
    P,
    "https://www.gov.br/ibama/pt-br",
    {
      baseUrl: "https://dadosabertos.ibama.gov.br",
      protocol: "rest",
      operations: [ckanSearch],
      cacheTtlSeconds: 24 * HOUR,
    },
  ],
  [
    "icmbio",
    "ICMBio",
    "Informações sobre unidades de conservação.",
    R,
    "https://www.gov.br/icmbio/pt-br",
  ],
  ["anm", "ANM", "Processos e direitos minerários.", R, "https://www.gov.br/anm/pt-br"],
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
      R,
      "https://www.consumidor.gov.br",
    ],
    [
      "procons",
      "PROCONs",
      "Procedimentos administrativos.",
      R,
      "https://www.gov.br/mj/pt-br/assuntos/seus-direitos/consumidor",
      { limitations: VARIES },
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
    ["antt", "ANTT", "Transportes terrestres.", R, "https://www.gov.br/antt/pt-br"],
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
    ["stj", "STJ", "Jurisprudência infraconstitucional.", R, "https://scon.stj.jus.br/SCON/"],
    ["tst", "TST", "Jurisprudência trabalhista.", R, "https://jurisprudencia.tst.jus.br"],
    ["tse", "TSE", "Jurisprudência eleitoral.", R, "https://www.tse.jus.br/jurisprudencia"],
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
      P,
      "https://www.lexml.gov.br",
      {
        baseUrl: "https://www.lexml.gov.br/busca",
        protocol: "rest",
        cacheTtlSeconds: 6 * HOUR,
        operations: [
          get(
            "buscar",
            "Buscar documentos",
            "/SRU",
            [
              text("termo", "Termo", true, { pattern: '[^"\\\\]+', help: "Sem aspas." }),
              page({ key: "inicio", label: "A partir do registro" }),
            ],
            {
              operation: "searchRetrieve",
              version: "1.1",
              query: 'dc.title any "{{param.termo}}"',
              startRecord: "{{param.inicio}}",
              maximumRecords: "20",
            },
            { response: { format: "xml", map: { total: "numberOfRecords" } } },
          ),
        ],
      },
    ],
  ]),
  ...rows("legal_research", "global", [
    [
      "eur_lex",
      "EUR-Lex",
      "Legislação europeia.",
      A,
      "https://eur-lex.europa.eu",
      { limitations: "O web service de busca exige cadastro no EUR-Lex." },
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
    { limitations: VARIES },
  ],
]);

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
];
