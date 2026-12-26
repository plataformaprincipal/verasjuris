import type {
  AssistedGuide,
  AssistedOutcome,
  AssistedStatus,
  LookupSource,
  PartnerArea,
  PartnerBillingMode,
} from "@verasjuris/validation";
import { hubRequest as api } from "./integration-hub";

export type AssistedSummary = {
  id: string;
  guideKey: string;
  serviceKey: string;
  title: string;
  actingAs: "self" | "representative";
  status: AssistedStatus;
  outcome: AssistedOutcome | null;
  protocolNumber: string | null;
  protocolDate: string | null;
  legalMatterId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AssistedRequest = AssistedSummary & {
  answers: Record<string, string>;
  documents: Array<{ key: string; done: boolean; documentId: string | null }>;
  receiptDocumentId: string | null;
  deadlines: Array<{
    id: string;
    label: string;
    actor: "party" | "agency";
    basis: string;
    dueOn: string;
    doneAt: string | null;
  }>;
  lawyer: {
    caseId: string;
    status: "open" | "accepted" | "closed" | "cancelled";
    sharesDocuments: boolean;
    mayFile: boolean;
    lawyer: { name: string; oabNumber: string; oabState: string; email: string } | null;
  } | null;
};

export type LookupRecord = {
  id: string;
  sourceKey: string;
  term: string;
  resultUrl: string | null;
  notes: string | null;
  documentId: string | null;
  legalMatterId: string | null;
  createdAt: string;
};

export type Partner = {
  professionalName: string;
  oabNumber: string;
  oabState: string;
  areas: PartnerArea[];
  states: string[];
  available: boolean;
  status: "pending" | "approved" | "rejected" | "suspended";
  reviewNotes: string | null;
};

export type PartnerPanel = {
  partner: Partner | null;
  billing: PartnerBillingMode;
  invitations: Array<{
    id: string;
    area: string;
    state: string;
    summary: string;
    createdAt: string;
  }>;
  cases: Array<{
    id: string;
    title: string;
    client: string;
    area: string;
    state: string;
    status: "accepted" | "closed" | "cancelled" | "open";
    acceptedAt: string | null;
    closedAt: string | null;
    feeCents: number | null;
    commissionBps: number;
    commissionCents: number | null;
  }>;
  totals: { feeCents: number; commissionCents: number };
};

export type PartnerCase = {
  id: string;
  title: string;
  guideKey: string;
  serviceKey: string;
  area: string;
  state: string;
  summary: string;
  sharesDocuments: boolean;
  mayFile: boolean;
  status: AssistedStatus;
  client: { name: string; email: string };
  protocolNumber: string | null;
  protocolDate: string | null;
  answers: Record<string, string> | null;
  documents: Array<{ id: string; title: string }>;
  deadlines: Array<Due & { id: string; label: string; doneAt: string | null }>;
};

export type PartnerProgram = {
  mode: PartnerBillingMode;
  commissionBps: number;
  monthlyCents: number;
  legalReviewer: string | null;
  legalReviewedAt: string | null;
};

export type AdminPartner = Partner & {
  userId: string;
  email: string;
  accepted: number;
  closed: number;
  feeCents: number;
  commissionCents: number;
};

export type AdminGuide = {
  guide: AssistedGuide;
  active: boolean;
  edited: boolean;
  updatedAt: string | null;
};

type One = { request: AssistedRequest };
const org = (orgId: string, path: string) => `/organizations/${orgId}/assisted${path}`;

export const assisted = {
  guides: (orgId: string) => api<{ items: AssistedGuide[] }>(org(orgId, "/guides")),
  list: (orgId: string) =>
    api<{ items: Array<AssistedSummary & { nextDueOn: string | null }> }>(org(orgId, "/requests")),
  get: (orgId: string, id: string) => api<One>(org(orgId, `/requests/${id}`)),
  create: (orgId: string, body: unknown) => api<One>(org(orgId, "/requests"), "POST", body),
  update: (orgId: string, id: string, body: unknown) =>
    api<One>(org(orgId, `/requests/${id}`), "PATCH", body),
  remove: (orgId: string, id: string) =>
    api<{ deleted: boolean }>(org(orgId, `/requests/${id}`), "DELETE"),
  file: (orgId: string, id: string, body: unknown) =>
    api<One>(org(orgId, `/requests/${id}/protocol`), "POST", body),
  requirement: (orgId: string, id: string, body: unknown) =>
    api<One>(org(orgId, `/requests/${id}/requirements`), "POST", body),
  deadlineDone: (orgId: string, id: string, deadlineId: string) =>
    api<One>(org(orgId, `/requests/${id}/deadlines/${deadlineId}/done`), "POST", {}),
  close: (orgId: string, id: string, outcome: AssistedOutcome) =>
    api<One>(org(orgId, `/requests/${id}/close`), "POST", { outcome }),
  callLawyer: (orgId: string, id: string, body: unknown) =>
    api<{ caseId: string; invited: number }>(org(orgId, `/requests/${id}/lawyer`), "POST", body),
  cancelLawyer: (orgId: string, caseId: string) =>
    api<{ cancelled: boolean }>(org(orgId, `/lawyer-cases/${caseId}/cancel`), "POST", {}),
  lookups: (orgId: string) =>
    api<{ sources: LookupSource[]; items: LookupRecord[] }>(org(orgId, "/lookups")),
  saveLookup: (orgId: string, body: unknown) =>
    api<{ id: string }>(org(orgId, "/lookups"), "POST", body),
  removeLookup: (orgId: string, id: string) =>
    api<{ deleted: boolean }>(org(orgId, `/lookups/${id}`), "DELETE"),
};

export const partner = {
  panel: () => api<PartnerPanel>("/partner"),
  save: (body: unknown) => api<{ partner: Partner }>("/partner", "PUT", body),
  case: (id: string) => api<{ case: PartnerCase }>(`/partner/cases/${id}`),
  accept: (id: string) => api<{ case: PartnerCase }>(`/partner/cases/${id}/accept`, "POST", {}),
  decline: (id: string) => api<{ declined: boolean }>(`/partner/cases/${id}/decline`, "POST", {}),
  file: (id: string, form: FormData) =>
    api<{ case: PartnerCase }>(`/partner/cases/${id}/protocol`, "POST", form),
  close: (id: string, feeCents: number) =>
    api<{ closed: boolean; commissionCents: number }>(`/partner/cases/${id}/close`, "POST", {
      feeCents,
    }),
  documentUrl: (id: string, documentId: string) =>
    `/api/v1/partner/cases/${id}/documents/${documentId}`,
};

export const assistedAdmin = {
  guides: () => api<{ items: AdminGuide[] }>("/platform/assisted/guides"),
  save: (key: string, active: boolean, guide?: AssistedGuide) =>
    api<{ item: AdminGuide }>(`/platform/assisted/guides/${key}`, "PUT", {
      active,
      ...(guide ? { guide } : {}),
    }),
  restore: (key: string) => api<{ item: AdminGuide }>(`/platform/assisted/guides/${key}`, "DELETE"),
  partners: () =>
    api<{ program: PartnerProgram; openCases: number; items: AdminPartner[] }>(
      "/platform/partners",
    ),
  review: (userId: string, body: unknown) =>
    api<{ status: string }>(`/platform/partners/${userId}/review`, "POST", body),
  saveProgram: (body: unknown) =>
    api<{ program: PartnerProgram }>("/platform/partners/program", "PUT", body),
};

export const formatDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Dias até o prazo, no fuso de Brasília. Negativo = vencido. */
export function daysUntil(iso: string): number {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);
}

type Due = { dueOn: string; actor: "party" | "agency" };

/** Prazo da pessoa vence; o do órgão é só uma previsão de resposta. */
export function dueText({ dueOn, actor }: Due): string {
  const left = daysUntil(dueOn);
  if (actor === "agency") {
    return left < 0
      ? `Passou da previsão, ${formatDate(dueOn)}. Confira no site oficial`
      : `Resposta prevista até ${formatDate(dueOn)}`;
  }
  if (left < 0) return `Venceu em ${formatDate(dueOn)}`;
  if (left === 0) return "Vence hoje";
  return left === 1 ? "Vence amanhã" : `Vence em ${left} dias, ${formatDate(dueOn)}`;
}

export function dueTone({ dueOn, actor }: Due): "error" | "warning" | "info" | "neutral" {
  const left = daysUntil(dueOn);
  if (actor === "agency") return left < 0 ? "warning" : "neutral";
  return left < 0 ? "error" : left <= 7 ? "warning" : "info";
}
