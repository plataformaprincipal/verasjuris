import { createHmac, timingSafeEqual } from "node:crypto";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  hubConnections,
  hubConnectors,
  hubExecutions,
  hubWebhookEvents,
  hubWebhooks,
  jurisWorkCreditBalances,
} from "@verasjuris/database";
import { consumeNamedBucket, generateOpaqueToken, hashOpaqueToken } from "@verasjuris/security";
import { AppError, FALLBACK_MODES } from "@verasjuris/types";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { upsertConnection } from "./admin-service.js";
import { loadAvailability, type Availability } from "./availability.js";
import {
  ensureHubCatalog,
  isCallable,
  isOperationAvailable,
  isSelfService,
  loadConnectorForOrganization,
  openSecret,
  sealSecret,
  type HubConnector,
  type HubContext,
} from "./context.js";
import { serializeExecution, withoutFiles } from "./execution.js";

/** Sem chave, sem cadastro ou fora do ar: a pessoa usa o site oficial em vez de esperar. */
function fallbackMode(row: HubConnector, connection: string | null, hasPlatformApp: boolean) {
  const mode = FALLBACK_MODES[row.key];
  if (!mode || row.status === "operational" || row.status === "unavailable") return null;
  if (mode === "assisted" && (hasPlatformApp || connection === "active")) return null;
  return mode;
}

/** Visão do usuário: sem custo interno, endereço técnico ou modelo de chamada. */
function serializeForOrganization(
  row: HubConnector,
  connection: { filledFields: string[]; status: string } | null,
  availability: Availability,
  hasPlatformApp: boolean,
) {
  const organizationCredential =
    row.credentialScope === "organization" || row.credentialScope === "either";
  return {
    key: row.key,
    name: row.name,
    category: row.category,
    modules: row.modules,
    purpose: row.purpose,
    accessMode: row.accessMode,
    status: row.status,
    ...availability,
    lastWorkedAt: availability.lastWorkedAt ?? row.homologatedAt?.toISOString() ?? null,
    officialUrl: row.officialUrl,
    nativePath: row.nativePath,
    selfService: isSelfService(row),
    connectionStatus: connection?.status ?? null,
    fallbackMode: fallbackMode(row, connection?.status ?? null, hasPlatformApp),
    limitations: row.limitations,
    custom: row.ownerOrganizationId !== null,
    callable: isCallable(row) && !row.nativePath,
    creditsPerCall: row.creditsPerCall,
    priceCents: row.priceCents,
    monthlyLimitOrg: row.monthlyLimitOrg,
    monthlyLimitUser: row.monthlyLimitUser,
    credential: organizationCredential
      ? {
          required: row.credentialScope === "organization",
          fields: row.auth.fields,
          connected: connection !== null,
          filledFields: connection?.filledFields ?? [],
        }
      : null,
    operations: row.operations.map((operation) => ({
      key: operation.key,
      name: operation.name,
      description: operation.description ?? null,
      mutating: operation.mutating,
      params: operation.params,
      available: isOperationAvailable(row, operation.key, connection),
    })),
  };
}

export async function listConnectors(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.read");
  await ensureHubCatalog(ctx.db);
  const [rows, connections, balance, availability, platform] = await Promise.all([
    ctx.db.query.hubConnectors.findMany({
      where: or(
        isNull(hubConnectors.ownerOrganizationId),
        eq(hubConnectors.ownerOrganizationId, organizationId),
      ),
      orderBy: asc(hubConnectors.name),
    }),
    ctx.db.query.hubConnections.findMany({
      where: eq(hubConnections.organizationId, organizationId),
      columns: { connectorId: true, filledFields: true, status: true },
    }),
    ctx.db.query.jurisWorkCreditBalances.findFirst({
      where: and(
        eq(jurisWorkCreditBalances.organizationId, organizationId),
        eq(jurisWorkCreditBalances.userId, account.user.id),
      ),
    }),
    loadAvailability(ctx.db),
    ctx.db.query.hubConnections.findMany({
      where: isNull(hubConnections.organizationId),
      columns: { connectorId: true },
    }),
  ]);
  const withApp = new Set(platform.map((item) => item.connectorId));
  const byConnector = new Map(connections.map((item) => [item.connectorId, item]));
  return {
    liveCalls: ctx.liveCalls,
    creditBalance: balance?.balance ?? 0,
    items: rows.map((row) =>
      serializeForOrganization(
        row,
        byConnector.get(row.id) ?? null,
        availability(row.id),
        withApp.has(row.id),
      ),
    ),
  };
}

export async function saveOrganizationCredentials(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  key: string,
  credentials: Record<string, string>,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.credential.manage");
  const connector = await loadConnectorForOrganization(ctx.db, key, organizationId);
  if (connector.credentialScope !== "organization" && connector.credentialScope !== "either") {
    throw new AppError("CONFLICT", "Esta integração não usa credencial da organização.");
  }
  if (!connector.baseUrl || connector.status === "unavailable") {
    throw new AppError("CONFLICT", "Esta integração ainda não aceita credenciais.");
  }
  await upsertConnection(ctx, connector, organizationId, account.user.id, credentials);
  await auditConnection(ctx, account, organizationId, connector, "credentials_saved", meta);
  return { connected: true };
}

export async function removeOrganizationCredentials(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  key: string,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.credential.manage");
  const connector = await loadConnectorForOrganization(ctx.db, key, organizationId);
  await ctx.db
    .delete(hubConnections)
    .where(
      and(
        eq(hubConnections.connectorId, connector.id),
        eq(hubConnections.organizationId, organizationId),
      ),
    );
  await auditConnection(ctx, account, organizationId, connector, "credentials_removed", meta);
  return { connected: false };
}

async function auditConnection(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  connector: HubConnector,
  action: string,
  meta: RequestMeta,
) {
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId,
    action: `integration_hub.${action}`,
    resourceType: "hub_connector",
    resourceId: connector.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { connector: connector.key },
  });
}

export async function listExecutions(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.read");
  const rows = await ctx.db
    .select({ execution: hubExecutions, key: hubConnectors.key, name: hubConnectors.name })
    .from(hubExecutions)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubExecutions.connectorId))
    .where(eq(hubExecutions.organizationId, organizationId))
    .orderBy(desc(hubExecutions.startedAt))
    .limit(50);
  return {
    items: await Promise.all(
      rows.map(async (row) => ({
        ...serializeExecution(row.execution),
        connectorKey: row.key,
        connectorName: row.name,
        // Comprovante de atos externos (ex.: protocolo), cifrado em repouso.
        output: row.execution.outputReference
          ? withoutFiles(
              await openSecret<Record<string, unknown>>(ctx, row.execution.outputReference).catch(
                () => null,
              ),
            )
          : null,
      })),
    ),
  };
}

export async function createWebhook(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  key: string,
  input: { signatureHeader?: string; signingSecret?: string },
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.webhook.manage");
  const connector = await loadConnectorForOrganization(ctx.db, key, organizationId);
  if (connector.status !== "operational") {
    throw new AppError("CONFLICT", "Os webhooks são liberados com a integração operacional.");
  }
  if (Boolean(input.signatureHeader) !== Boolean(input.signingSecret)) {
    throw new AppError("VALIDATION_ERROR", "Informe o cabeçalho e o segredo da assinatura juntos.");
  }
  await sealSecret(ctx, {}); // Eventos são guardados cifrados: sem chave, não cria.
  const { token, hash } = generateOpaqueToken();
  const [row] = await ctx.db
    .insert(hubWebhooks)
    .values({
      connectorId: connector.id,
      organizationId,
      tokenHash: hash,
      signatureHeader: input.signatureHeader ?? null,
      secretReference: input.signingSecret ? await sealSecret(ctx, input.signingSecret) : null,
    })
    .returning();
  await auditConnection(ctx, account, organizationId, connector, "webhook_created", meta);
  return {
    webhook: { id: row!.id, signed: Boolean(input.signingSecret) },
    /** Exibido uma única vez. */
    path: `/v1/webhooks/integrations/${token}`,
  };
}

export async function listWebhooks(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.read");
  const rows = await ctx.db
    .select({ webhook: hubWebhooks, connectorName: hubConnectors.name })
    .from(hubWebhooks)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubWebhooks.connectorId))
    .where(eq(hubWebhooks.organizationId, organizationId))
    .orderBy(desc(hubWebhooks.createdAt));
  return {
    items: rows.map(({ webhook, connectorName }) => ({
      id: webhook.id,
      connectorName,
      signed: webhook.secretReference !== null,
      active: webhook.active,
      lastReceivedAt: webhook.lastReceivedAt?.toISOString() ?? null,
      createdAt: webhook.createdAt.toISOString(),
    })),
  };
}

export async function deactivateWebhook(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.webhook.manage");
  const [row] = await ctx.db
    .update(hubWebhooks)
    .set({ active: false, updatedAt: new Date() })
    .where(and(eq(hubWebhooks.id, id), eq(hubWebhooks.organizationId, organizationId)))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Webhook não encontrado.");
  return { active: false };
}

export async function listWebhookEvents(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.webhook.manage");
  const webhook = await ctx.db.query.hubWebhooks.findFirst({
    where: and(eq(hubWebhooks.id, id), eq(hubWebhooks.organizationId, organizationId)),
  });
  if (!webhook) throw new AppError("NOT_FOUND", "Webhook não encontrado.");
  const rows = await ctx.db.query.hubWebhookEvents.findMany({
    where: eq(hubWebhookEvents.webhookId, id),
    orderBy: desc(hubWebhookEvents.receivedAt),
    limit: 20,
  });
  return {
    items: await Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        receivedAt: row.receivedAt.toISOString(),
        payload: await openSecret<string>(ctx, row.payloadReference).catch(() => null),
      })),
    ),
  };
}

/** Só registra o evento. Nada é executado por causa de um webhook. */
export async function receiveWebhook(
  ctx: HubContext,
  token: string,
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
) {
  const tokenHash = hashOpaqueToken(token);
  const webhook = await ctx.db.query.hubWebhooks.findFirst({
    where: and(eq(hubWebhooks.tokenHash, tokenHash), eq(hubWebhooks.active, true)),
  });
  if (!webhook) throw new AppError("NOT_FOUND", "Não encontramos este recurso.");
  const limit = consumeNamedBucket(ctx.deps.rateLimiter, "webhooks", `hub:${webhook.id}`);
  if (!limit.allowed) throw new AppError("RATE_LIMIT", "Muitos eventos. Tente mais tarde.");
  if (webhook.secretReference && webhook.signatureHeader) {
    const header = headers[webhook.signatureHeader];
    const received = (Array.isArray(header) ? header[0] : header)?.replace(/^sha256=/i, "") ?? "";
    const secret = await openSecret<string>(ctx, webhook.secretReference);
    const expected = createHmac("sha256", secret).update(rawBody).digest();
    const actual = /^[0-9a-f]+$/i.test(received)
      ? Buffer.from(received, "hex")
      : Buffer.from(received, "base64");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new AppError("AUTHENTICATION_ERROR", "Assinatura inválida.");
    }
  }
  const [event] = await ctx.db
    .insert(hubWebhookEvents)
    .values({
      webhookId: webhook.id,
      payloadHash: ctx.hash(rawBody.toString("base64")),
      payloadReference: await sealSecret(ctx, rawBody.toString("utf8")),
    })
    .onConflictDoNothing()
    .returning({ id: hubWebhookEvents.id });
  if (event) {
    await ctx.db
      .update(hubWebhooks)
      .set({ lastReceivedAt: new Date() })
      .where(eq(hubWebhooks.id, webhook.id));
  }
  return { received: true, duplicate: !event };
}
