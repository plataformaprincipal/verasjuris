/**
 * Central Universal de Integrações — contratos compartilhados.
 * Um conector é uma definição declarativa: cadastrar um novo sistema não exige código.
 */

export const INTEGRATION_ACCESS_MODES = [
  "public_api",
  "contracted_api",
  "accreditation",
  "document_import",
  "external_redirect",
] as const;
export type IntegrationAccessMode = (typeof INTEGRATION_ACCESS_MODES)[number];

export const INTEGRATION_ACCESS_MODE_LABELS: Record<IntegrationAccessMode, string> = {
  public_api: "API pública",
  contracted_api: "API contratada",
  accreditation: "Mediante credenciamento",
  document_import: "Importação documental",
  external_redirect: "Redirecionamento externo",
};

/** Modos em que o VerasJuris faz chamadas externas; os demais nunca disparam rede. */
export const CALLABLE_ACCESS_MODES: readonly IntegrationAccessMode[] = [
  "public_api",
  "contracted_api",
  "accreditation",
];

export const INTEGRATION_CONNECTOR_STATUSES = [
  "structured",
  "configured",
  "homologated",
  "operational",
  "unavailable",
] as const;
export type IntegrationConnectorStatus = (typeof INTEGRATION_CONNECTOR_STATUSES)[number];

export const INTEGRATION_CONNECTOR_STATUS_LABELS: Record<IntegrationConnectorStatus, string> = {
  structured: "Estruturada",
  configured: "Configurada",
  homologated: "Homologada",
  operational: "Operacional",
  unavailable: "Indisponível",
};

export const INTEGRATION_CATEGORIES = [
  "judicial",
  "government",
  "signature",
  "documents",
  "registry",
  "corporate_ip",
  "tax_finance",
  "social_labor",
  "public_procurement",
  "real_estate_environment",
  "consumer_regulatory",
  "legal_research",
  "legal_profession",
  "prospecting",
  "office_admin",
  "work_tools",
  "custom",
] as const;
export type IntegrationCategory = (typeof INTEGRATION_CATEGORIES)[number];

export const INTEGRATION_CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  judicial: "Tribunais e processos",
  government: "Governo e transparência",
  signature: "Assinatura eletrônica",
  documents: "Documentos e agenda",
  registry: "Cartórios e registros públicos",
  corporate_ip: "Empresarial e propriedade intelectual",
  tax_finance: "Tributário e financeiro",
  social_labor: "Previdenciário e trabalhista",
  public_procurement: "Administrativo e licitações",
  real_estate_environment: "Imobiliário, rural e ambiental",
  consumer_regulatory: "Consumidor e regulatório",
  legal_research: "Pesquisa jurídica e internacional",
  legal_profession: "Institucional da advocacia",
  prospecting: "Anúncios, contatos e funil",
  office_admin: "Cobrança e recebimento",
  work_tools: "Trabalho em equipe",
  custom: "Personalizadas",
};

/** Como a pessoa procura: para trabalhar, para atrair clientes ou para cuidar do dinheiro. */
export const INTEGRATION_GROUPS = {
  operacional: {
    name: "Operacional",
    text: "Tribunais, órgãos, documentos e os sistemas em que você já trabalha.",
  },
  prospeccao: {
    name: "Prospecção",
    text: "Anúncios, contatos e funil. Publicidade segue as regras da OAB.",
  },
  administrativo: { name: "Administrativo", text: "Financeiro, cobranças e tributos." },
} as const;
export type IntegrationGroup = keyof typeof INTEGRATION_GROUPS;
export const integrationGroup = (category: IntegrationCategory): IntegrationGroup =>
  category === "prospecting"
    ? "prospeccao"
    : category === "office_admin" || category === "tax_finance"
      ? "administrativo"
      : "operacional";

/** Verticais comerciais possíveis; só agrupam conectores, não são produtos à venda. */
export const INTEGRATION_MODULES = [
  "intellectual",
  "licitacoes",
  "previdencia",
  "registry",
  "tax",
  "corporate",
  "compliance",
  "imobiliario",
  "global",
  "consumer",
] as const;
export type IntegrationModule = (typeof INTEGRATION_MODULES)[number];

export const INTEGRATION_MODULE_LABELS: Record<IntegrationModule, string> = {
  intellectual: "VerasJuris Intellectual",
  licitacoes: "VerasJuris Licitações",
  previdencia: "VerasJuris Previdência",
  registry: "VerasJuris Registry",
  tax: "VerasJuris Tax",
  corporate: "VerasJuris Corporate",
  compliance: "VerasJuris Compliance",
  imobiliario: "VerasJuris Imobiliário",
  global: "VerasJuris Global",
  consumer: "VerasJuris Consumer",
};

export const INTEGRATION_PROTOCOLS = ["none", "rest", "graphql", "soap"] as const;
export type IntegrationProtocol = (typeof INTEGRATION_PROTOCOLS)[number];

export const INTEGRATION_AUTH_TYPES = [
  "none",
  "static",
  "basic",
  "oauth2_client_credentials",
  "oauth2_refresh_token",
] as const;
export type IntegrationAuthType = (typeof INTEGRATION_AUTH_TYPES)[number];

/** De quem é a credencial usada na chamada. */
export const INTEGRATION_CREDENTIAL_SCOPES = [
  "none",
  "organization",
  "platform",
  "either",
] as const;
export type IntegrationCredentialScope = (typeof INTEGRATION_CREDENTIAL_SCOPES)[number];

export type IntegrationCredentialField = {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  help?: string;
};

export type IntegrationAuthConfig = {
  type: IntegrationAuthType;
  fields: IntegrationCredentialField[];
  /** Modelos com {{cred.campo}}. OAuth2 disponibiliza {{cred.access_token}}. */
  headers?: Record<string, string>;
  query?: Record<string, string>;
  tokenUrl?: string;
  scope?: string;
  /** Envia client_id/client_secret por Basic (e não no corpo) ao pedir o token. */
  tokenBasic?: boolean;
  /** Cabeçalhos extras do pedido de token. */
  tokenHeaders?: Record<string, string>;
  /** Usa certificado A1 (campos pfx_base64 e pfx_password) no TLS. */
  clientCertificate?: boolean;
};

export const INTEGRATION_PARAM_TYPES = [
  "string",
  "number",
  "boolean",
  "date",
  "json",
  "document",
  "documents",
] as const;
export type IntegrationParamType = (typeof INTEGRATION_PARAM_TYPES)[number];

export type IntegrationOperationParam = {
  key: string;
  label: string;
  type: IntegrationParamType;
  required: boolean;
  help?: string;
  pattern?: string;
  default?: string;
  options?: string[];
};

export type IntegrationOperation = {
  key: string;
  name: string;
  description?: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  bodyType: "none" | "json" | "form" | "graphql" | "xml" | "multipart" | "binary";
  /**
   * Objeto (json/form/graphql/multipart) ou texto (xml), com {{param.x}} e {{cred.x}}.
   * Em multipart, `{ file: "documento" }` anexa o arquivo do parâmetro. Em binary,
   * é a chave do parâmetro do documento.
   */
  body?: unknown;
  /** Em xml: elemento que vai assinado (XMLDSig) com o certificado A1 da conexão. */
  signElement?: string;
  params: IntegrationOperationParam[];
  /** Produz efeito fora do VerasJuris (peticionar, criar envelope). Nunca usa cache. */
  mutating: boolean;
  response: {
    format: "json" | "xml" | "text";
    /** saída → caminho ("a.b.0.c" em JSON; nome da tag em XML). */
    map?: Record<string, string>;
    /** Campo que precisa ter o valor indicado para a chamada valer como sucesso. */
    success?: { path: string; equals: string; messagePath?: string };
    /** Campos do mapa sem os quais um efeito externo não é considerado confirmado. */
    requiredOutputs?: string[];
  };
};

export const INTEGRATION_REQUEST_STATUSES = [
  "submitted",
  "in_review",
  "needs_info",
  "approved",
  "rejected",
  "available",
  "cancelled",
] as const;
export type IntegrationRequestStatus = (typeof INTEGRATION_REQUEST_STATUSES)[number];

export const INTEGRATION_REQUEST_STATUS_LABELS: Record<IntegrationRequestStatus, string> = {
  submitted: "Enviada",
  in_review: "Em análise",
  needs_info: "Aguardando informações",
  approved: "Aprovada, em homologação",
  rejected: "Recusada",
  available: "Disponível",
  cancelled: "Cancelada",
};

/** Prazo da análise técnica e de segurança pelo Admin. */
export const INTEGRATION_REQUEST_SLA_HOURS = 48;

export const INTEGRATION_EXECUTION_STATUSES = [
  "running",
  "succeeded",
  "failed",
  "cached",
  "uncertain",
] as const;
export type IntegrationExecutionStatus = (typeof INTEGRATION_EXECUTION_STATUSES)[number];

export const INTEGRATION_EXECUTION_STATUS_LABELS: Record<IntegrationExecutionStatus, string> = {
  running: "Em execução",
  succeeded: "Concluída",
  failed: "Falhou",
  cached: "Resposta reaproveitada",
  uncertain: "Resultado incerto",
};

export const INTEGRATION_FILING_STATUSES = [
  "draft",
  "sending",
  "protocolled",
  "rejected",
  "uncertain",
] as const;
export type IntegrationFilingStatus = (typeof INTEGRATION_FILING_STATUSES)[number];

export const INTEGRATION_FILING_STATUS_LABELS: Record<IntegrationFilingStatus, string> = {
  draft: "Aguardando autorização",
  sending: "Enviando",
  protocolled: "Protocolada",
  rejected: "Não protocolada",
  uncertain: "Conferir no tribunal",
};

export type IntegrationFilingKind = "initial" | "intermediate";

export const FILING_PURPOSE_LABELS = {
  peticao: "Petição ou manifestação",
  contestacao: "Contestação",
  recurso: "Recurso",
  juntada: "Juntada de documentos",
} as const;
export type FilingPurpose = keyof typeof FILING_PURPOSE_LABELS;
export const FILING_PURPOSES = Object.keys(FILING_PURPOSE_LABELS) as [
  FilingPurpose,
  ...FilingPurpose[],
];

/** Chaves das operações MNI usadas pelo módulo de peticionamento. */
export const FILING_OPERATIONS: Record<IntegrationFilingKind, string> = {
  initial: "peticao_inicial",
  intermediate: "peticionar",
};
export const FILING_TRACKING_OPERATION = "consultar_processo";

/** Como a pessoa usa cada integração. É o selo mostrado na Central. */
export const INTEGRATION_MODES = [
  "automatic",
  "connect",
  "document",
  "assisted",
  "lookup",
] as const;
export type IntegrationMode = (typeof INTEGRATION_MODES)[number];

export const INTEGRATION_MODE_LABELS: Record<IntegrationMode, string> = {
  automatic: "Automático",
  connect: "Conecte sua conta",
  document: "Leitura de PDF",
  assisted: "Assistido",
  lookup: "Consulta",
};

export const INTEGRATION_MODE_HINTS: Record<IntegrationMode, string> = {
  automatic: "O sistema consulta sozinho.",
  connect: "O sistema trabalha com o acesso que você conectar.",
  document: "Você envia o arquivo e o sistema lê os dados.",
  assisted: "O sistema prepara tudo. Você envia no site oficial, com o seu login.",
  lookup: "Pesquise no site oficial e guarde o resultado no caso.",
};

/** Preparadas pelo VerasJuris e enviadas pela própria pessoa no site oficial. */
export const ASSISTED_INTEGRATIONS: ReadonlySet<string> = new Set([
  ...["inss", "crps", "cadunico", "dataprev"],
  ...["pgfn_regularize", "simples_nacional", "redesim", "juntas_comerciais"],
  ...["onr_saec", "cenprot", "crc_nacional", "censec", "e_notariado", "serp", "rtdpj_brasil"],
  ...["cnib", "fgts_digital", "ministerio_trabalho", "mpt"],
  ...["incra", "sigef", "sncr", "spu", "icmbio", "ana"],
  ...["ans", "anvisa", "anatel", "anac", "susep", "anpd"],
  ...["sei", "govbr", "fala_br", "oab_seccionais", "tces"],
  ...["serasa_experian", "spc_brasil", "bry", "autoridades_certificadoras"],
]);

/** Sites públicos de pesquisa. */
export const LOOKUP_INTEGRATIONS: ReadonlySet<string> = new Set([
  ...["stf", "tst", "tnu", "cjf", "carf", "planalto", "imprensa_nacional"],
  ...[
    "cna_oab",
    "cnsa_oab",
    "iti_validar",
    "icp_brasil",
    "cade",
    "cgu",
    "sistema_mediador",
    "lexml",
  ],
  ...["hudoc", "corte_idh", "oit", "uncitral", "hcch", "wipo"],
]);

/**
 * Caminho que funciona sem cadastro nem chave, usado enquanto a ligação automática não está no
 * ar. Quando a fonte volta ou a chave é salva, o modo automático assume sozinho.
 */
export const FALLBACK_MODES: Readonly<Record<string, "assisted" | "lookup">> = {
  portal_transparencia: "lookup",
  ceis: "lookup",
  cnep: "lookup",
  consumidor_gov: "lookup",
  procons: "lookup",
  datajud: "lookup",
  diarios_oficiais: "lookup",
  ibama: "lookup",
  eur_lex: "lookup",
  google_drive: "assisted",
  google_calendar: "assisted",
  onedrive: "assisted",
  dropbox: "assisted",
};

export function integrationMode(key: string, accessMode: IntegrationAccessMode): IntegrationMode {
  if (ASSISTED_INTEGRATIONS.has(key)) return "assisted";
  if (LOOKUP_INTEGRATIONS.has(key)) return "lookup";
  if (accessMode === "public_api") return "automatic";
  if (accessMode === "document_import") return "document";
  return accessMode === "external_redirect" ? "lookup" : "connect";
}
