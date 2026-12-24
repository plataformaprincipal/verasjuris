import { INTEGRATION_SAMPLES, readPath, type CatalogSample } from "@verasjuris/ai";
import type { SessionAccount } from "@verasjuris/auth";
import { hubConnectors } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, eq } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { transitionConnector } from "./admin-service.js";
import {
  ensureHubCatalog,
  findPlatformConnection,
  loadConnector,
  missingConfiguration,
  type HubConnector,
  type HubContext,
} from "./context.js";
import { testOperation } from "./execution.js";

/**
 * Homologação assistida: um clique do Admin faz uma consulta de prova por operação
 * das APIs públicas. Só ativa quando a resposta traz o dado esperado.
 */

const CONCURRENCY = 4;

export type HomologationReport = {
  key: string;
  name: string;
  result: "activated" | "already_active" | "failed" | "needs_credential";
  detail: string;
};

const filled = (value: unknown): boolean =>
  value !== null &&
  value !== undefined &&
  value !== "" &&
  !(typeof value === "object" && Object.keys(value).length === 0);

async function homologateOne(
  ctx: HubContext,
  account: SessionAccount,
  row: HubConnector,
  samples: CatalogSample[],
  meta: RequestMeta,
): Promise<HomologationReport> {
  const base = { key: row.key, name: row.name };
  if (row.status === "operational") {
    return { ...base, result: "already_active", detail: "Já estava ativa." };
  }
  const missing = missingConfiguration(row, Boolean(await findPlatformConnection(ctx.db, row)));
  if (missing.length > 0) {
    return { ...base, result: "needs_credential", detail: `Falta: ${missing.join(", ")}.` };
  }
  for (const sample of samples) {
    const outcome = await testOperation(
      ctx,
      account,
      row.key,
      sample.operation,
      { params: sample.params, documents: {}, confirmExternalEffect: false },
      meta,
      (result) =>
        filled(readPath(result.output, sample.expect)) ||
        filled(readPath(result.data, sample.expect)),
    );
    if (outcome.status !== "succeeded") {
      return { ...base, result: "failed", detail: outcome.message ?? "Sem resposta válida." };
    }
  }
  const notes = `Homologação assistida: ${samples.length} consulta(s) real(is) aprovada(s) a partir da produção.`;
  const current = await loadConnector(ctx.db, row.key);
  if (current.status === "configured") {
    await transitionConnector(
      ctx,
      account,
      row.key,
      { action: "homologate", notes, attestedOperations: [] },
      meta,
    );
  }
  await transitionConnector(
    ctx,
    account,
    row.key,
    { action: "activate", notes, attestedOperations: [] },
    meta,
  );
  return { ...base, result: "activated", detail: "Testada e ativada." };
}

export async function homologatePublicConnectors(
  ctx: HubContext,
  account: SessionAccount,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.integrations.manage");
  if (!ctx.liveCalls) {
    throw new AppError("NOT_CONFIGURED", "As chamadas externas estão desligadas na plataforma.");
  }
  await ensureHubCatalog(ctx.db);
  const rows = await ctx.db.query.hubConnectors.findMany({
    where: and(eq(hubConnectors.source, "catalog"), eq(hubConnectors.accessMode, "public_api")),
  });
  const queue = rows.filter((row) => INTEGRATION_SAMPLES[row.key] && row.status !== "unavailable");
  const items: HomologationReport[] = [];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const current = row;
      items.push(
        await homologateOne(ctx, account, current, INTEGRATION_SAMPLES[current.key]!, meta).catch(
          (error: unknown): HomologationReport => ({
            key: current.key,
            name: current.name,
            result: "failed",
            detail: error instanceof AppError ? error.message : "Falha inesperada no teste.",
          }),
        ),
      );
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { items: items.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) };
}
