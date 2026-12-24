import { CSRF_HEADER } from "@verasjuris/security/constants";
import { api } from "./integration-hub";
import type { ApiFailure } from "./types";

export type AssistantAction = {
  id: string;
  summary: string;
  status: "proposed" | "running" | "done" | "failed" | "rejected";
  error: string | null;
  href: string | null;
  createdAt: string;
  finishedAt: string | null;
};
export type AssistantChart = {
  titulo: string;
  tipo: "barras" | "linhas";
  rotulos: string[];
  series: Array<{ nome: string; valores: number[] }>;
  unidade?: string;
};
export type AssistantQuiz = {
  titulo: string;
  questoes: Array<{
    enunciado: string;
    alternativas: string[];
    correta: number;
    explicacao: string;
  }>;
};
export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  attachments: Array<{ id: string; name: string }>;
  files: Array<{ documentId: string; name: string; format: string }>;
  charts: AssistantChart[];
  quizzes: AssistantQuiz[];
  links: Array<{ href: string; label: string }>;
  sources: Array<{ title: string; url: string }>;
  actions: AssistantAction[];
};
export type Conversation = {
  id: string;
  title: string;
  projectId: string | null;
  favorite: boolean;
  specialist: string | null;
  updatedAt: string;
};
export type Project = { id: string; name: string; instructions: string };
export type Credits = { monthly: number; monthlyLeft: number; extra: number };
export type AssistantOverview = {
  available: boolean;
  /** Especialistas contratados. */
  modules: string[];
  advancedAllowed: boolean;
  prices: Record<string, number>;
  credits: Credits;
  memory: { enabled: boolean; content: string };
  projects: Project[];
  conversations: Conversation[];
};
export type Schedule = {
  id: string;
  title: string;
  prompt: string;
  cadence: "daily" | "weekdays" | "weekly";
  hour: number;
  active: boolean;
  conversationId: string | null;
  nextRunAt: string;
  lastRunAt: string | null;
  lastError: string | null;
};
export type AgentActivity = { actions: AssistantAction[]; schedules: Schedule[] };

const base = (org: string) => `/organizations/${org}/assistant`;

export const assistant = {
  overview: (org: string) => api<AssistantOverview>(base(org)),
  messages: (org: string, id: string) =>
    api<{ items: ChatMessage[] }>(`${base(org)}/conversations/${id}/messages`),
  send: (org: string, body: Record<string, unknown>) =>
    api<{ conversationId: string; message: ChatMessage; credits: Credits }>(
      `${base(org)}/messages`,
      "POST",
      body,
    ),
  update: (org: string, id: string, body: Partial<Conversation> & { status?: string }) =>
    api<Conversation>(`${base(org)}/conversations/${id}`, "PATCH", body),
  remove: (org: string, id: string) => api(`${base(org)}/conversations/${id}`, "DELETE"),
  saveProject: (org: string, body: { name: string; instructions: string }, id?: string) =>
    api<AssistantOverview>(`${base(org)}/projects${id ? `/${id}` : ""}`, id ? "PUT" : "POST", body),
  removeProject: (org: string, id: string) =>
    api<AssistantOverview>(`${base(org)}/projects/${id}`, "DELETE"),
  saveMemory: (org: string, body: { enabled: boolean; content: string }) =>
    api<{ enabled: boolean; content: string }>(`${base(org)}/memory`, "PUT", body),
  decide: (org: string, id: string, decision: "approve" | "reject") =>
    api<AssistantAction>(`${base(org)}/actions/${id}/${decision}`, "POST", {}),
  activity: (org: string) => api<AgentActivity>(`${base(org)}/activity`),
  createSchedule: (org: string, body: Record<string, unknown>) =>
    api<AgentActivity>(`${base(org)}/schedules`, "POST", body),
  setSchedule: (org: string, id: string, action: "pause" | "resume" | "delete") =>
    api<AgentActivity>(`${base(org)}/schedules/${id}/${action}`, "POST", {}),
  feedback: (org: string, messageId: string, rating: "positive" | "negative") =>
    api(`${base(org)}/feedback`, "POST", { messageId, rating }),
  async transcribe(
    org: string,
    audio: Blob,
    seconds: number,
    language: string,
  ): Promise<{ text: string } | ApiFailure> {
    const form = new FormData();
    form.append("file", audio, "audio");
    const query = new URLSearchParams({
      seconds: String(Math.ceil(seconds)),
      language,
      key: crypto.randomUUID(),
    });
    try {
      const response = await fetch(`/api/v1${base(org)}/transcriptions?${query}`, {
        method: "POST",
        credentials: "include",
        headers: { [CSRF_HEADER]: "1" },
        body: form,
      });
      return (await response.json()) as { text: string } | ApiFailure;
    } catch {
      return { error: { code: "NETWORK_ERROR", message: "Não foi possível enviar o áudio." } };
    }
  },
};

export const downloadUrl = (org: string, documentId: string) =>
  `/api/v1/organizations/${org}/documents/${documentId}/download`;
