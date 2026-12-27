import { AppError, type IntegrationOperation } from "@verasjuris/types";
import { COURT_PRESETS } from "./courts.js";

/**
 * Conexões do próprio usuário: qual leitura prova que a conta funciona e como cada
 * serviço faz o login autorizado (OAuth). Nenhum teste aqui grava ou envia nada.
 */
export type ConnectionTest = { operation: string; params: () => Record<string, unknown> };

const today = () => new Date().toISOString().slice(0, 10);
const COURT_SYSTEMS = new Set(["pje", "eproc", "esaj", "projudi", "seeu"]);

const TESTS: Record<string, ConnectionTest> = {
  escavador: { operation: "saldo", params: () => ({}) },
  clicksign: { operation: "listar_envelopes", params: () => ({}) },
  zapsign: { operation: "listar_documentos", params: () => ({}) },
  d4sign: { operation: "listar_cofres", params: () => ({}) },
  autentique: { operation: "listar_documentos", params: () => ({}) },
  docusign: { operation: "listar_envelopes", params: () => ({ desde: today() }) },
  pdfco: { operation: "saldo", params: () => ({}) },
  google_drive: { operation: "buscar_arquivos", params: () => ({ termo: "a" }) },
  google_calendar: { operation: "listar_eventos", params: () => ({ desde: today() }) },
  onedrive: { operation: "buscar_arquivos", params: () => ({ termo: "a" }) },
  dropbox: { operation: "buscar_arquivos", params: () => ({ termo: "a" }) },
  uspto: { operation: "buscar_patentes", params: () => ({ termo: "battery" }) },
  euipo: { operation: "buscar_marcas", params: () => ({ nome: "OATLY" }) },
  meta_ads_conta: { operation: "contas", params: () => ({}) },
  hubspot: { operation: "contatos", params: () => ({}) },
  pipedrive: { operation: "negocios", params: () => ({}) },
  brevo: { operation: "contatos", params: () => ({}) },
  asaas_conta: { operation: "saldo", params: () => ({}) },
  mercado_pago: { operation: "pagamentos", params: () => ({}) },
  stripe_conta: { operation: "saldo", params: () => ({}) },
  trello: { operation: "quadros", params: () => ({}) },
  clickup: { operation: "equipes", params: () => ({}) },
  notion: { operation: "conta", params: () => ({}) },
  esocial: { operation: "recibos_tabela", params: () => ({ evento: "S-1000" }) },
  sefaz_estaduais: { operation: "listar_notas", params: () => ({ ultimo_nsu: "0" }) },
};

/** O Serpro cobra por consulta: a prova é só o login com o certificado, que não é cobrado. */
export const isLoginOnlyTest = (key: string) => key === "ecac";

export const isCourtSystem = (key: string) => COURT_SYSTEMS.has(key);

/** Tribunais: a prova é ler um processo em que a pessoa atua. */
export const needsProcessNumber = (operations: Pick<IntegrationOperation, "key">[]) =>
  operations.some((item) => item.key === "consultar_processo");

export function connectionTest(
  key: string,
  operations: IntegrationOperation[],
): ConnectionTest | null {
  if (TESTS[key]) return TESTS[key];
  if (isLoginOnlyTest(key)) return { operation: "consultar", params: () => ({}) };
  return needsProcessNumber(operations)
    ? { operation: "consultar_processo", params: () => ({}) }
    : null;
}

export type OAuthProvider = {
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  extra?: Record<string, string>;
};

export const OAUTH_PROVIDERS: Readonly<Record<string, OAuthProvider>> = {
  // Só os arquivos criados ou abertos pelo VerasJuris: menos acesso e sem auditoria anual.
  google_drive: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/drive.file",
    extra: { access_type: "offline", prompt: "consent" },
  },
  google_calendar: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/calendar.events",
    extra: { access_type: "offline", prompt: "consent" },
  },
  onedrive: {
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "offline_access Files.ReadWrite",
  },
  dropbox: {
    authorizeUrl: "https://www.dropbox.com/oauth2/authorize",
    tokenUrl: "https://api.dropboxapi.com/oauth2/token",
    scope: "files.metadata.read files.content.read files.content.write",
    extra: { token_access_type: "offline" },
  },
};

/** Endereço que depende da conta. Só domínios do próprio fornecedor são aceitos. */
export function connectionBaseUrl(baseUrl: string, credentials: Record<string, string>): string {
  if (!baseUrl.includes("{{cred.servidor}}")) return baseUrl;
  const host = (credentials.servidor ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https:\/\//, "")
    .replace(/\/.*$/, "");
  if (!/^[a-z0-9-]+\.docusign\.net$/.test(host)) {
    throw new AppError("VALIDATION_ERROR", "Informe o servidor da conta, como na3.docusign.net.");
  }
  return baseUrl.replace("{{cred.servidor}}", host);
}

export const findCourt = (key: string) => COURT_PRESETS.find((court) => court.key === key);
