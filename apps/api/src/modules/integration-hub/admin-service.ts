import {
  COURT_PRESETS,
  courtConnector,
  INTEGRATION_CATALOG,
  SHARED_PLATFORM_CREDENTIAL,
} from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  hubConnections,
  hubConnectors,
  hubExecutions,
  hubRequests,
  hubResponseCache,
  isUniqueViolation,
  organizations,
} from "@verasjuris/database";
import { AppError, type IntegrationRequestStatus } from "@verasjuris/types";
import type {
  createIntegrationConnectorSchema,
  integrationTransitionSchema,
  reviewIntegrationRequestSchema,
  updateIntegrationConnectorSchema,
} from "@verasjuris/validation";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type { RequestMeta } from "../auth/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { loadAvailability } from "./availability.js";
import {
  actorId,
  requireHubManager,
  type HubActor,
  baselineStatus,
  checkCredentials,
  ensureHubCatalog,
  findPlatformConnection,
  isCallable,
  loadConnector,
  missingConfiguration,
  sameJson,
  sealSecret,
  type HubConnector,
  type HubContext,
} from "./context.js";
import { serializeExecution } from "./execution.js";
import { serializeRequest } from "./requests-service.js";

/** Campos que mudam a chamada: alterá-los invalida testes e homologação. */
const TECHNICAL_FIELDS = [
  "accessMode",
  "protocol",
  "baseUrl",
  "auth",
  "credentialScope",
  "operations",
] as const;

const read = (account: SessionAccount) =>
  requirePlatformPermission(account, "platform.integrations.read");
const manage = (account: SessionAccount) =>
  requirePlatformPermission(account, "platform.integrations.manage");

function serializeAdmin(row: HubConnector, hasPlatformCredential: boolean) {
  const { createdAt, updatedAt, homologatedAt, homologatedByUserId: _by, ...rest } = row;
  return {
    ...rest,
    marginCents: row.priceCents - row.costCents,
    hasPlatformCredential,
    missing: missingConfiguration(row, hasPlatformCredential),
    homologatedAt: homologatedAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

async function present(ctx: HubContext, row: HubConnector) {
  const platform = await findPlatformConnection(ctx.db, row);
  return { connector: serializeAdmin(row, Boolean(platform)) };
}

async function audit(
  ctx: HubContext,
  account: HubActor,
  meta: RequestMeta,
  action: string,
  row: HubConnector,
  after: Record<string, unknown>,
) {
  await recordAudit(ctx.db, {
    actorUserId: actorId(account),
    organizationId: row.ownerOrganizationId,
    action: `integration_hub.${action}`,
    resourceType: "hub_connector",
    resourceId: row.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { connector: row.key, ...after },
  });
}

export async function listConnectorsAdmin(ctx: HubContext, account: SessionAccount) {
  read(account);
  await ensureHubCatalog(ctx.db);
  const [rows, platform, availability] = await Promise.all([
    ctx.db.query.hubConnectors.findMany({ orderBy: asc(hubConnectors.name) }),
    ctx.db.query.hubConnections.findMany({
      where: isNull(hubConnections.organizationId),
      columns: { connectorId: true },
    }),
    loadAvailability(ctx.db),
  ]);
  const withCredential = new Set(platform.map((item) => item.connectorId));
  for (const row of rows) {
    if (row.key in SHARED_PLATFORM_CREDENTIAL && (await findPlatformConnection(ctx.db, row))) {
      withCredential.add(row.id);
    }
  }
  return {
    liveCalls: ctx.liveCalls,
    encryptionReady: await isEncryptionReady(ctx),
    items: rows.map((row) => ({
      ...serializeAdmin(row, withCredential.has(row.id)),
      ...availability(row.id),
    })),
  };
}

async function isEncryptionReady(ctx: HubContext): Promise<boolean> {
  try {
    await ctx.secrets.encryptToReference("ok");
    return true;
  } catch {
    return false;
  }
}

export async function createConnector(
  ctx: HubContext,
  account: HubActor,
  input: z.output<typeof createIntegrationConnectorSchema>,
  meta: RequestMeta,
) {
  requireHubManager(account);
  await ensureHubCatalog(ctx.db);
  if (input.ownerOrganizationId) {
    const owner = await ctx.db.query.organizations.findFirst({
      where: eq(organizations.id, input.ownerOrganizationId),
      columns: { id: true },
    });
    if (!owner) throw new AppError("NOT_FOUND", "Organização não encontrada.");
  }
  let row: HubConnector;
  try {
    [row] = (await ctx.db
      .insert(hubConnectors)
      .values({ ...input, source: "custom" })
      .returning()) as [HubConnector];
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("CONFLICT", "Já existe uma integração com esta chave.");
    }
    throw error;
  }
  row = await applyBaseline(ctx, row);
  await audit(ctx, account, meta, "connector_created", row, { status: row.status });
  return present(ctx, row);
}

async function applyBaseline(ctx: HubContext, row: HubConnector): Promise<HubConnector> {
  const status = await baselineStatus(ctx.db, row);
  const [updated] = await ctx.db
    .update(hubConnectors)
    .set({ status, operationTests: {}, homologatedAt: null, homologatedByUserId: null })
    .where(eq(hubConnectors.id, row.id))
    .returning();
  return updated!;
}

export async function updateConnector(
  ctx: HubContext,
  account: SessionAccount,
  key: string,
  input: z.output<typeof updateIntegrationConnectorSchema>,
  meta: RequestMeta,
) {
  manage(account);
  const current = await loadConnector(ctx.db, key);
  const technical = TECHNICAL_FIELDS.filter(
    (field) => input[field] !== undefined && !sameJson(input[field], current[field]),
  );
  const [updated] = await ctx.db
    .update(hubConnectors)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(hubConnectors.id, current.id))
    .returning();
  let row = updated!;
  if (technical.length > 0) {
    await ctx.db.delete(hubResponseCache).where(eq(hubResponseCache.connectorId, row.id));
    if (technical.includes("auth") || technical.includes("baseUrl")) {
      // Credencial nunca segue para um endereço ou formato diferente do que foi autorizado.
      await ctx.db.delete(hubConnections).where(eq(hubConnections.connectorId, row.id));
    }
    if (row.status !== "unavailable") row = await applyBaseline(ctx, row);
    else {
      [row] = (await ctx.db
        .update(hubConnectors)
        .set({ operationTests: {} })
        .where(eq(hubConnectors.id, row.id))
        .returning()) as [HubConnector];
    }
  }
  await audit(ctx, account, meta, "connector_updated", row, {
    fields: Object.keys(input),
    requiresNewHomologation: technical.length > 0,
  });
  return present(ctx, row);
}

export async function duplicateConnector(
  ctx: HubContext,
  account: SessionAccount,
  key: string,
  input: { key: string; name: string; baseUrl?: string },
  meta: RequestMeta,
) {
  manage(account);
  const source = await loadConnector(ctx.db, key);
  return createConnector(
    ctx,
    account,
    {
      key: input.key,
      name: input.name,
      baseUrl: input.baseUrl ?? source.baseUrl,
      ownerOrganizationId: source.ownerOrganizationId,
      category: source.category,
      modules: source.modules,
      purpose: source.purpose,
      accessMode: source.accessMode,
      protocol: source.protocol,
      officialUrl: source.officialUrl,
      docsUrl: source.docsUrl,
      auth: source.auth,
      credentialScope: source.credentialScope,
      operations: source.operations as z.output<
        typeof createIntegrationConnectorSchema
      >["operations"],
      limitations: source.limitations,
      creditsPerCall: source.creditsPerCall,
      costCents: source.costCents,
      priceCents: source.priceCents,
      cacheTtlSeconds: source.cacheTtlSeconds,
      timeoutMs: source.timeoutMs,
      monthlyLimitOrg: source.monthlyLimitOrg,
      monthlyLimitUser: source.monthlyLimitUser,
      planLimits: source.planLimits,
    },
    meta,
  );
}

/** Volta a definição técnica do catálogo; preços e limites do Admin são preservados. */
export async function restoreCatalogDefinition(
  ctx: HubContext,
  account: SessionAccount,
  key: string,
  meta: RequestMeta,
) {
  manage(account);
  const definition = INTEGRATION_CATALOG.find((item) => item.key === key);
  if (!definition) throw new AppError("NOT_FOUND", "Esta integração não veio do catálogo.");
  const { key: _key, nativePath, cacheTtlSeconds: _ttl, ...fields } = definition;
  const result = await updateConnector(
    ctx,
    account,
    key,
    fields as z.output<typeof updateIntegrationConnectorSchema>,
    meta,
  );
  await ctx.db.update(hubConnectors).set({ nativePath }).where(eq(hubConnectors.key, key));
  return result;
}

/**
 * Ato externo não se testa em produção. O Admin pode atestá-lo quando já foi
 * aprovado no ambiente de homologação e há uma consulta aprovada no endereço atual.
 */
async function attestOperations(
  ctx: HubContext,
  connector: HubConnector,
  keys: string[],
): Promise<Record<string, string>> {
  const queryProven = connector.operations.some(
    (item) => !item.mutating && connector.operationTests[item.key],
  );
  if (!queryProven) {
    throw new AppError("CONFLICT", "Teste antes uma consulta no endereço atual.");
  }
  const attested: Record<string, string> = {};
  for (const key of keys) {
    const operation = connector.operations.find((item) => item.key === key);
    if (!operation?.mutating) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Só operações com efeito externo podem ser atestadas.",
      );
    }
    const proof = await ctx.db.query.hubExecutions.findFirst({
      where: and(
        eq(hubExecutions.connectorId, connector.id),
        eq(hubExecutions.operationKey, key),
        eq(hubExecutions.mode, "test"),
        eq(hubExecutions.status, "succeeded"),
      ),
    });
    if (!proof) {
      throw new AppError(
        "CONFLICT",
        `Teste "${operation.name}" no ambiente de homologação do fornecedor antes de atestar.`,
      );
    }
    attested[key] = new Date().toISOString();
  }
  return attested;
}

export async function transitionConnector(
  ctx: HubContext,
  account: HubActor,
  key: string,
  input: z.output<typeof integrationTransitionSchema>,
  meta: RequestMeta,
) {
  requireHubManager(account);
  const current = await loadConnector(ctx.db, key);
  const patch: Partial<typeof hubConnectors.$inferInsert> = { statusNotes: input.notes };
  switch (input.action) {
    case "homologate": {
      if (current.nativePath) {
        throw new AppError("CONFLICT", "Este sistema já é atendido por um módulo próprio.");
      }
      const allowed = isCallable(current) ? ["configured"] : ["structured", "configured"];
      if (!allowed.includes(current.status)) {
        throw new AppError("CONFLICT", "Conclua a configuração antes de homologar.");
      }
      const platform = await findPlatformConnection(ctx.db, current);
      const missing = missingConfiguration(current, Boolean(platform));
      if (missing.length > 0) {
        throw new AppError("CONFLICT", `Falta configurar: ${missing.join(", ")}.`);
      }
      if (isCallable(current) && Object.keys(current.operationTests).length === 0) {
        throw new AppError(
          "CONFLICT",
          "Faça ao menos um teste real com sucesso antes de homologar.",
        );
      }
      if (input.attestedOperations.length > 0) {
        patch.operationTests = {
          ...current.operationTests,
          ...(await attestOperations(ctx, current, input.attestedOperations)),
        };
      }
      patch.status = "homologated";
      patch.homologatedAt = new Date();
      patch.homologatedByUserId = actorId(account);
      break;
    }
    case "activate":
      if (current.status !== "homologated") {
        throw new AppError("CONFLICT", "Só uma integração homologada pode ser ativada.");
      }
      patch.status = "operational";
      break;
    case "deactivate":
      if (current.status !== "operational") {
        throw new AppError("CONFLICT", "Esta integração não está ativa.");
      }
      patch.status = "homologated";
      break;
    case "mark_unavailable":
      patch.status = "unavailable";
      break;
    case "restore":
      if (current.status !== "unavailable") {
        throw new AppError("CONFLICT", "Esta integração não está marcada como indisponível.");
      }
      patch.status = await baselineStatus(ctx.db, current);
      break;
  }
  const [row] = await ctx.db
    .update(hubConnectors)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(hubConnectors.id, current.id), eq(hubConnectors.status, current.status)))
    .returning();
  if (!row) throw new AppError("CONFLICT", "A integração mudou de estado. Atualize a página.");

  if (input.action === "activate") {
    await ctx.db
      .update(hubRequests)
      .set({ status: "available", updatedAt: new Date() })
      .where(and(eq(hubRequests.connectorId, row.id), eq(hubRequests.status, "approved")));
  }
  await audit(ctx, account, meta, `connector_${input.action}`, row, {
    from: current.status,
    to: row.status,
    notes: input.notes,
    attestedOperations: input.attestedOperations,
  });
  return present(ctx, row);
}

export async function savePlatformCredentials(
  ctx: HubContext,
  account: SessionAccount,
  key: string,
  credentials: Record<string, string>,
  meta: RequestMeta,
) {
  manage(account);
  const connector = await loadConnector(ctx.db, key);
  if (connector.credentialScope !== "platform" && connector.credentialScope !== "either") {
    throw new AppError("CONFLICT", "Esta integração usa a credencial de cada organização.");
  }
  await upsertConnection(ctx, connector, null, account.user.id, credentials);
  let row = connector;
  if (connector.status === "structured") row = await applyBaseline(ctx, connector);
  await audit(ctx, account, meta, "platform_credentials_saved", row, {
    fields: Object.keys(credentials),
  });
  return present(ctx, row);
}

export async function removePlatformCredentials(
  ctx: HubContext,
  account: SessionAccount,
  key: string,
  meta: RequestMeta,
) {
  manage(account);
  const connector = await loadConnector(ctx.db, key);
  await ctx.db
    .delete(hubConnections)
    .where(
      and(eq(hubConnections.connectorId, connector.id), isNull(hubConnections.organizationId)),
    );
  const row =
    connector.credentialScope === "platform" && connector.status !== "unavailable"
      ? await applyBaseline(ctx, connector)
      : connector;
  await audit(ctx, account, meta, "platform_credentials_removed", row, { status: row.status });
  return present(ctx, row);
}

export async function upsertConnection(
  ctx: HubContext,
  connector: HubConnector,
  organizationId: string | null,
  userId: string,
  input: Record<string, string>,
): Promise<void> {
  const credentials = checkCredentials(connector, input);
  const values = {
    secretReference: await sealSecret(ctx, credentials),
    filledFields: Object.keys(credentials),
    createdByUserId: userId,
    updatedAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx
      .delete(hubConnections)
      .where(
        and(
          eq(hubConnections.connectorId, connector.id),
          organizationId
            ? eq(hubConnections.organizationId, organizationId)
            : isNull(hubConnections.organizationId),
        ),
      );
    await tx
      .insert(hubConnections)
      .values({ connectorId: connector.id, organizationId, ...values });
  });
}

export async function listCourts(ctx: HubContext, account: SessionAccount) {
  read(account);
  await ensureHubCatalog(ctx.db);
  const rows = await ctx.db
    .select({ key: hubConnectors.key, status: hubConnectors.status })
    .from(hubConnectors)
    .where(
      inArray(
        hubConnectors.key,
        COURT_PRESETS.map((court) => court.key),
      ),
    );
  const existing = new Map(rows.map((row) => [row.key, row.status]));
  return {
    items: COURT_PRESETS.map((court) => ({
      key: court.key,
      name: court.name,
      baseUrl: court.baseUrl,
      evidence: court.evidence,
      source: court.source,
      access: court.access,
      queryOnly: court.queryOnly ?? false,
      status: existing.get(court.key) ?? null,
    })),
  };
}

/** Cria o conector do tribunal já com endereço e operações. Continua sujeito à homologação. */
export async function addCourt(ctx: HubContext, account: HubActor, key: string, meta: RequestMeta) {
  requireHubManager(account);
  const court = COURT_PRESETS.find((item) => item.key === key);
  if (!court) throw new AppError("NOT_FOUND", "Tribunal não encontrado no diretório.");
  await ensureHubCatalog(ctx.db);
  const model = await loadConnector(ctx.db, court.system);
  const { operations, limitations } = courtConnector(court);
  return createConnector(
    ctx,
    account,
    {
      key: court.key,
      name: court.name,
      baseUrl: court.baseUrl,
      ownerOrganizationId: null,
      category: model.category,
      modules: model.modules,
      purpose: model.purpose,
      accessMode: model.accessMode,
      protocol: model.protocol,
      officialUrl: court.source,
      docsUrl: model.docsUrl,
      auth: model.auth,
      credentialScope: model.credentialScope,
      operations: operations as z.output<typeof createIntegrationConnectorSchema>["operations"],
      limitations,
      creditsPerCall: model.creditsPerCall,
      costCents: model.costCents,
      priceCents: model.priceCents,
      cacheTtlSeconds: model.cacheTtlSeconds,
      timeoutMs: model.timeoutMs,
      monthlyLimitOrg: model.monthlyLimitOrg,
      monthlyLimitUser: model.monthlyLimitUser,
      planLimits: model.planLimits,
    },
    meta,
  );
}

/** Só metadados de uso: parâmetros e resultados dos clientes não aparecem ao Admin. */
export async function getHubUsage(ctx: HubContext, account: SessionAccount) {
  read(account);
  const month = sql`date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'`;
  const totals = await ctx.db
    .select({
      key: hubConnectors.key,
      name: hubConnectors.name,
      calls: sql<number>`(count(*) filter (where ${hubExecutions.status} <> 'cached'))::int`,
      cached: sql<number>`(count(*) filter (where ${hubExecutions.status} = 'cached'))::int`,
      failed: sql<number>`(count(*) filter (where ${hubExecutions.status} = 'failed'))::int`,
      uncertain: sql<number>`(count(*) filter (where ${hubExecutions.status} = 'uncertain'))::int`,
      credits: sql<number>`coalesce(sum(${hubExecutions.credits}), 0)::int`,
      costCents: sql<number>`coalesce(sum(${hubExecutions.costCents}), 0)::int`,
      priceCents: sql<number>`coalesce(sum(${hubExecutions.priceCents}), 0)::int`,
    })
    .from(hubExecutions)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubExecutions.connectorId))
    .where(and(eq(hubExecutions.mode, "live"), sql`${hubExecutions.startedAt} >= ${month}`))
    .groupBy(hubConnectors.key, hubConnectors.name)
    .orderBy(desc(sql`count(*)`));
  // Disponibilidade medida só por chamadas reais dos últimos 30 dias, testes incluídos.
  const answered = sql`${hubExecutions.status} in ('succeeded', 'failed', 'uncertain')`;
  const health = await ctx.db
    .select({
      key: hubConnectors.key,
      name: hubConnectors.name,
      calls: sql<number>`(count(*) filter (where ${answered}))::int`,
      succeeded: sql<number>`(count(*) filter (where ${hubExecutions.status} = 'succeeded'))::int`,
      medianMs: sql<
        number | null
      >`(percentile_cont(0.5) within group (order by ${hubExecutions.latencyMs}) filter (where ${answered}))::int`,
      lastSuccessAt: sql<
        string | null
      >`to_char(max(${hubExecutions.startedAt}) filter (where ${hubExecutions.status} = 'succeeded') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
      lastFailureAt: sql<
        string | null
      >`to_char(max(${hubExecutions.startedAt}) filter (where ${hubExecutions.status} in ('failed', 'uncertain')) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
      organizations: sql<number>`count(distinct ${hubExecutions.organizationId})::int`,
    })
    .from(hubExecutions)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubExecutions.connectorId))
    .where(sql`${hubExecutions.startedAt} >= now() - interval '30 days'`)
    .groupBy(hubConnectors.key, hubConnectors.name)
    .orderBy(hubConnectors.name);
  const recent = await ctx.db
    .select({
      execution: hubExecutions,
      connectorKey: hubConnectors.key,
      connectorName: hubConnectors.name,
      organizationName: organizations.name,
    })
    .from(hubExecutions)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubExecutions.connectorId))
    .leftJoin(organizations, eq(organizations.id, hubExecutions.organizationId))
    .orderBy(desc(hubExecutions.startedAt))
    .limit(50);
  return {
    totals,
    health: health.filter((row) => row.calls > 0),
    recent: recent.map((row) => ({
      ...serializeExecution(row.execution),
      connectorKey: row.connectorKey,
      connectorName: row.connectorName,
      organizationName: row.organizationName,
    })),
  };
}

export async function listRequestsAdmin(
  ctx: HubContext,
  account: SessionAccount,
  status?: IntegrationRequestStatus,
) {
  read(account);
  const rows = await ctx.db
    .select({ request: hubRequests, organizationName: organizations.name })
    .from(hubRequests)
    .innerJoin(organizations, eq(organizations.id, hubRequests.organizationId))
    .where(status ? eq(hubRequests.status, status) : undefined)
    .orderBy(asc(hubRequests.dueAt))
    .limit(200);
  return {
    items: rows.map((row) => ({
      ...serializeRequest(row.request),
      organizationName: row.organizationName,
    })),
  };
}

export async function reviewRequest(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  input: z.output<typeof reviewIntegrationRequestSchema>,
  meta: RequestMeta,
) {
  manage(account);
  const current = await ctx.db.query.hubRequests.findFirst({ where: eq(hubRequests.id, id) });
  if (!current) throw new AppError("NOT_FOUND", "Solicitação não encontrada.");
  if (!["submitted", "in_review", "needs_info"].includes(current.status)) {
    throw new AppError("CONFLICT", "Esta solicitação já foi decidida.");
  }
  let connectorId: string | null = null;
  if (input.action === "approve") {
    const created = await createConnector(
      ctx,
      account,
      {
        key: input.connectorKey!,
        name: current.systemName,
        category: "custom",
        modules: [],
        purpose: current.purpose.slice(0, 1_000),
        accessMode: "contracted_api",
        protocol:
          current.protocol === "graphql" || current.protocol === "soap" ? current.protocol : "rest",
        officialUrl: null,
        docsUrl: current.docsUrl,
        baseUrl: current.baseUrl,
        auth: { type: "none", fields: [] },
        credentialScope: "none",
        operations: [],
        limitations: null,
        creditsPerCall: 0,
        costCents: 0,
        priceCents: 0,
        cacheTtlSeconds: 0,
        timeoutMs: 15_000,
        monthlyLimitOrg: null,
        monthlyLimitUser: null,
        planLimits: {},
        ownerOrganizationId: current.organizationId,
      },
      meta,
    );
    connectorId = created.connector.id;
  }
  const status = (
    {
      start_review: "in_review",
      request_info: "needs_info",
      approve: "approved",
      reject: "rejected",
    } as const
  )[input.action];
  const now = new Date();
  const decided = status === "approved" || status === "rejected";
  const [row] = await ctx.db
    .update(hubRequests)
    .set({
      status,
      technicalOk: input.technicalOk,
      securityOk: input.securityOk,
      connectorId,
      history: [
        ...current.history,
        { at: now.toISOString(), by: "admin", event: status, notes: input.notes },
      ],
      ...(decided ? { decidedAt: now, decidedByUserId: account.user.id } : {}),
      updatedAt: now,
    })
    .where(and(eq(hubRequests.id, id), eq(hubRequests.status, current.status)))
    .returning();
  if (!row) throw new AppError("CONFLICT", "A solicitação mudou de estado. Atualize a página.");
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId: row.organizationId,
    action: "integration_hub.request_reviewed",
    resourceType: "hub_request",
    resourceId: row.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { status, technicalOk: input.technicalOk, securityOk: input.securityOk },
  });
  return { request: serializeRequest(row) };
}
