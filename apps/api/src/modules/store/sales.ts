import type { AsaasCommerce, AsaasDiagnostic } from "@verasjuris/ai";
import type { AppDatabase } from "@verasjuris/database";
import { findActiveApproval } from "../platform-admin/homologation-service.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

const KEY = "asaas_diagnostic";

export async function lastDiagnostic(db: AppDatabase): Promise<AsaasDiagnostic | null> {
  return ((await readSetting(db, KEY))?.value as AsaasDiagnostic | undefined) ?? null;
}

export async function runDiagnostic(
  deps: { db: AppDatabase; asaas: AsaasCommerce | null; webhookUrl: string },
  userId: string | null,
): Promise<AsaasDiagnostic | null> {
  if (!deps.asaas) return null;
  const result = await deps.asaas.diagnose(deps.webhookUrl);
  await writeSetting(deps.db, KEY, result as unknown as Record<string, unknown>, userId);
  return result;
}

/**
 * Vende só com três coisas: Asaas ligado, última conferência sem falha e abertura feita por uma
 * pessoa no Admin. Uma falha nova fecha as vendas sozinha.
 */
export async function salesStatus(deps: { db: AppDatabase; asaas: AsaasCommerce | null }) {
  const [diagnostic, approval] = await Promise.all([
    lastDiagnostic(deps.db),
    findActiveApproval(deps.db),
  ]);
  return {
    configured: deps.asaas !== null,
    ready: deps.asaas !== null && diagnostic?.ok === true,
    approved: approval !== null,
    open: deps.asaas !== null && diagnostic?.ok === true && approval !== null,
    diagnostic,
    approval,
  };
}
