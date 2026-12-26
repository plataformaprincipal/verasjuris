import { CSRF_HEADER } from "@verasjuris/security/constants";
import type {
  IntegrationAccessMode,
  IntegrationAuthConfig,
  IntegrationCategory,
  IntegrationConnectorStatus,
  IntegrationCredentialField,
  IntegrationCredentialScope,
  FilingPurpose,
  IntegrationExecutionStatus,
  IntegrationFilingKind,
  IntegrationFilingStatus,
  IntegrationModule,
  IntegrationOperation,
  IntegrationOperationParam,
  IntegrationProtocol,
  IntegrationRequestStatus,
} from "@verasjuris/types";
import { isApiFailure } from "./crm";
import type { ApiFailure } from "./types";

export { isApiFailure };

export type HubOperation = {
  key: string;
  name: string;
  description: string | null;
  mutating: boolean;
  params: IntegrationOperationParam[];
  available: boolean;
};

export type HubConnector = {
  key: string;
  name: string;
  category: IntegrationCategory;
  modules: IntegrationModule[];
  purpose: string;
  accessMode: IntegrationAccessMode;
  status: IntegrationConnectorStatus;
  officialUrl: string | null;
  nativePath: string | null;
  limitations: string | null;
  custom: boolean;
  callable: boolean;
  selfService: boolean;
  connectionStatus: "pending" | "active" | "failed" | null;
  fallbackMode: "assisted" | "lookup" | null;
  down: boolean;
  lastWorkedAt: string | null;
  creditsPerCall: number;
  priceCents: number;
  monthlyLimitOrg: number | null;
  monthlyLimitUser: number | null;
  credential: {
    required: boolean;
    fields: IntegrationCredentialField[];
    connected: boolean;
    filledFields: string[];
  } | null;
  operations: HubOperation[];
};

export type HubConnection = {
  connectorKey: string;
  connectorName: string;
  category: IntegrationCategory;
  status: "pending" | "active" | "failed";
  accountLabel: string | null;
  lastTestedAt: string | null;
  lastTestMessage: string | null;
  lastUsedAt: string | null;
  allowedUserIds: string[] | null;
  usesCertificate: boolean;
  needsProcessNumber: boolean;
};

export type HubConnectable = {
  key: string;
  name: string;
  category: IntegrationCategory;
  purpose: string;
  limitations: string | null;
  officialUrl: string | null;
  fields: IntegrationCredentialField[];
  needsProcessNumber: boolean;
  acceptsCertificate: boolean;
  oauth: { ready: boolean } | null;
};

export type HubCertificate = {
  id: string;
  holderName: string;
  holderDocument: string | null;
  issuer: string;
  validTo: string;
  daysLeft: number;
  own: boolean;
  allowedUserIds: string[];
  lastUsedAt: string | null;
};

export type HubConnectResult = { connection: HubConnection; ok: boolean; message: string };

export type HubExecution = {
  id: string;
  operationKey: string;
  mode: "live" | "test";
  status: IntegrationExecutionStatus;
  httpStatus: number | null;
  latencyMs: number | null;
  errorCode: string | null;
  message: string | null;
  credits: number;
  priceCents: number;
  startedAt: string;
  finishedAt: string | null;
};

export type HubExecutionRow = HubExecution & {
  connectorKey: string;
  connectorName: string;
  output?: Record<string, unknown> | null;
  organizationName?: string | null;
};

export type HubResult = {
  execution: HubExecution;
  output: Record<string, unknown> | null;
  data: unknown;
  replayed: boolean;
  cached: boolean;
  fetchedAt?: string;
};

export type HubRequest = {
  id: string;
  systemName: string;
  purpose: string;
  protocol: string;
  baseUrl: string | null;
  docsUrl: string | null;
  authDescription: string | null;
  desiredOperations: string | null;
  handlesPersonalData: boolean;
  expectedMonthlyCalls: number | null;
  status: IntegrationRequestStatus;
  dueAt: string | null;
  overdue: boolean;
  history: Array<{ at: string; by: "admin" | "user"; event: string; notes: string }>;
  createdAt: string;
  organizationName?: string;
};

export type HubWebhook = {
  id: string;
  connectorName: string;
  signed: boolean;
  active: boolean;
  lastReceivedAt: string | null;
  createdAt: string;
};

export type HubAdminConnector = {
  id: string;
  key: string;
  name: string;
  source: "catalog" | "custom";
  ownerOrganizationId: string | null;
  category: IntegrationCategory;
  modules: IntegrationModule[];
  purpose: string;
  accessMode: IntegrationAccessMode;
  protocol: IntegrationProtocol;
  status: IntegrationConnectorStatus;
  officialUrl: string | null;
  docsUrl: string | null;
  baseUrl: string | null;
  nativePath: string | null;
  auth: IntegrationAuthConfig;
  credentialScope: IntegrationCredentialScope;
  operations: IntegrationOperation[];
  limitations: string | null;
  creditsPerCall: number;
  costCents: number;
  priceCents: number;
  marginCents: number;
  cacheTtlSeconds: number;
  timeoutMs: number;
  monthlyLimitOrg: number | null;
  monthlyLimitUser: number | null;
  planLimits: Record<string, number>;
  operationTests: Record<string, string>;
  hasPlatformCredential: boolean;
  missing: string[];
  homologatedAt: string | null;
  statusNotes: string | null;
  down?: boolean;
  lastWorkedAt?: string | null;
  updatedAt: string;
};

export type HubTestResult = {
  status: "succeeded" | "failed" | "uncertain";
  httpStatus: number | null;
  errorCode: string | null;
  message: string | null;
  latencyMs: number;
  output: Record<string, unknown> | null;
  preview: string | null;
};

export type HubUsage = {
  totals: Array<{
    key: string;
    name: string;
    calls: number;
    cached: number;
    failed: number;
    uncertain: number;
    credits: number;
    costCents: number;
    priceCents: number;
  }>;
  health: Array<{
    key: string;
    name: string;
    calls: number;
    succeeded: number;
    medianMs: number | null;
    lastSuccessAt: string | null;
    lastFailureAt: string | null;
    organizations: number;
  }>;
  recent: HubExecutionRow[];
};

export type HubCourt = {
  key: string;
  name: string;
  baseUrl: string;
  evidence: "published" | "pattern";
  source: string;
  access: string;
  queryOnly: boolean;
  status: string | null;
};

export type HubFilingEvent = {
  id: string;
  at: string;
  by: string | null;
  label: string;
  result: string | null;
};

export type HubFiling = {
  id: string;
  kind: IntegrationFilingKind;
  purpose: FilingPurpose;
  status: IntegrationFilingStatus;
  title: string;
  connectorName: string;
  processNumber: string | null;
  attachments: number;
  message: string | null;
  protocol: string | null;
  protocolledAt: string | null;
  hasReceipt: boolean;
  authorization: {
    name: string;
    oab: string;
    signature: "a1" | "pre_signed";
    certificate: string | null;
  } | null;
  authorizedAt: string | null;
  movements: Array<{ at: string | null; description: string }>;
  lastTrackedAt: string | null;
  createdAt: string;
};

export type HubImportResult = {
  status: "processed" | "needs_ocr" | "unreadable";
  kind: { key: string; label: string; confidence: "high" | "medium" } | null;
  matchesSource: boolean | null;
  pageCount: number | null;
  fields: {
    cpfs: string[];
    cnpjs: string[];
    processNumbers: string[];
    dates: string[];
    amountsCents: number[];
    issuedAt: string | null;
    validationCode: string | null;
  };
  employment: Array<{
    employer: string;
    cnpj: string | null;
    start: string;
    end: string | null;
    // Ausentes em importações antigas.
    affiliation?: string | null;
    earnings?: Array<{
      competence: string;
      remunerationCents: number | null;
      contributionCents: number | null;
    }>;
  }>;
  highlights?: Array<{ label: string; amountCents: number | null; text: string | null }>;
  warnings: string[];
};

export type HubImport = {
  id: string;
  documentId: string;
  title?: string;
  createdAt: string;
  result: HubImportResult | null;
  link?: {
    linked: HubLinkTarget | null;
    candidates: HubLinkTarget[];
  };
};

export type HubLinkTarget = { type: "judicial_process" | "client"; id: string; label: string };

export type HubHomologationReport = {
  items: Array<{
    key: string;
    name: string;
    result: "activated" | "already_active" | "failed" | "needs_credential";
    detail: string;
  }>;
};

export const formatProcessNumber = (value: string) =>
  value.length === 20
    ? value.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, "$1-$2.$3.$4.$5.$6")
    : value;

export const formatDay = (iso: string) => iso.split("-").reverse().join("/");

/** Lê um arquivo local como Base64, sem o prefixo do data URL. */
export function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(file);
  });
}

export { api as hubRequest };

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T | ApiFailure> {
  let response: Response;
  const form = body instanceof FormData;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "include",
      cache: "no-store",
      headers: {
        [CSRF_HEADER]: "1",
        ...(body === undefined || form ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
    });
  } catch {
    return {
      error: { code: "NETWORK_ERROR", message: "Não foi possível falar com o VerasJuris." },
    };
  }
  const parsed = (await response.json().catch(() => ({}))) as T & ApiFailure;
  if (response.ok) return parsed;
  return {
    error: {
      code: parsed.error?.code ?? "INTERNAL_ERROR",
      message: parsed.error?.message ?? "Não foi possível concluir.",
      details: parsed.error?.details,
    },
  };
}

export function hubError(failure: ApiFailure): string {
  const details = failure.error?.details?.filter((d) => !d.path.startsWith("confirm")) ?? [];
  return details.length > 1
    ? details.map((d) => d.message).join(" ")
    : (failure.error?.message ?? "Não foi possível concluir.");
}

export type HubConfirmation = {
  credits: number;
  priceCents: number;
  externalEffect: boolean;
  repeat: boolean;
};

/** Lê a cotação devolvida quando a operação exige confirmação prévia. */
export function readConfirmation(failure: ApiFailure): HubConfirmation | null {
  const details = failure.error?.details ?? [];
  const value = (name: string) => details.find((d) => d.path === `confirm.${name}`)?.message;
  if (value("credits") === undefined) return null;
  return {
    credits: Number(value("credits")),
    priceCents: Number(value("priceCents")),
    externalEffect: value("externalEffect") === "true",
    repeat: false,
  };
}

export const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

export function matchesSearch(
  item: { name: string; purpose: string; key: string },
  search: string,
): boolean {
  const plain = (text: string) =>
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();
  return plain(`${item.name} ${item.purpose} ${item.key}`).includes(plain(search.trim()));
}

const org = (orgId: string, path: string) => `/organizations/${orgId}/integration-hub${path}`;
const root = (path: string) => `/platform/integration-hub${path}`;

export const hub = {
  connectors: (orgId: string) =>
    api<{ liveCalls: boolean; creditBalance: number; items: HubConnector[] }>(
      org(orgId, "/connectors"),
    ),
  execute: (orgId: string, key: string, operation: string, body: unknown) =>
    api<HubResult>(org(orgId, `/connectors/${key}/operations/${operation}/execute`), "POST", body),
  connections: (orgId: string) =>
    api<{
      connections: HubConnection[];
      available: HubConnectable[];
      certificates: HubCertificate[];
    }>(org(orgId, "/connections")),
  connect: (orgId: string, key: string, body: unknown) =>
    api<HubConnectResult>(org(orgId, `/connections/${key}`), "POST", body),
  retest: (orgId: string, key: string, processNumber?: string) =>
    api<HubConnectResult>(org(orgId, `/connections/${key}/test`), "POST", {
      ...(processNumber ? { processNumber } : {}),
    }),
  connectionAccess: (orgId: string, key: string, allowedUserIds: string[] | null) =>
    api<{ connection: HubConnection }>(org(orgId, `/connections/${key}/access`), "PUT", {
      allowedUserIds,
    }),
  startOAuth: (orgId: string, key: string) =>
    api<{ url: string }>(org(orgId, `/connections/${key}/oauth`), "POST", {}),
  completeOAuth: (body: { state: string; code: string }) =>
    api<HubConnectResult>("/integration-hub/oauth/complete", "POST", body),
  saveCertificate: (orgId: string, body: unknown) =>
    api<{ certificate: HubCertificate }>(org(orgId, "/certificates"), "POST", body),
  certificateAccess: (orgId: string, id: string, allowedUserIds: string[]) =>
    api<{ certificate: HubCertificate }>(org(orgId, `/certificates/${id}/access`), "PUT", {
      allowedUserIds,
    }),
  removeCertificate: (orgId: string, id: string) =>
    api<{ removed: boolean }>(org(orgId, `/certificates/${id}`), "DELETE"),
  saveCredentials: (orgId: string, key: string, credentials: Record<string, string>) =>
    api<{ connected: boolean }>(org(orgId, `/connectors/${key}/credentials`), "PUT", {
      credentials,
    }),
  removeCredentials: (orgId: string, key: string) =>
    api<{ connected: boolean }>(org(orgId, `/connectors/${key}/credentials`), "DELETE"),
  imports: (orgId: string, key: string) =>
    api<{ items: HubImport[] }>(org(orgId, `/connectors/${key}/imports`)),
  importDocument: (orgId: string, key: string, documentId: string) =>
    api<{ import: HubImport }>(org(orgId, `/connectors/${key}/imports`), "POST", { documentId }),
  filings: (orgId: string) =>
    api<{ lawyer: { name: string; oab: string } | null; items: HubFiling[] }>(
      org(orgId, "/filings"),
    ),
  createFiling: (orgId: string, body: unknown) =>
    api<{ filing: HubFiling }>(org(orgId, "/filings"), "POST", body),
  sendFiling: (orgId: string, id: string, body: unknown) =>
    api<{ filing: HubFiling }>(org(orgId, `/filings/${id}/send`), "POST", body),
  trackFiling: (orgId: string, id: string, body: unknown) =>
    api<{ filing: HubFiling }>(org(orgId, `/filings/${id}/track`), "POST", body),
  resolveFiling: (orgId: string, id: string, body: unknown) =>
    api<{ filing: HubFiling }>(org(orgId, `/filings/${id}/resolve`), "POST", body),
  filingHistory: (orgId: string, id: string) =>
    api<{ items: HubFilingEvent[] }>(org(orgId, `/filings/${id}/history`)),
  deleteFiling: (orgId: string, id: string) =>
    api<{ deleted: boolean }>(org(orgId, `/filings/${id}`), "DELETE"),
  receiptUrl: (orgId: string, id: string) => `/api/v1${org(orgId, `/filings/${id}/receipt`)}`,
  executions: (orgId: string) => api<{ items: HubExecutionRow[] }>(org(orgId, "/executions")),
  requests: (orgId: string) => api<{ items: HubRequest[] }>(org(orgId, "/requests")),
  createRequest: (orgId: string, body: unknown) =>
    api<{ request: HubRequest }>(org(orgId, "/requests"), "POST", body),
  replyRequest: (orgId: string, id: string, message: string) =>
    api<{ request: HubRequest }>(org(orgId, `/requests/${id}/reply`), "POST", { message }),
  cancelRequest: (orgId: string, id: string) =>
    api<{ request: HubRequest }>(org(orgId, `/requests/${id}/cancel`), "POST", {}),
  webhooks: (orgId: string) => api<{ items: HubWebhook[] }>(org(orgId, "/webhooks")),
  createWebhook: (orgId: string, key: string, body: unknown) =>
    api<{ webhook: { id: string }; path: string }>(
      org(orgId, `/connectors/${key}/webhooks`),
      "POST",
      body,
    ),
  deactivateWebhook: (orgId: string, id: string) =>
    api<{ active: boolean }>(org(orgId, `/webhooks/${id}/deactivate`), "POST", {}),
};

type One = { connector: HubAdminConnector };
export const hubAdmin = {
  connectors: () =>
    api<{ liveCalls: boolean; encryptionReady: boolean; items: HubAdminConnector[] }>(
      root("/connectors"),
    ),
  create: (body: unknown) => api<One>(root("/connectors"), "POST", body),
  update: (key: string, body: unknown) => api<One>(root(`/connectors/${key}`), "PATCH", body),
  duplicate: (key: string, body: unknown) =>
    api<One>(root(`/connectors/${key}/duplicate`), "POST", body),
  restore: (key: string) => api<One>(root(`/connectors/${key}/restore-definition`), "POST", {}),
  transition: (key: string, action: string, notes: string, attestedOperations: string[] = []) =>
    api<One>(root(`/connectors/${key}/transition`), "POST", {
      action,
      notes,
      attestedOperations,
    }),
  saveCredentials: (key: string, credentials: Record<string, string>) =>
    api<One>(root(`/connectors/${key}/credentials`), "PUT", { credentials }),
  removeCredentials: (key: string) => api<One>(root(`/connectors/${key}/credentials`), "DELETE"),
  test: (key: string, operation: string, body: unknown) =>
    api<HubTestResult>(root(`/connectors/${key}/operations/${operation}/test`), "POST", body),
  courts: () => api<{ items: HubCourt[] }>(root("/courts")),
  addCourt: (court: string) => api<One>(root("/courts"), "POST", { court }),
  homologatePublic: () => api<HubHomologationReport>(root("/homologate-public"), "POST", {}),
  homologateNative: () => api<HubHomologationReport>(root("/homologate-native"), "POST", {}),
  saveOAuthApp: (key: string, clientId: string, clientSecret: string) =>
    api<{ ready: boolean; redirectUri: string }>(root(`/connectors/${key}/oauth-app`), "PUT", {
      clientId,
      clientSecret,
    }),
  usage: () => api<HubUsage>(root("/usage")),
  requests: () => api<{ items: HubRequest[] }>(root("/requests")),
  review: (id: string, body: unknown) =>
    api<{ request: HubRequest }>(root(`/requests/${id}/review`), "POST", body),
};
