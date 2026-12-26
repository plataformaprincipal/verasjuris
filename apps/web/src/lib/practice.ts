import type { FlowStep, ListenMode } from "@verasjuris/validation";
import { api } from "./integration-hub";

export type PracticeSummary = {
  id: string;
  title: string;
  status: string;
  mode: string | null;
  seconds: number;
  sources: number;
  createdAt: string;
};
export type CustomPiece = {
  id: string;
  key: string;
  name: string;
  area: string;
  documentType: string;
  prompt: string;
};
export type PieceDesk = { prompts: Record<string, string>; mine: CustomPiece[] };
export type PracticePanel = {
  open: boolean;
  flows: PracticeSummary[];
  radar: Array<{ id: string; terms: string | null; area: string | null }>;
};
export type Flow = PracticeSummary & { steps: FlowStep[] };
export type Judge = PracticeSummary & {
  judge: string;
  court: string;
  subject: string;
  searched: number;
  minimum: number;
  paid: boolean;
  markdown: string | null;
};
export type Listen = PracticeSummary & {
  mode: ListenMode;
  context: string;
  lines: Array<{ at: number; text: string; by: "voz" | "nota" }>;
  tips: Array<{ at: number; items: string[] }>;
  strategy: string | null;
};
export type ListenPanel = {
  items: PracticeSummary[];
  minutes: { limit: number; used: number };
  once: boolean;
  sessionMinutes: number;
};

const base = (org: string, path = "") => `/organizations/${org}/practice${path}`;
const remove = (org: string, path: string) => api<{ deleted: boolean }>(base(org, path), "DELETE");

export const practice = {
  panel: (org: string) => api<PracticePanel>(base(org)),
  addRadar: (org: string, body: unknown) => api<PracticePanel>(base(org, "/radar"), "POST", body),
  removeRadar: (org: string, id: string) => api<PracticePanel>(base(org, `/radar/${id}`), "DELETE"),

  judges: (org: string) =>
    api<{ items: PracticeSummary[]; available: boolean }>(base(org, "/judges")),
  searchJudge: (org: string, body: unknown) => api<Judge>(base(org, "/judges"), "POST", body),
  judge: (org: string, id: string) => api<Judge>(base(org, `/judges/${id}`)),
  judgeReport: (org: string, id: string) =>
    api<Judge>(base(org, `/judges/${id}/report`), "POST", {}),
  removeJudge: (org: string, id: string) => remove(org, `/judges/${id}`),

  listenPanel: (org: string) => api<ListenPanel>(base(org, "/listen")),
  startListen: (org: string, body: unknown) => api<Listen>(base(org, "/listen"), "POST", body),
  listen: (org: string, id: string) => api<Listen>(base(org, `/listen/${id}`)),
  hear: (org: string, id: string, audio: Blob, seconds: number) => {
    const form = new FormData();
    form.append("file", audio, "audio");
    return api<Listen>(
      base(org, `/listen/${id}/audio?seconds=${Math.ceil(seconds)}`),
      "POST",
      form,
    );
  },
  listenNote: (org: string, id: string, text: string) =>
    api<Listen>(base(org, `/listen/${id}/notes`), "POST", { text }),
  finishListen: (org: string, id: string) =>
    api<Listen>(base(org, `/listen/${id}/finish`), "POST", {}),
  removeListen: (org: string, id: string) => remove(org, `/listen/${id}`),

  createFlow: (org: string, body: unknown) => api<Flow>(base(org, "/flows"), "POST", body),
  flow: (org: string, id: string) => api<Flow>(base(org, `/flows/${id}`)),
  saveFlow: (org: string, id: string, body: unknown) =>
    api<Flow>(base(org, `/flows/${id}`), "PUT", body),
  removeFlow: (org: string, id: string) => remove(org, `/flows/${id}`),

  prompts: (org: string) => api<PieceDesk>(base(org, "/prompts")),
  savePiece: (org: string, id: string | null, body: unknown) =>
    api<PieceDesk>(base(org, id ? `/my-pieces/${id}` : "/my-pieces"), id ? "PUT" : "POST", body),
  removePiece: (org: string, id: string) => api<PieceDesk>(base(org, `/my-pieces/${id}`), "DELETE"),
  savePrompt: (org: string, key: string, prompt: string) =>
    api<PieceDesk>(base(org, `/prompts/${key}`), "PUT", { prompt }),
  resetPrompt: (org: string, key: string) => api<PieceDesk>(base(org, `/prompts/${key}`), "DELETE"),
  writePiece: (org: string, body: unknown) =>
    api<{ draft: { id: string } }>(base(org, "/pieces"), "POST", body),
  fileUrl: (org: string, kind: "judges" | "listen", id: string, format: "pdf" | "docx") =>
    `/api/v1${base(org, `/${kind}/${id}/${format}`)}`,
};
