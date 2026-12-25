import {
  apiClients,
  apiClientScopes,
  apiCredentials,
  apiScopes,
  apiUsageDaily,
  type AppDatabase,
} from "@verasjuris/database";
import { hashOpaqueToken, opaqueTokensEqual, verifyPassword } from "@verasjuris/security";
import { civilDate } from "@verasjuris/notifications";
import { AppError } from "@verasjuris/types";
import type { ApiScope } from "@verasjuris/validation";
import { and, eq, gte, isNull, sql, sum } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { EntitlementService } from "../finance/entitlement-service.js";

export type PublicApiAuthContext = {
  organizationId: string;
  apiClientId: string;
  scopes: string[];
};

/** O segredo tem 256 bits aleatórios: um resumo rápido basta e não pesa em cada consulta. */
const FAST = "sha256:";
export const hashApiSecret = (secret: string) => `${FAST}${hashOpaqueToken(secret)}`;

function bearer(request: FastifyRequest): { id: string; secret: string } | null {
  const token = request.headers.authorization?.match(/^Bearer\s+(\S+)$/)?.[1];
  const at = token?.indexOf(".") ?? -1;
  return token && at > 0 ? { id: token.slice(0, at), secret: token.slice(at + 1) } : null;
}

export async function authenticateApiCredential(
  db: AppDatabase,
  request: FastifyRequest,
): Promise<PublicApiAuthContext> {
  const invalid = new AppError("AUTHENTICATION_ERROR", "Chave de API ausente ou inválida.");
  const parsed = bearer(request);
  if (!parsed) throw invalid;
  const [row] = await db
    .select({ credential: apiCredentials, client: apiClients })
    .from(apiCredentials)
    .innerJoin(apiClients, eq(apiClients.id, apiCredentials.apiClientId))
    .where(and(eq(apiCredentials.credentialId, parsed.id), isNull(apiCredentials.revokedAt)));
  if (row?.client.status !== "active") throw invalid;
  const { secretHash } = row.credential;
  const ok = secretHash.startsWith(FAST)
    ? opaqueTokensEqual(parsed.secret, secretHash.slice(FAST.length))
    : await verifyPassword(parsed.secret, secretHash);
  if (!ok) throw invalid;
  const scopes = await db
    .select({ key: apiScopes.key })
    .from(apiClientScopes)
    .innerJoin(apiScopes, eq(apiScopes.id, apiClientScopes.scopeId))
    .where(eq(apiClientScopes.apiClientId, row.client.id));
  const last = row.credential.lastUsedAt?.getTime() ?? 0;
  if (Date.now() - last > 300_000) {
    await db
      .update(apiCredentials)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiCredentials.id, row.credential.id));
  }
  return {
    organizationId: row.client.organizationId,
    apiClientId: row.client.id,
    scopes: scopes.map((item) => item.key),
  };
}

export function requireApiScope(ctx: PublicApiAuthContext, scope: ApiScope): void {
  if (!ctx.scopes.includes(scope)) {
    throw new AppError("AUTHORIZATION_ERROR", `Esta chave não tem a permissão ${scope}.`);
  }
}

const today = () => civilDate(new Date(), "America/Sao_Paulo");

/** Plano de API da organização e quanto já foi usado no mês, no horário de Brasília. */
export async function apiPlan(db: AppDatabase, organizationId: string) {
  const entitlements = new EntitlementService(db);
  const check = (featureKey: string) => entitlements.checkFeature({ organizationId, featureKey });
  const [calls, rate, webhooks, [used]] = await Promise.all([
    check("api.calls_monthly"),
    check("api.rate_minute"),
    check("api.webhooks"),
    db
      .select({ value: sum(apiUsageDaily.calls) })
      .from(apiUsageDaily)
      .where(
        and(
          eq(apiUsageDaily.organizationId, organizationId),
          gte(apiUsageDaily.day, `${today().slice(0, 7)}-01`),
        ),
      ),
  ]);
  return {
    active: calls.allowed,
    limit: calls.allowed ? calls.limitValue : 0,
    used: Number(used?.value ?? 0),
    perMinute: rate.allowed ? (rate.limitValue ?? 60) : 60,
    webhooks: webhooks.allowed,
  };
}

/** Confere o plano e conta a consulta. Sem plano pago ou acima da cota, não responde dados. */
export async function chargeApiCall(
  db: AppDatabase,
  ctx: PublicApiAuthContext,
  allowPerMinute: (limit: number) => boolean,
) {
  const plan = await apiPlan(db, ctx.organizationId);
  if (!plan.active) {
    throw new AppError("PLAN_LIMIT_REACHED", "A organização não tem um plano de API ativo.");
  }
  if (plan.limit !== null && plan.used >= plan.limit) {
    throw new AppError(
      "PLAN_LIMIT_REACHED",
      `A cota de ${plan.limit.toLocaleString("pt-BR")} consultas deste mês acabou. Ela volta no dia 1º.`,
    );
  }
  if (!allowPerMinute(plan.perMinute)) {
    throw new AppError("RATE_LIMIT", `Limite de ${plan.perMinute} consultas por minuto. Aguarde.`);
  }
  await db
    .insert(apiUsageDaily)
    .values({
      apiClientId: ctx.apiClientId,
      organizationId: ctx.organizationId,
      day: today(),
      calls: 1,
    })
    .onConflictDoUpdate({
      target: [apiUsageDaily.apiClientId, apiUsageDaily.day],
      set: { calls: sql`${apiUsageDaily.calls} + 1` },
    });
  return { limit: plan.limit, used: plan.used + 1 };
}
