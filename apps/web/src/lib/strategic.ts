import {
  findTool,
  STRATEGIC_GROUPS,
  STRATEGIC_TOOLS,
  type StrategicGroup,
} from "@verasjuris/validation";
import { api } from "./integration-hub";
import type { PracticeSummary } from "./practice";

export type StrategicDesk = {
  items: PracticeSummary[];
  plan: { limit: number; used: number } | null;
  professional: boolean;
  off: string[];
  prices: Record<string, number | null>;
  opportunities: Totals;
};
export type Totals = {
  count: number;
  potential: number;
  recognized: number;
  received: number;
  fee: number;
};
export type StrategicRun = PracticeSummary & {
  tool: string;
  known: string;
  caseText: string;
  documents: string[];
  searched: number;
  minimum: number;
  allowed: boolean;
  turns: Array<{ by: "pessoa" | "papel"; role: string; text: string; at: string }>;
  turnsLeft: number;
  stage: string | null;
  history: Array<{ at: string; text: string }>;
  process: { id: string; number: string } | null;
  markdown: string | null;
};
export type Opportunity = {
  id: string;
  recordId: string | null;
  tool: string;
  title: string;
  basis: string;
  risk: "baixo" | "medio" | "alto";
  status: string;
  potentialCents: number | null;
  recognizedCents: number | null;
  receivedCents: number | null;
  feeCents: number | null;
  dueOn: string | null;
};
export type OpportunityBoard = { total: Totals; items: Opportunity[] };
export type Central = {
  open: boolean;
  by: string;
  base: { total: number; read: number; first: string | null; last: string | null };
  courts: Array<{ key: string; name: string }>;
  rows: Array<{
    label: string;
    total: number;
    decided: number;
    won: number;
    rate: number | null;
    low: number | null;
    high: number | null;
    confidence: string;
    middleCents: number | null;
  }>;
};
export type AdminStrategic = {
  base: { total: number; read: number };
  reading: number;
  sources: Array<{ key: string; ok: boolean; detail: string; at: string }>;
  tools: Array<{
    key: string;
    name: string;
    active: boolean;
    economy: boolean;
    restricted: boolean;
    priceCents: number | null;
    runs: number;
    cost: number;
    average: number | null;
    uses: string[];
  }>;
};

const base = (org: string, path = "") => `/organizations/${org}/strategic${path}`;
export const strategic = {
  desk: (org: string) => api<StrategicDesk>(base(org)),
  start: (org: string, body: unknown) => api<StrategicRun>(base(org, "/runs"), "POST", body),
  run: (org: string, id: string) => api<StrategicRun>(base(org, `/runs/${id}`)),
  report: (org: string, id: string) =>
    api<StrategicRun>(base(org, `/runs/${id}/report`), "POST", {}),
  turn: (org: string, id: string, body: unknown) =>
    api<StrategicRun>(base(org, `/runs/${id}/turns`), "POST", body),
  refresh: (org: string, id: string) =>
    api<StrategicRun>(base(org, `/runs/${id}/refresh`), "POST", {}),
  remove: (org: string, id: string) =>
    api<{ deleted: boolean }>(base(org, `/runs/${id}`), "DELETE"),
  fileUrl: (org: string, id: string, format: string) =>
    `/api/v1${base(org, `/runs/${id}/${format}`)}`,
  opportunities: (org: string) => api<OpportunityBoard>(base(org, "/opportunities")),
  saveOpportunity: (org: string, id: string | null, body: unknown) =>
    api<OpportunityBoard>(
      base(org, id ? `/opportunities/${id}` : "/opportunities"),
      id ? "PUT" : "POST",
      body,
    ),
  removeOpportunity: (org: string, id: string) =>
    api<OpportunityBoard>(base(org, `/opportunities/${id}`), "DELETE"),
  central: (org: string, query: string) => api<Central>(base(org, `/central?${query}`)),
  centralUrl: (org: string, format: string, query: string) =>
    `/api/v1${base(org, `/central/${format}?${query}`)}`,
  admin: () => api<AdminStrategic>("/platform/strategic"),
  saveAdmin: (body: { off: string[]; economy: string[] }) =>
    api<AdminStrategic>("/platform/strategic", "PUT", body),
};

export const toolName = (key: string | null) => findTool(key ?? "")?.name ?? "Análise";
export const TOOL_GROUPS = (
  Object.entries(STRATEGIC_GROUPS) as Array<[StrategicGroup, string]>
).map(([key, name]) => [name, STRATEGIC_TOOLS.filter((tool) => tool.group === key)] as const);
export const STATUS: Record<string, [text: string, tone: "success" | "warning" | "neutral"]> = {
  draft: ["Pronta para abrir", "warning"],
  insufficient: ["Pouco material, sem cobrança", "neutral"],
  playing: ["Simulação em andamento", "warning"],
  running: ["Em análise", "warning"],
  ready: ["Relatório pronto", "success"],
};

/** Resumo e data de áudio ou vídeo, calculados no aparelho. O arquivo não é enviado. */
export async function mediaFacts(file: File) {
  const data = new Uint8Array(await file.arrayBuffer());
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const day = (value: Date) =>
    value.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" });
  let created = "";
  // MP4 guarda a data de gravação no bloco "mvhd", em segundos desde 1904.
  for (const chunk of [data.subarray(0, 2_000_000), data.subarray(-2_000_000)]) {
    const at = chunk.findIndex(
      (byte, i) =>
        byte === 0x6d && chunk[i + 1] === 0x76 && chunk[i + 2] === 0x68 && chunk[i + 3] === 0x64,
    );
    if (at < 0 || at + 12 > chunk.length) continue;
    const seconds = new DataView(chunk.buffer, chunk.byteOffset + at + 8, 4).getUint32(0);
    const stamp = new Date((seconds - 2_082_844_800) * 1_000);
    if (seconds && stamp.getFullYear() > 2_000) created = day(stamp);
    break;
  }
  return {
    name: file.name.slice(0, 200),
    size: file.size,
    sha256: [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
    modified: day(new Date(file.lastModified)),
    created,
  };
}
