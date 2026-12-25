/** Chaves e avisos automáticos da API, na área logada. O segredo aparece uma vez só. */
import { assertSafeHubUrl } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  apiClients,
  apiClientScopes,
  apiCredentials,
  apiScopes,
  apiUsageDaily,
  apiWebhookDeliveries,
  publicApiWebhookEndpoints,
  type AppDatabase,
} from "@verasjuris/database";
import { generateOpaqueToken } from "@verasjuris/security";
import { AppError, type PermissionKey } from "@verasjuris/types";
import { API_SCOPES, type ApiEvent, type ApiScope } from "@verasjuris/validation";
import { and, asc, count, desc, eq, gte, inArray, isNull, sum } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import type { HubContext } from "../integration-hub/context.js";
import { sealSecret } from "../integration-hub/context.js";
import { apiPlan, hashApiSecret } from "../public-api/auth.js";

const MAX_KEYS = 10;
const MAX_WEBHOOKS = 5;

const allow = (account: SessionAccount, organizationId: string, key: PermissionKey) =>
  requireOrganizationPermission(account, organizationId, key);

export async function apiOverview(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
) {
  allow(account, organizationId, "integration.read");
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [plan, keys, scopes, webhooks, days] = await Promise.all([
    apiPlan(db, organizationId),
    db
      .select({ client: apiClients, credential: apiCredentials })
      .from(apiClients)
      .innerJoin(apiCredentials, eq(apiCredentials.apiClientId, apiClients.id))
      .where(and(eq(apiClients.organizationId, organizationId), isNull(apiCredentials.revokedAt)))
      .orderBy(desc(apiClients.createdAt)),
    db
      .select({ clientId: apiClientScopes.apiClientId, key: apiScopes.key })
      .from(apiClientScopes)
      .innerJoin(apiScopes, eq(apiScopes.id, apiClientScopes.scopeId))
      .innerJoin(apiClients, eq(apiClients.id, apiClientScopes.apiClientId))
      .where(eq(apiClients.organizationId, organizationId)),
    db.query.publicApiWebhookEndpoints.findMany({
      where: eq(publicApiWebhookEndpoints.organizationId, organizationId),
      orderBy: desc(publicApiWebhookEndpoints.createdAt),
    }),
    db
      .select({ day: apiUsageDaily.day, calls: sum(apiUsageDaily.calls) })
      .from(apiUsageDaily)
      .where(and(eq(apiUsageDaily.organizationId, organizationId), gte(apiUsageDaily.day, since)))
      .groupBy(apiUsageDaily.day)
      .orderBy(asc(apiUsageDaily.day)),
  ]);
  return {
    plan,
    days: days.map((row) => ({ day: row.day, calls: Number(row.calls) })),
    keys: keys.map(({ client, credential }) => ({
      id: client.id,
      name: client.name,
      /** O começo da chave, para a pessoa reconhecer. */
      hint: credential.credentialId,
      scopes: scopes.filter((item) => item.clientId === client.id).map((item) => item.key),
      createdAt: client.createdAt.toISOString(),
      lastUsedAt: credential.lastUsedAt?.toISOString() ?? null,
    })),
    webhooks: webhooks.map((row) => ({
      id: row.id,
      url: row.url,
      events: row.events,
      active: row.active,
      failures: row.failures,
      lastDeliveryAt: row.lastDeliveryAt?.toISOString() ?? null,
    })),
  };
}

async function requirePlan(db: AppDatabase, organizationId: string) {
  const plan = await apiPlan(db, organizationId);
  if (!plan.active) {
    throw new AppError(
      "PLAN_LIMIT_REACHED",
      "Contrate um plano de API em Assinatura para começar.",
    );
  }
  return plan;
}

export async function createApiKey(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  input: { name: string; scopes: ApiScope[] },
  meta: RequestMeta,
) {
  allow(account, organizationId, "integration.credential.manage");
  await requirePlan(db, organizationId);
  const { token: secret } = generateOpaqueToken();
  const credentialId = `vj_${generateOpaqueToken().hash.slice(0, 20)}`;
  await db.transaction(async (tx) => {
    const [open] = await tx
      .select({ value: count() })
      .from(apiClients)
      .where(and(eq(apiClients.organizationId, organizationId), eq(apiClients.status, "active")));
    if ((open?.value ?? 0) >= MAX_KEYS) {
      throw new AppError("CONFLICT", `Você pode ter até ${MAX_KEYS} chaves. Apague uma antes.`);
    }
    const [client] = await tx
      .insert(apiClients)
      .values({ organizationId, name: input.name })
      .returning();
    await tx.insert(apiCredentials).values({
      apiClientId: client!.id,
      credentialId,
      secretHash: hashApiSecret(secret),
      prefix: "vj",
    });
    await tx
      .insert(apiScopes)
      .values(Object.entries(API_SCOPES).map(([key, name]) => ({ key, name })))
      .onConflictDoNothing();
    const rows = await tx.query.apiScopes.findMany({
      where: inArray(apiScopes.key, input.scopes),
    });
    await tx
      .insert(apiClientScopes)
      .values(rows.map((row) => ({ apiClientId: client!.id, scopeId: row.id })));
    await recordAudit(tx, {
      actorUserId: account.user.id,
      organizationId,
      action: "api.key_created",
      resourceType: "api_client",
      resourceId: client!.id,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
      after: { name: input.name, scopes: input.scopes },
    });
  });
  return { key: `${credentialId}.${secret}`, ...(await apiOverview(db, account, organizationId)) };
}

export async function revokeApiKey(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  allow(account, organizationId, "integration.credential.manage");
  const now = new Date();
  await db.transaction(async (tx) => {
    const [client] = await tx
      .update(apiClients)
      .set({ status: "revoked", updatedAt: now })
      .where(and(eq(apiClients.id, id), eq(apiClients.organizationId, organizationId)))
      .returning();
    if (!client) throw new AppError("NOT_FOUND", "Chave não encontrada.");
    await tx
      .update(apiCredentials)
      .set({ revokedAt: now })
      .where(and(eq(apiCredentials.apiClientId, id), isNull(apiCredentials.revokedAt)));
    await recordAudit(tx, {
      actorUserId: account.user.id,
      organizationId,
      action: "api.key_revoked",
      resourceType: "api_client",
      resourceId: id,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
    });
  });
  return apiOverview(db, account, organizationId);
}

export async function createWebhook(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  input: { url: string; events: ApiEvent[] },
  meta: RequestMeta,
) {
  const { db } = ctx;
  allow(account, organizationId, "integration.webhook.manage");
  if (!(await requirePlan(db, organizationId)).webhooks) {
    throw new AppError("PLAN_LIMIT_REACHED", "Os avisos automáticos estão na API Profissional.");
  }
  assertSafeHubUrl(input.url);
  const [open] = await db
    .select({ value: count() })
    .from(publicApiWebhookEndpoints)
    .where(eq(publicApiWebhookEndpoints.organizationId, organizationId));
  if ((open?.value ?? 0) >= MAX_WEBHOOKS) {
    throw new AppError("CONFLICT", `Você pode ter até ${MAX_WEBHOOKS} endereços de aviso.`);
  }
  const secret = `whsec_${generateOpaqueToken().token}`;
  const [row] = await db
    .insert(publicApiWebhookEndpoints)
    .values({
      organizationId,
      url: input.url,
      events: input.events,
      secretReference: await sealSecret(ctx, secret),
    })
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId,
    action: "api.webhook_created",
    resourceType: "api_webhook",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { host: new URL(input.url).host, events: input.events },
  });
  return { secret, ...(await apiOverview(db, account, organizationId)) };
}

const ownWebhook = (organizationId: string, id: string) =>
  and(
    eq(publicApiWebhookEndpoints.id, id),
    eq(publicApiWebhookEndpoints.organizationId, organizationId),
  );

export async function changeWebhook(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
  action: "pause" | "resume" | "delete",
) {
  allow(account, organizationId, "integration.webhook.manage");
  if (action === "delete") {
    await db.delete(publicApiWebhookEndpoints).where(ownWebhook(organizationId, id));
  } else {
    await db
      .update(publicApiWebhookEndpoints)
      .set({ active: action === "resume", failures: 0, updatedAt: new Date() })
      .where(ownWebhook(organizationId, id));
  }
  return apiOverview(db, account, organizationId);
}

export async function webhookLog(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  allow(account, organizationId, "integration.read");
  const endpoint = await db.query.publicApiWebhookEndpoints.findFirst({
    where: ownWebhook(organizationId, id),
  });
  if (!endpoint) throw new AppError("NOT_FOUND", "Aviso não encontrado.");
  const rows = await db.query.apiWebhookDeliveries.findMany({
    where: eq(apiWebhookDeliveries.endpointId, id),
    orderBy: desc(apiWebhookDeliveries.createdAt),
    limit: 50,
  });
  return {
    items: rows.map((row) => ({
      id: row.id,
      event: row.event,
      status: row.status,
      attempts: row.attempts,
      responseStatus: row.responseStatus,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
