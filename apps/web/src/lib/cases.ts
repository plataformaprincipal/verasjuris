import type { KitKey, OrganizedStory } from "@verasjuris/validation";
import { api } from "./integration-hub";

export type StorySummary = {
  id: string;
  title: string;
  areaKey: string | null;
  area: string | null;
  status: "draft" | "organized" | "confirmed" | "sent";
  kitKey: KitKey | null;
  sent: boolean;
  updatedAt: string;
};
export type StoryDocument = { label: string; done: boolean; documentId: string | null };
export type Story = StorySummary & {
  caseKey: string | null;
  urgent: string | null;
  text: string;
  organized: OrganizedStory | null;
  by: "ai" | "rules" | null;
  answers: Record<string, string>;
  documents: StoryDocument[];
  amountCents: number | null;
  amountSince: string | null;
  kit: string | null;
  kitOpen: boolean;
  kitLeft: number;
  kitsReady: KitKey[];
  request: { status: string; routingStatus: string | null } | null;
};
type One = { story: Story };

const base = (org: string, path = "") => `/organizations/${org}/case-stories${path}`;
export const cases = {
  list: (org: string) => api<{ items: StorySummary[] }>(base(org)),
  get: (org: string, id: string) => api<One>(base(org, `/${id}`)),
  create: (org: string, body: { text: string; areaKey?: string; caseKey?: string }) =>
    api<One>(base(org), "POST", body),
  organize: (org: string, id: string) => api<One>(base(org, `/${id}/organize`), "POST", {}),
  update: (org: string, id: string, body: Record<string, unknown>) =>
    api<One>(base(org, `/${id}`), "PATCH", body),
  remove: (org: string, id: string) => api<{ deleted: boolean }>(base(org, `/${id}`), "DELETE"),
  openKit: (org: string, id: string, kitKey: KitKey) =>
    api<One>(base(org, `/${id}/kit`), "POST", { kitKey }),
  rewriteKit: (org: string, id: string) => api<One>(base(org, `/${id}/kit/rewrite`), "POST", {}),
  kitUrl: (org: string, id: string, format: "docx" | "pdf") =>
    `/api/v1${base(org, `/${id}/kit/${format}`)}`,
  send: (org: string, id: string, body: Record<string, unknown>) =>
    api<One>(base(org, `/${id}/send`), "POST", body),
};

export const STORY_STATUS: Record<StorySummary["status"], [text: string, tone: string]> = {
  draft: ["Rascunho", "neutral"],
  organized: ["Falta conferir", "warning"],
  confirmed: ["Conferido", "info"],
  sent: ["Enviado a advogado", "success"],
};
