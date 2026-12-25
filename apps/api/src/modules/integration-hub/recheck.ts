/** Vigia das integrações no ar: testa de novo uma vez por dia e avisa quando uma cai. */
import { INTEGRATION_SAMPLES, readPath } from "@verasjuris/ai";
import { hubConnectors, hubExecutions } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, eq, gte, inArray } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { alertTeam } from "../corporate/team.js";
import { loadAvailability } from "./availability.js";
import type { HubContext } from "./context.js";
import { testOperation } from "./execution.js";

const filled = (value: unknown): boolean =>
  value !== null &&
  value !== undefined &&
  value !== "" &&
  !(typeof value === "object" && Object.keys(value).length === 0);

/** Não desliga nada: a tela já mostra "fora do ar" enquanto a última resposta for queda. */
export async function recheckActive(ctx: HubContext, meta: RequestMeta) {
  if (!ctx.liveCalls) return { checked: 0, down: [] as string[] };
  const rows = await ctx.db.query.hubConnectors.findMany({
    where: and(eq(hubConnectors.source, "catalog"), eq(hubConnectors.status, "operational")),
  });
  const candidates = rows.filter(
    (row) => INTEGRATION_SAMPLES[row.key] || ctx.nativeProbes[row.key],
  );
  if (candidates.length === 0) return { checked: 0, down: [] as string[] };
  const recent = await ctx.db
    .selectDistinct({ id: hubExecutions.connectorId })
    .from(hubExecutions)
    .where(
      and(
        eq(hubExecutions.mode, "test"),
        inArray(
          hubExecutions.connectorId,
          candidates.map((row) => row.id),
        ),
        gte(hubExecutions.startedAt, new Date(Date.now() - 20 * 3_600_000)),
      ),
    );
  const done = new Set(recent.map((row) => row.id));
  const before = await loadAvailability(ctx.db);
  const queue = candidates.filter((row) => !done.has(row.id));
  const checked = [...queue];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const connector = row;
      const [sample] = INTEGRATION_SAMPLES[connector.key] ?? [];
      if (sample) {
        await testOperation(
          ctx,
          "system",
          connector.key,
          sample.operation,
          { params: sample.params, documents: {}, confirmExternalEffect: false },
          meta,
          (result) =>
            filled(readPath(result.output, sample.expect)) ||
            filled(readPath(result.data, sample.expect)),
        ).catch(() => undefined);
        continue;
      }
      const startedAt = new Date();
      const failure = await ctx.nativeProbes[connector.key]!().then(
        () => null,
        (error: unknown) =>
          error instanceof Error ? error.message.slice(0, 300) : "Sem resposta.",
      );
      const finishedAt = new Date();
      await ctx.db.insert(hubExecutions).values({
        connectorId: connector.id,
        operationKey: "prova",
        mode: "test",
        mutating: false,
        status: failure ? "failed" : "succeeded",
        requestHash: ctx.hash(connector.key),
        latencyMs: finishedAt.getTime() - startedAt.getTime(),
        errorCode: failure ? "NETWORK" : null,
        message: failure,
        startedAt,
        finishedAt,
      });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const after = await loadAvailability(ctx.db);
  const down = checked.filter((row) => after(row.id).down);
  const news = down.filter((row) => !before(row.id).down);
  if (news.length) {
    await alertTeam(ctx.deps, {
      title:
        news.length === 1
          ? `${news[0]!.name} saiu do ar`
          : `${news.length} integrações saíram do ar`,
      message: `${news.map((row) => row.name).join(", ")}. Testaremos de novo todos os dias.`,
      path: "/admin/integracoes",
      key: `hub-down:${new Date().toISOString().slice(0, 10)}`,
      email: true,
    }).catch((error: unknown) => {
      if (!(error instanceof AppError)) throw error;
    });
  }
  return { checked: checked.length, down: down.map((row) => row.key) };
}
