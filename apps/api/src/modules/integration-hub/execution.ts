import { executeHubCall, validateHubParams, type HubOutcome, type HubParams } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  billingPlans,
  hubConnections,
  hubConnectors,
  hubExecutions,
  hubResponseCache,
  isUniqueViolation,
  jurisWorkCreditBalances,
  jurisWorkCreditLedger,
  subscriptions,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError, type IntegrationOperation } from "@verasjuris/types";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { getDocumentDownloadStream } from "../documents/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import {
  checkCredentials,
  findConnection,
  isCallable,
  loadConnector,
  loadConnectorForOrganization,
  missingConfiguration,
  openSecret,
  sealSecret,
  type HubConnector,
  type HubContext,
} from "./context.js";

type Tx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
type Execution = typeof hubExecutions.$inferSelect;

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const STALE_RUN_MS = 5 * 60_000;
const REPEAT_WINDOW_MS = 24 * 60 * 60_000;

export type ExecuteInput = {
  params: Record<string, unknown>;
  idempotencyKey?: string;
  confirm?: { credits: number; priceCents: number; externalEffect: boolean; repeat: boolean };
  skipCache: boolean;
};

function findOperation(connector: HubConnector, key: string): IntegrationOperation {
  const operation = connector.operations.find((item) => item.key === key);
  if (!operation) throw new AppError("NOT_FOUND", "Operação não encontrada nesta integração.");
  return operation;
}

function requireLiveCalls(ctx: HubContext): void {
  if (!ctx.liveCalls) {
    throw new AppError(
      "NOT_CONFIGURED",
      "As chamadas externas estão desligadas na plataforma. Nenhuma consulta foi feita.",
    );
  }
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, node: unknown) =>
    node && typeof node === "object" && !Array.isArray(node)
      ? Object.fromEntries(Object.entries(node).sort(([a], [b]) => (a < b ? -1 : 1)))
      : node,
  );
}

/** Troca o ID do documento pelo conteúdo, respeitando a permissão de quem pediu. */
async function attachDocuments(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  operation: IntegrationOperation,
  params: HubParams,
): Promise<HubParams> {
  const out = { ...params };
  let total = 0;
  for (const def of operation.params) {
    const documentId = params[def.key];
    if (def.type !== "document" || typeof documentId !== "string") continue;
    if (!ctx.deps.storage) {
      throw new AppError("NOT_CONFIGURED", "O armazenamento de documentos não está configurado.");
    }
    const file = await getDocumentDownloadStream(ctx.db, account, organizationId, documentId, {
      storage: ctx.deps.storage,
      malwareScanner: ctx.deps.malwareScanner!,
      maxUploadBytes: ctx.deps.documentMaxUploadBytes ?? MAX_DOCUMENT_BYTES,
    });
    const chunks: Buffer[] = [];
    for await (const chunk of file.stream) {
      const buffer = Buffer.from(chunk as Uint8Array);
      total += buffer.length;
      if (total > MAX_DOCUMENT_BYTES) {
        throw new AppError("VALIDATION_ERROR", "Os documentos somam mais de 10 MB.");
      }
      chunks.push(buffer);
    }
    out[def.key] = Buffer.concat(chunks).toString("base64");
    out[`${def.key}_mime`] = file.contentType;
    out[`${def.key}_name`] = file.filename;
  }
  return out;
}

async function planLimit(
  tx: Tx,
  connector: HubConnector,
  organizationId: string,
): Promise<number | null> {
  if (Object.keys(connector.planLimits).length === 0) return null;
  const rows = await tx
    .select({ key: billingPlans.key })
    .from(subscriptions)
    .innerJoin(billingPlans, eq(billingPlans.id, subscriptions.planId))
    .where(
      and(
        eq(subscriptions.organizationId, organizationId),
        inArray(subscriptions.status, ["active", "trialing"]),
      ),
    );
  const keys = rows.length > 0 ? rows.map((row) => row.key) : ["free"];
  const limits = keys.flatMap((key) => connector.planLimits[key] ?? []);
  return limits.length > 0 ? Math.max(...limits) : null;
}

async function assertWithinLimits(
  tx: Tx,
  connector: HubConnector,
  organizationId: string,
  userId: string,
): Promise<void> {
  const [usage] = await tx
    .select({
      organization: sql<number>`count(*)::int`,
      user: sql<number>`(count(*) filter (where ${hubExecutions.userId} = ${userId}))::int`,
    })
    .from(hubExecutions)
    .where(
      and(
        eq(hubExecutions.connectorId, connector.id),
        eq(hubExecutions.organizationId, organizationId),
        inArray(hubExecutions.status, ["running", "succeeded", "uncertain"]),
        sql`${hubExecutions.startedAt} >= date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'`,
      ),
    );
  const checks: Array<[number | null, number, string]> = [
    [connector.monthlyLimitUser, usage?.user ?? 0, "do seu usuário"],
    [connector.monthlyLimitOrg, usage?.organization ?? 0, "da organização"],
    [await planLimit(tx, connector, organizationId), usage?.organization ?? 0, "do seu plano"],
  ];
  for (const [limit, used, label] of checks) {
    if (limit !== null && used >= limit) {
      throw new AppError(
        "RATE_LIMIT",
        `O limite mensal ${label} para ${connector.name} foi atingido (${used} de ${limit}).`,
      );
    }
  }
}

async function moveCredits(
  tx: Tx,
  execution: Pick<Execution, "id">,
  connector: HubConnector,
  organizationId: string,
  userId: string,
  kind: "reserve" | "release",
  quantity: number,
): Promise<void> {
  const [balance] = await tx
    .select()
    .from(jurisWorkCreditBalances)
    .where(
      and(
        eq(jurisWorkCreditBalances.organizationId, organizationId),
        eq(jurisWorkCreditBalances.userId, userId),
      ),
    )
    .for("update")
    .limit(1);
  const reserve = kind === "reserve";
  if (!balance || (reserve && balance.balance < quantity)) {
    throw new AppError(
      "CONFLICT",
      `Créditos insuficientes: a operação usa ${quantity} e você tem ${balance?.balance ?? 0}.`,
    );
  }
  await tx.insert(jurisWorkCreditLedger).values({
    organizationId,
    userId,
    eventType: reserve ? "reserved" : "released",
    direction: reserve ? "debit" : "credit",
    quantity,
    reason: `${reserve ? "Uso" : "Devolução"} da integração ${connector.name}`,
    idempotencyKey: `hub-${kind}:${execution.id}`,
    actorUserId: userId,
    metadata: { source: "integration_hub", executionId: execution.id, connector: connector.key },
  });
  await tx
    .update(jurisWorkCreditBalances)
    .set({
      balance: balance.balance + (reserve ? -quantity : quantity),
      updatedAt: new Date(),
    })
    .where(eq(jurisWorkCreditBalances.id, balance.id));
}

export function serializeExecution(row: Execution) {
  return {
    id: row.id,
    operationKey: row.operationKey,
    mode: row.mode,
    status: row.status,
    httpStatus: row.httpStatus,
    latencyMs: row.latencyMs,
    errorCode: row.errorCode,
    message: row.message,
    credits: row.credits,
    priceCents: row.priceCents,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

type CachedPayload = Pick<HubOutcome, "output" | "data">;

function confirmationError(
  connector: HubConnector,
  operation: IntegrationOperation,
  credits: number,
  priceCents: number,
): AppError {
  const parts: string[] = [];
  if (credits > 0) parts.push(`${credits} crédito(s)`);
  if (priceCents > 0) {
    parts.push((priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
  }
  const cost = parts.length > 0 ? `Custo: ${parts.join(" e ")}. ` : "";
  const effect = operation.mutating
    ? `Esta operação produz efeito em ${connector.name} e não pode ser desfeita por aqui. `
    : "";
  return new AppError("CONFLICT", `${cost}${effect}Confirme para continuar.`, [
    { path: "confirm.credits", message: String(credits) },
    { path: "confirm.priceCents", message: String(priceCents) },
    { path: "confirm.externalEffect", message: String(operation.mutating) },
  ]);
}

export async function executeForOrganization(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  connectorKey: string,
  operationKey: string,
  input: ExecuteInput,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.manage");
  const userId = account.user.id;
  const connector = await loadConnectorForOrganization(ctx.db, connectorKey, organizationId);
  if (!isCallable(connector)) {
    throw new AppError("CONFLICT", "Este sistema é usado pelo site oficial, sem chamada direta.");
  }
  if (connector.status !== "operational") {
    throw new AppError("NOT_CONFIGURED", "Esta integração ainda não está operacional.");
  }
  const operation = findOperation(connector, operationKey);
  if (!connector.operationTests[operation.key]) {
    throw new AppError("NOT_CONFIGURED", "Esta operação ainda não foi homologada.");
  }
  requireLiveCalls(ctx);
  if (operation.mutating && !input.idempotencyKey) {
    throw new AppError("VALIDATION_ERROR", "Informe a chave de idempotência desta operação.");
  }

  const params = await attachDocuments(
    ctx,
    account,
    organizationId,
    operation,
    validateHubParams(operation, input.params),
  );
  const requestHash = ctx.hash(`${connector.id}:${operation.key}:${stableJson(params)}`);

  if (input.idempotencyKey) {
    const previous = await ctx.db.query.hubExecutions.findFirst({
      where: and(
        eq(hubExecutions.organizationId, organizationId),
        eq(hubExecutions.connectorId, connector.id),
        eq(hubExecutions.idempotencyKey, input.idempotencyKey),
      ),
    });
    if (previous) {
      if (previous.requestHash !== requestHash || previous.operationKey !== operation.key) {
        throw new AppError("CONFLICT", "Esta chave já foi usada em outro envio.");
      }
      if (previous.status === "running") {
        throw new AppError("CONFLICT", "Este envio ainda está em andamento.");
      }
      return {
        execution: serializeExecution(previous),
        output: previous.outputReference
          ? await openSecret<Record<string, unknown>>(ctx, previous.outputReference)
          : null,
        data: null,
        replayed: true,
        cached: false,
      };
    }
  }

  const cacheable = !operation.mutating && connector.cacheTtlSeconds > 0;
  if (cacheable && !input.skipCache) {
    const hit = await ctx.db.query.hubResponseCache.findFirst({
      where: and(
        eq(hubResponseCache.organizationId, organizationId),
        eq(hubResponseCache.connectorId, connector.id),
        eq(hubResponseCache.requestHash, requestHash),
        gt(hubResponseCache.expiresAt, new Date()),
      ),
    });
    if (hit) {
      const payload = await openSecret<CachedPayload>(ctx, hit.payloadReference);
      const now = new Date();
      const [row] = await ctx.db
        .insert(hubExecutions)
        .values({
          connectorId: connector.id,
          organizationId,
          userId,
          operationKey: operation.key,
          status: "cached",
          requestHash,
          startedAt: now,
          finishedAt: now,
        })
        .returning();
      return {
        execution: serializeExecution(row!),
        ...payload,
        replayed: false,
        cached: true,
        fetchedAt: hit.fetchedAt.toISOString(),
      };
    }
  }

  const { credentials, own } = await resolveCredentials(ctx, connector, organizationId);
  // Contrato próprio da organização: o fornecedor cobra dela, não do VerasJuris.
  const costCents = own ? 0 : connector.costCents;
  const priceCents = own ? 0 : connector.priceCents;
  const credits = connector.creditsPerCall;
  if (credits > 0 || priceCents > 0 || operation.mutating) {
    const ok =
      input.confirm?.credits === credits &&
      input.confirm.priceCents === priceCents &&
      (!operation.mutating || input.confirm.externalEffect);
    if (!ok) throw confirmationError(connector, operation, credits, priceCents);
  }
  // O resultado de um ato externo é guardado cifrado: sem chave, nem começa.
  if (operation.mutating) await sealSecret(ctx, {});

  const execution = await startExecution(ctx, {
    connector,
    operation,
    organizationId,
    userId,
    requestHash,
    idempotencyKey: input.idempotencyKey ?? null,
    credits,
    costCents,
    priceCents,
    allowRepeat: input.confirm?.repeat ?? false,
  });

  const began = Date.now();
  let outcome: HubOutcome;
  try {
    outcome = await executeHubCall(
      {
        baseUrl: connector.baseUrl!,
        auth: connector.auth,
        operation,
        params,
        credentials,
        timeoutMs: connector.timeoutMs,
      },
      ctx.transport,
    );
  } catch {
    outcome = {
      status: operation.mutating ? "uncertain" : "failed",
      httpStatus: null,
      errorCode: "INTERNAL",
      message: operation.mutating
        ? "Não foi possível confirmar o envio. Confira no sistema oficial antes de repetir."
        : "Não foi possível concluir a consulta.",
      output: null,
      data: null,
    };
  }

  const finished = await finishExecution(ctx, {
    execution,
    connector,
    operation,
    outcome,
    organizationId,
    userId,
    latencyMs: Date.now() - began,
    usedOwnCredentials: own,
    meta,
  });

  if (cacheable && outcome.status === "succeeded") {
    await saveCache(ctx, connector, organizationId, requestHash, {
      output: outcome.output,
      data: outcome.data,
    });
  }
  return {
    execution: serializeExecution(finished),
    output: outcome.output,
    data: operation.mutating ? null : outcome.data,
    replayed: false,
    cached: false,
  };
}

async function resolveCredentials(
  ctx: HubContext,
  connector: HubConnector,
  organizationId: string,
): Promise<{ credentials: Record<string, string>; own: boolean }> {
  if (connector.credentialScope === "none") return { credentials: {}, own: false };
  if (connector.credentialScope !== "platform") {
    const own = await findConnection(ctx.db, connector.id, organizationId);
    if (own) return { credentials: await openSecret(ctx, own.secretReference), own: true };
  }
  if (connector.credentialScope !== "organization") {
    const platform = await findConnection(ctx.db, connector.id, null);
    if (platform) {
      return { credentials: await openSecret(ctx, platform.secretReference), own: false };
    }
  }
  throw new AppError("NOT_CONFIGURED", `Cadastre a credencial de ${connector.name} para usar.`);
}

async function startExecution(
  ctx: HubContext,
  input: {
    connector: HubConnector;
    operation: IntegrationOperation;
    organizationId: string;
    userId: string;
    requestHash: string;
    idempotencyKey: string | null;
    credits: number;
    costCents: number;
    priceCents: number;
    allowRepeat: boolean;
  },
): Promise<Execution> {
  const { connector, operation, organizationId, userId, requestHash } = input;
  try {
    return await ctx.db.transaction(async (tx) => {
      // Serializa por organização e conector: limites não são furados em paralelo.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`hub:${organizationId}:${connector.id}`}, 0))`,
      );
      // Execução interrompida (queda do servidor): libera a trava sem afirmar falha.
      await tx
        .update(hubExecutions)
        .set({
          lockKey: null,
          status: sql`case when ${hubExecutions.mutating} then 'uncertain'::hub_execution_status else 'failed'::hub_execution_status end`,
          errorCode: "INTERRUPTED",
          finishedAt: new Date(),
        })
        .where(
          and(
            eq(hubExecutions.organizationId, organizationId),
            eq(hubExecutions.connectorId, connector.id),
            eq(hubExecutions.status, "running"),
            lt(hubExecutions.startedAt, new Date(Date.now() - STALE_RUN_MS)),
          ),
        );
      if (operation.mutating && !input.allowRepeat) {
        const twin = await tx.query.hubExecutions.findFirst({
          where: and(
            eq(hubExecutions.organizationId, organizationId),
            eq(hubExecutions.connectorId, connector.id),
            eq(hubExecutions.requestHash, requestHash),
            inArray(hubExecutions.status, ["succeeded", "uncertain"]),
            gt(hubExecutions.startedAt, new Date(Date.now() - REPEAT_WINDOW_MS)),
          ),
        });
        if (twin) {
          throw new AppError(
            "CONFLICT",
            "Um envio igual já foi feito nas últimas 24 horas. Confira o histórico e o sistema oficial.",
            [{ path: "confirm.repeat", message: "true" }],
          );
        }
      }
      await assertWithinLimits(tx, connector, organizationId, userId);
      const [row] = await tx
        .insert(hubExecutions)
        .values({
          connectorId: connector.id,
          organizationId,
          userId,
          operationKey: operation.key,
          mutating: operation.mutating,
          requestHash,
          idempotencyKey: input.idempotencyKey,
          lockKey: `${organizationId}:${requestHash}`,
          credits: input.credits,
          costCents: input.costCents,
          priceCents: input.priceCents,
        })
        .returning();
      if (input.credits > 0) {
        await moveCredits(tx, row!, connector, organizationId, userId, "reserve", input.credits);
      }
      return row!;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("CONFLICT", "Esta mesma solicitação já está em andamento.");
    }
    throw error;
  }
}

async function finishExecution(
  ctx: HubContext,
  input: {
    execution: Execution;
    connector: HubConnector;
    operation: IntegrationOperation;
    outcome: HubOutcome;
    organizationId: string;
    userId: string;
    latencyMs: number;
    usedOwnCredentials: boolean;
    meta: RequestMeta;
  },
): Promise<Execution> {
  const { execution, connector, operation, outcome, organizationId, userId } = input;
  // Só a falha certa devolve créditos; resultado incerto pode ter sido cobrado.
  const refund = outcome.status === "failed";
  const outputReference =
    operation.mutating && outcome.output ? await sealSecret(ctx, outcome.output) : null;
  return ctx.db.transaction(async (tx) => {
    const [row] = await tx
      .update(hubExecutions)
      .set({
        status: outcome.status,
        lockKey: null,
        httpStatus: outcome.httpStatus,
        latencyMs: input.latencyMs,
        errorCode: outcome.errorCode,
        message: outcome.message,
        outputReference,
        finishedAt: new Date(),
        ...(refund ? { credits: 0, costCents: 0, priceCents: 0 } : {}),
      })
      .where(eq(hubExecutions.id, execution.id))
      .returning();
    if (refund && execution.credits > 0) {
      await moveCredits(
        tx,
        execution,
        connector,
        organizationId,
        userId,
        "release",
        execution.credits,
      );
    }
    if (input.usedOwnCredentials) {
      await tx
        .update(hubConnections)
        .set({ lastUsedAt: new Date() })
        .where(
          and(
            eq(hubConnections.connectorId, connector.id),
            eq(hubConnections.organizationId, organizationId),
          ),
        );
    }
    await recordAudit(tx, {
      actorUserId: userId,
      organizationId,
      action: "integration_hub.executed",
      resourceType: "hub_execution",
      resourceId: execution.id,
      source: "api",
      requestId: input.meta.requestId,
      ip: input.meta.ip,
      after: {
        connector: connector.key,
        operation: operation.key,
        status: outcome.status,
        externalEffect: operation.mutating,
      },
    });
    return row!;
  });
}

async function saveCache(
  ctx: HubContext,
  connector: HubConnector,
  organizationId: string,
  requestHash: string,
  payload: CachedPayload,
): Promise<void> {
  let payloadReference: string;
  try {
    payloadReference = await sealSecret(ctx, payload);
  } catch {
    return; // Sem criptografia não há cache; a resposta já foi entregue.
  }
  const fetchedAt = new Date();
  const expiresAt = new Date(fetchedAt.getTime() + connector.cacheTtlSeconds * 1000);
  await ctx.db.delete(hubResponseCache).where(lt(hubResponseCache.expiresAt, fetchedAt));
  await ctx.db
    .insert(hubResponseCache)
    .values({
      connectorId: connector.id,
      organizationId,
      requestHash,
      payloadReference,
      fetchedAt,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: [
        hubResponseCache.organizationId,
        hubResponseCache.connectorId,
        hubResponseCache.requestHash,
      ],
      set: { payloadReference, fetchedAt, expiresAt },
    });
}

export type TestInput = {
  params: Record<string, unknown>;
  documents: Record<string, { name: string; mime: string; base64: string }>;
  credentials?: Record<string, string>;
  confirmExternalEffect: boolean;
};

/** Teste real do Admin: uma chamada, sem créditos. O sucesso libera a homologação. */
export async function testOperation(
  ctx: HubContext,
  account: SessionAccount,
  connectorKey: string,
  operationKey: string,
  input: TestInput,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.integrations.manage");
  const connector = await loadConnector(ctx.db, connectorKey);
  const operation = findOperation(connector, operationKey);
  const platform = await findConnection(ctx.db, connector.id, null);
  const missing = missingConfiguration(connector, Boolean(platform || input.credentials));
  if (!isCallable(connector) || missing.length > 0) {
    throw new AppError("CONFLICT", `Falta configurar: ${missing.join(", ") || "modo de API"}.`);
  }
  requireLiveCalls(ctx);
  if (operation.mutating && !input.confirmExternalEffect) {
    throw new AppError(
      "CONFLICT",
      "Este teste produz efeito real no sistema externo. Use o ambiente de homologação do fornecedor e confirme.",
      [{ path: "confirmExternalEffect", message: "true" }],
    );
  }
  const credentials = input.credentials
    ? checkCredentials(connector, input.credentials)
    : platform
      ? await openSecret<Record<string, string>>(ctx, platform.secretReference)
      : {};
  if (connector.credentialScope !== "none" && Object.keys(credentials).length === 0) {
    throw new AppError("VALIDATION_ERROR", "Informe uma credencial para o teste.");
  }

  const raw: Record<string, unknown> = { ...input.params };
  for (const [key, file] of Object.entries(input.documents)) raw[key] = file.base64;
  const params = validateHubParams(operation, raw);
  for (const [key, file] of Object.entries(input.documents)) {
    params[`${key}_mime`] = file.mime;
    params[`${key}_name`] = file.name;
  }

  const startedAt = new Date();
  const outcome = await executeHubCall(
    {
      baseUrl: connector.baseUrl!,
      auth: connector.auth,
      operation,
      params,
      credentials,
      timeoutMs: connector.timeoutMs,
    },
    ctx.transport,
  );
  const finishedAt = new Date();
  await ctx.db.insert(hubExecutions).values({
    connectorId: connector.id,
    userId: account.user.id,
    operationKey: operation.key,
    mode: "test",
    mutating: operation.mutating,
    status: outcome.status,
    requestHash: ctx.hash(stableJson(params)),
    httpStatus: outcome.httpStatus,
    latencyMs: finishedAt.getTime() - startedAt.getTime(),
    errorCode: outcome.errorCode,
    message: outcome.message,
    startedAt,
    finishedAt,
  });
  if (outcome.status === "succeeded") {
    // Só vale se a definição testada ainda for a atual.
    await ctx.db
      .update(hubConnectors)
      .set({
        // Definição do catálogo já completa passa a "configurada" ao provar que funciona.
        status: sql`case when ${hubConnectors.status} = 'structured' then 'configured'::hub_connector_status else ${hubConnectors.status} end`,
        operationTests: sql`${hubConnectors.operationTests} || ${JSON.stringify({ [operation.key]: finishedAt.toISOString() })}::jsonb`,
      })
      .where(
        and(
          eq(hubConnectors.id, connector.id),
          sql`date_trunc('milliseconds', ${hubConnectors.updatedAt}) = ${connector.updatedAt.toISOString()}::timestamptz`,
        ),
      );
  }
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    action: "integration_hub.tested",
    resourceType: "hub_connector",
    resourceId: connector.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { connector: connector.key, operation: operation.key, status: outcome.status },
  });
  return {
    status: outcome.status,
    httpStatus: outcome.httpStatus,
    errorCode: outcome.errorCode,
    message: outcome.message,
    latencyMs: finishedAt.getTime() - startedAt.getTime(),
    output: outcome.output,
    preview: outcome.data === null ? null : JSON.stringify(outcome.data, null, 2).slice(0, 4_000),
  };
}
