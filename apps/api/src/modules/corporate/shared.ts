import { randomBytes } from "node:crypto";
import type { AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { EntitlementService } from "../finance/entitlement-service.js";
import type { HubContext } from "../integration-hub/context.js";

export const hasFeature = async (db: AppDatabase, organizationId: string, featureKey: string) =>
  (await new EntitlementService(db).checkFeature({ organizationId, featureKey })).allowed;

export async function requireFeature(
  db: AppDatabase,
  organizationId: string,
  featureKey: string,
  name: string,
): Promise<void> {
  if (await hasFeature(db, organizationId, featureKey)) return;
  throw new AppError(
    "PLAN_LIMIT_REACHED",
    `${name} ainda não está contratado. Peça uma proposta em Assinatura.`,
  );
}

export const domainToken = () => `verasjuris-${randomBytes(16).toString("hex")}`;
export const txtName = (domain: string) => `_verasjuris.${domain}`;

/** Só quem cuida do DNS consegue publicar o código. */
export async function txtMatches(ctx: HubContext, domain: string, token: string): Promise<boolean> {
  const records = await ctx.resolveTxt(txtName(domain)).catch(() => []);
  return records.some((parts) => parts.join("").trim() === token);
}
