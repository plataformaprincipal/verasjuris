import { DjenProvider, InpiRpiProvider } from "@verasjuris/ai";
import { todayInBrazil } from "@verasjuris/api/court-communications/capture";

export type SourceKey = "djen" | "inpi";
export type SourceProbe = { ok: boolean; detail: string; checkedAt: string };

const TTL_MS = 5 * 60_000;
const cache = new Map<SourceKey, { at: number; result: Promise<SourceProbe> }>();

const PROBES: Record<SourceKey, () => Promise<string>> = {
  djen: () =>
    new DjenProvider({ baseUrl: process.env.DJEN_BASE_URL || undefined, maxRetries: 2 }).probe(
      todayInBrazil(),
    ),
  inpi: () => new InpiRpiProvider().probe(),
};

export function probeSource(key: SourceKey, run = PROBES[key]): Promise<SourceProbe> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.result;
  const result = run().then(
    (detail) => ({ ok: true, detail, checkedAt: new Date().toISOString() }),
    (error: unknown) => ({
      ok: false,
      detail: error instanceof Error ? error.message : "Falha na consulta.",
      checkedAt: new Date().toISOString(),
    }),
  );
  cache.set(key, { at: Date.now(), result });
  return result;
}
