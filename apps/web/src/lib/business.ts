import type { API_EVENTS, API_SCOPES, ImportKind } from "@verasjuris/validation";
import { CSRF_HEADER } from "@verasjuris/security/constants";
import { api } from "./integration-hub";
import type { ApiFailure } from "./types";

/* ─── Serviços ─── */
export type Session = {
  id: string;
  status: "requested" | "confirmed" | "done" | "cancelled";
  options: string[];
  note: string | null;
  startsAt: string | null;
  durationMinutes: number;
  meetingUrl: string | null;
};
export type Job = {
  id: string;
  sku: string;
  title: string;
  status: "open" | "delivered" | "accepted" | "cancelled";
  steps: Array<{ key: string; label: string; doneAt: string | null }>;
  sessionsLeft: number;
  sessions: Session[];
  importRows: number;
  threadId: string | null;
  dueAt: string | null;
  deliveryNote: string | null;
  deliveredAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
};
export type AdminJob = Job & {
  organizationId: string;
  organization: string;
  email: string | null;
  late: boolean;
};
export type UsageReport = {
  days: number;
  limits: Array<{ key: string; label: string; used: number; limit: number | null }>;
  created: Record<string, number>;
  ai: { calls: number; people: number };
};
type Jobs = { items: Job[] };
type AdminJobs = { items: AdminJob[] };

const org = (orgId: string, path: string) => `/organizations/${orgId}${path}`;
export const services = {
  list: (orgId: string) => api<Jobs>(org(orgId, "/services")),
  ask: (orgId: string, id: string, body: unknown) =>
    api<Jobs>(org(orgId, `/services/${id}/sessions`), "POST", body),
  cancel: (orgId: string, id: string, session: string) =>
    api<Jobs>(org(orgId, `/services/${id}/sessions/${session}/cancel`), "POST", {}),
  decide: (orgId: string, id: string, body: unknown) =>
    api<Jobs>(org(orgId, `/services/${id}/decision`), "POST", body),
  report: (orgId: string, id: string) => api<UsageReport>(org(orgId, `/services/${id}/report`)),
};
export const servicesAdmin = {
  list: () => api<AdminJobs>("/platform/services"),
  update: (id: string, body: unknown) => api<AdminJobs>(`/platform/services/${id}`, "PATCH", body),
  confirm: (id: string, session: string, body: unknown) =>
    api<AdminJobs>(`/platform/services/${id}/sessions/${session}/confirm`, "POST", body),
  close: (id: string, session: string, done: boolean) =>
    api<AdminJobs>(`/platform/services/${id}/sessions/${session}/close`, "POST", { done }),
  deliver: (id: string, note: string) =>
    api<AdminJobs>(`/platform/services/${id}/deliver`, "POST", { note }),
  report: (id: string) => api<UsageReport>(`/platform/services/${id}/report`),
};

/* ─── Importação: o mesmo caminho para o cliente e para a equipe ─── */
export type Import = {
  id: string;
  kind: ImportKind;
  fileName: string;
  status: "preview" | "done" | "undone";
  total: number;
  ready: number;
  problems: Array<{ line: number; message: string }>;
  problemCount: number;
  sample: Array<Record<string, string>>;
  createdAt: string;
  canUndo: boolean;
};
export const importBase = (jobId: string, orgId: string | null) =>
  orgId ? org(orgId, `/services/${jobId}/imports`) : `/platform/services/${jobId}/imports`;
export const imports = {
  list: (base: string) => api<{ items: Import[] }>(base),
  confirm: (base: string, id: string) => api<Import>(`${base}/${id}/confirm`, "POST", {}),
  undo: (base: string, id: string) => api<{ items: Import[] }>(`${base}/${id}/undo`, "POST", {}),
  discard: (base: string, id: string) => api<{ items: Import[] }>(`${base}/${id}`, "DELETE"),
  async send(base: string, kind: ImportKind, file: File): Promise<Import | ApiFailure> {
    const form = new FormData();
    form.append("file", file);
    try {
      const response = await fetch(`/api/v1${base}?kind=${kind}`, {
        method: "POST",
        headers: { [CSRF_HEADER]: "1" },
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as Import & ApiFailure;
      return response.ok
        ? data
        : { error: data.error ?? { code: "ERROR", message: "Não foi possível ler o arquivo." } };
    } catch {
      return { error: { code: "NETWORK_ERROR", message: "O arquivo não chegou. Tente de novo." } };
    }
  },
};

/* ─── API ─── */
export type ApiAccess = {
  plan: {
    active: boolean;
    limit: number | null;
    used: number;
    perMinute: number;
    webhooks: boolean;
  };
  days: Array<{ day: string; calls: number }>;
  keys: Array<{
    id: string;
    name: string;
    hint: string;
    scopes: Array<keyof typeof API_SCOPES>;
    createdAt: string;
    lastUsedAt: string | null;
  }>;
  webhooks: Array<{
    id: string;
    url: string;
    events: Array<keyof typeof API_EVENTS>;
    active: boolean;
    failures: number;
    lastDeliveryAt: string | null;
  }>;
};
export type Delivery = {
  id: string;
  event: keyof typeof API_EVENTS;
  status: "pending" | "sent" | "failed";
  attempts: number;
  responseStatus: number | null;
  createdAt: string;
};
export const apiAccess = {
  get: (orgId: string) => api<ApiAccess>(org(orgId, "/api-access")),
  createKey: (orgId: string, body: unknown) =>
    api<ApiAccess & { key: string }>(org(orgId, "/api-access/keys"), "POST", body),
  revoke: (orgId: string, id: string) =>
    api<ApiAccess>(org(orgId, `/api-access/keys/${id}`), "DELETE"),
  createWebhook: (orgId: string, body: unknown) =>
    api<ApiAccess & { secret: string }>(org(orgId, "/api-access/webhooks"), "POST", body),
  webhook: (orgId: string, id: string, action: "pause" | "resume" | "delete") =>
    api<ApiAccess>(org(orgId, `/api-access/webhooks/${id}/${action}`), "POST", {}),
  deliveries: (orgId: string, id: string) =>
    api<{ items: Delivery[] }>(org(orgId, `/api-access/webhooks/${id}/deliveries`)),
};

/* ─── Empresa: marca, login e ambiente ─── */
export type DnsRecord = { type: string; name: string; value: string };
export type BrandSettings = {
  allowed: boolean;
  monthly: boolean;
  live: boolean;
  name: string;
  color: string;
  logo: string | null;
  supportEmail: string;
  domain: { name: string; status: string; records: DnsRecord[] } | null;
};
export type SsoSettings = {
  allowed: boolean;
  enabled: boolean;
  issuer: string;
  clientId: string;
  hasSecret: boolean;
  autoProvision: boolean;
  required: boolean;
  lastSuccessAt: string | null;
  redirectUri: string;
  domains: Array<{ id: string; domain: string; verified: boolean; record: DnsRecord }>;
  scim: { url: string; active: boolean; lastUsedAt: string | null };
};
export type Environment = {
  id: string;
  url: string;
  region: string | null;
  status: "pending" | "online" | "offline";
  lastCheckAt: string | null;
  lastOnlineAt: string | null;
};
export type AdminEnvironment = Environment & { organization: string; lastError: string | null };
export type AdminBrand = {
  organizationId: string;
  organization: string;
  name: string | null;
  domain: string | null;
  status: string | null;
  monthly: boolean;
};
export type UrgentReport = {
  days: number;
  total: number;
  onTime: number;
  averageMinutes: number | null;
};
export const corporate = {
  brand: (orgId: string) => api<BrandSettings>(org(orgId, "/enterprise/branding")),
  saveBrand: (orgId: string, body: unknown) =>
    api<BrandSettings>(org(orgId, "/enterprise/branding"), "PUT", body),
  checkBrand: (orgId: string) =>
    api<BrandSettings>(org(orgId, "/enterprise/branding/check"), "POST", {}),
  sso: (orgId: string) => api<SsoSettings>(org(orgId, "/enterprise/sso")),
  saveSso: (orgId: string, body: unknown) =>
    api<SsoSettings>(org(orgId, "/enterprise/sso"), "PUT", body),
  addDomain: (orgId: string, domain: string) =>
    api<SsoSettings>(org(orgId, "/enterprise/sso/domains"), "POST", { domain }),
  verifyDomain: (orgId: string, id: string) =>
    api<SsoSettings>(org(orgId, `/enterprise/sso/domains/${id}/verify`), "POST", {}),
  removeDomain: (orgId: string, id: string) =>
    api<SsoSettings>(org(orgId, `/enterprise/sso/domains/${id}`), "DELETE"),
  scimKey: (orgId: string) =>
    api<SsoSettings & { token: string }>(org(orgId, "/enterprise/scim/key"), "POST", {}),
  dropScimKey: (orgId: string) => api<SsoSettings>(org(orgId, "/enterprise/scim/key"), "DELETE"),
  environments: (orgId: string) =>
    api<{ items: Environment[] }>(org(orgId, "/enterprise/environments")),
  urgent: (orgId: string) => api<UrgentReport>(org(orgId, "/critical-support")),
};
export const corporateAdmin = {
  brands: () => api<{ items: AdminBrand[] }>("/platform/brands"),
  checkBrand: (orgId: string) =>
    api<{ items: AdminBrand[] }>(`/platform/brands/${orgId}/check`, "POST", {}),
  environments: () => api<{ items: AdminEnvironment[] }>("/platform/environments"),
  addEnvironment: (body: unknown) =>
    api<{ items: AdminEnvironment[] }>("/platform/environments", "POST", body),
  environment: (id: string, action: "check" | "stop") =>
    api<{ items: AdminEnvironment[] }>(`/platform/environments/${id}/${action}`, "POST", {}),
};
