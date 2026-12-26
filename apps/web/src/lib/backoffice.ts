import { CSRF_HEADER } from "@verasjuris/security/constants";
import type { PlatformRoleKey } from "@verasjuris/types";
import type { BackofficeField, SectionKey, SiteSettings } from "@verasjuris/validation";
import { api } from "./integration-hub";
import type { ApiFailure } from "./types";

export type Area = {
  key: string;
  section: SectionKey;
  name: string;
  description: string;
  icon: string;
  href: string | null;
  hidden: boolean;
  builtIn: boolean;
  roles: PlatformRoleKey[];
};
export type Menu = { areas: Area[]; canWrite: boolean; canManage: boolean };
export type List = {
  id: string;
  name: string;
  fields: BackofficeField[];
  statusField: string | null;
  rules: Rule[];
  archived: boolean;
};
export type Rule = {
  id?: string;
  on: "created" | "stage" | "due";
  stage?: string;
  field?: string;
  days?: number;
  do: "notify" | "task";
  personField?: string;
  text: string;
};
export type Connection = {
  id: string;
  provider: string;
  name: string;
  listId: string | null;
  config: Record<string, string>;
  mapping: Record<string, string>;
  status: "active" | "error" | "paused";
  lastOkAt: string | null;
  lastError: string | null;
};
export type AreaPage = {
  area: Area;
  lists: List[];
  connections: Connection[];
  people: Array<{ id: string; name: string }>;
  canWrite: boolean;
  canManage: boolean;
  /** Integrações externas: só no sistema interno. */
  canConnect: boolean;
};
export type Row = {
  id: string;
  values: Record<string, string | number | boolean | undefined>;
  external: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};
export type Rows = {
  items: Row[];
  total: number;
  pageSize: number;
  sums: Array<{ key: string; value: number }>;
  stages: Array<{ value: string | null; count: number }>;
};
export type ConnectionResult = {
  message: string;
  reveal: { label: string; value: string } | null;
  page: AreaPage;
};
export type ImportResult = {
  created: number;
  rejected: Array<{ line: number; reason: string }>;
  rejectedTotal: number;
  ignored: string[];
};
export type Ads = {
  days: number;
  connections: Array<{
    id: string;
    name: string;
    provider: string;
    status: string;
    lastOkAt: string | null;
    campaigns: Array<{
      id: string;
      name: string;
      currency: string;
      spendCents: number;
      impressions: number;
      clicks: number;
      sessions: number;
      conversions: number;
      valueCents: number;
    }>;
  }>;
};
export type Campaigns = { items: Array<{ id: string; name: string; active: boolean }> };

const root = "/platform/backoffice";
const gone = "?confirm=1";
export type RowQuery = { q?: string; status?: string; archived?: boolean; offset?: number };

export const backoffice = {
  menu: () => api<Menu>(root),
  order: (keys: string[]) => api<Menu>(`${root}/menu`, "PUT", { keys }),
  createArea: (body: unknown) => api<Menu & { key: string }>(`${root}/areas`, "POST", body),
  updateArea: (key: string, body: unknown) => api<Menu>(`${root}/areas/${key}`, "PATCH", body),
  deleteArea: (key: string) => api<Menu>(`${root}/areas/${key}${gone}`, "DELETE"),
  area: (key: string) => api<AreaPage>(`${root}/areas/${key}`),
  createList: (area: string, body: unknown) =>
    api<AreaPage & { id: string }>(`${root}/areas/${area}/lists`, "POST", body),
  updateList: (id: string, body: unknown) => api<AreaPage>(`${root}/lists/${id}`, "PATCH", body),
  deleteList: (id: string) => api<AreaPage>(`${root}/lists/${id}${gone}`, "DELETE"),
  rows: (list: string, query: RowQuery) => {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (query.status) params.set("status", query.status);
    if (query.archived) params.set("archived", "1");
    if (query.offset) params.set("offset", String(query.offset));
    return api<Rows>(`${root}/lists/${list}/records?${params}`);
  },
  createRow: (list: string, values: unknown) =>
    api<Row>(`${root}/lists/${list}/records`, "POST", { values }),
  updateRow: (id: string, body: unknown) => api<Row>(`${root}/records/${id}`, "PATCH", body),
  deleteRow: (id: string) => api<{ deleted: boolean }>(`${root}/records/${id}${gone}`, "DELETE"),
  exportUrl: (list: string) => `/api/v1${root}/lists/${list}/export`,
  async import(list: string, file: File): Promise<ImportResult | ApiFailure> {
    const form = new FormData();
    form.append("file", file);
    try {
      const response = await fetch(`/api/v1${root}/lists/${list}/import`, {
        method: "POST",
        credentials: "include",
        headers: { [CSRF_HEADER]: "1" },
        body: form,
      });
      return (await response.json()) as ImportResult | ApiFailure;
    } catch {
      return { error: { code: "NETWORK_ERROR", message: "O arquivo não foi enviado." } };
    }
  },
  connect: (area: string, body: unknown) =>
    api<ConnectionResult>(`${root}/areas/${area}/connections`, "POST", body),
  updateConnection: (id: string, body: unknown) =>
    api<ConnectionResult>(`${root}/connections/${id}`, "PATCH", body),
  sync: (id: string) => api<ConnectionResult>(`${root}/connections/${id}/sync`, "POST"),
  renewAddress: (id: string) => api<ConnectionResult>(`${root}/connections/${id}/address`, "POST"),
  disconnect: (id: string) => api<AreaPage>(`${root}/connections/${id}${gone}`, "DELETE"),
  ads: (area: string, days: number) => api<Ads>(`${root}/areas/${area}/ads?days=${days}`),
  campaigns: (id: string) => api<Campaigns>(`${root}/connections/${id}/campaigns`),
  switchCampaign: (id: string, campaign: string, action: "pause" | "activate") =>
    api<Campaigns>(`${root}/connections/${id}/campaigns/${campaign}`, "POST", {
      action,
      confirm: true,
    }),
};

export type UserDetail = {
  id: string;
  email: string;
  displayName: string | null;
  status: string;
  organizations: Array<{ id: string; name: string; status: string }>;
  openSessions: number;
  isMe: boolean;
};
export type OrgDetail = {
  id: string;
  name: string;
  status: string;
  members: Array<{ id: string; email: string; name: string | null; status: string }>;
};
export type Invites = {
  items: Array<{
    id: string;
    email: string;
    roleKey: PlatformRoleKey;
    expiresAt: string;
    expired: boolean;
  }>;
};
export type Posts = {
  items: Array<{ id: string; author: string; body: string; removed: boolean; createdAt: string }>;
};

export const people = {
  user: (id: string) => api<UserDetail>(`/platform/users/${id}`),
  renameUser: (id: string, displayName: string) =>
    api<UserDetail>(`/platform/users/${id}`, "PATCH", { displayName }),
  endSessions: (id: string) => api(`/platform/users/${id}/end-sessions`, "POST"),
  reset: (id: string) => api(`/platform/users/${id}/reset`, "POST"),
  org: (id: string) => api<OrgDetail>(`/platform/organizations/${id}`),
  renameOrg: (id: string, name: string) =>
    api<OrgDetail>(`/platform/organizations/${id}`, "PATCH", { name }),
  orgStatus: (id: string, status: string, reason: string) =>
    api(`/platform/organizations/${id}/status`, "PATCH", { status, reason }),
  staff: (id: string, body: unknown) => api(`/platform/staff/${id}`, "PATCH", body),
  invites: () => api<Invites>("/platform/staff/invites"),
  invite: (email: string, roleKey: string) =>
    api<{ emailDelivery: string }>("/platform/staff/invites", "POST", { email, roleKey }),
  revokeInvite: (id: string) => api<Invites>(`/platform/staff/invites/${id}`, "DELETE"),
  posts: (q: string) => api<Posts>(`/platform/social/posts?q=${encodeURIComponent(q)}`),
  moderate: (id: string, action: "remove" | "restore", reason: string) =>
    api<Posts>(`/platform/social/posts/${id}`, "POST", { action, reason }),
};

export const siteAdmin = {
  get: () => api<{ site: SiteSettings }>("/platform/site"),
  save: (site: SiteSettings) => api<{ site: SiteSettings }>("/platform/site", "PUT", site),
};
