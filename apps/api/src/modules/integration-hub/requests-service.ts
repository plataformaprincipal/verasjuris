import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import { hubRequests } from "@verasjuris/database";
import { AppError, INTEGRATION_REQUEST_SLA_HOURS } from "@verasjuris/types";
import type { createIntegrationRequestSchema } from "@verasjuris/validation";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import type { HubContext } from "./context.js";

type Row = typeof hubRequests.$inferSelect;
const OPEN = ["submitted", "in_review", "needs_info"] as const;
const MAX_OPEN_REQUESTS = 10;

const deadline = () => new Date(Date.now() + INTEGRATION_REQUEST_SLA_HOURS * 60 * 60_000);

export function serializeRequest(row: Row) {
  const waitingAdmin = row.status === "submitted" || row.status === "in_review";
  return {
    id: row.id,
    systemName: row.systemName,
    purpose: row.purpose,
    protocol: row.protocol,
    baseUrl: row.baseUrl,
    docsUrl: row.docsUrl,
    authDescription: row.authDescription,
    desiredOperations: row.desiredOperations,
    handlesPersonalData: row.handlesPersonalData,
    expectedMonthlyCalls: row.expectedMonthlyCalls,
    status: row.status,
    dueAt: waitingAdmin ? row.dueAt.toISOString() : null,
    overdue: waitingAdmin && row.dueAt.getTime() < Date.now(),
    technicalOk: row.technicalOk,
    securityOk: row.securityOk,
    history: row.history,
    connectorId: row.connectorId,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listRequests(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.read");
  const rows = await ctx.db.query.hubRequests.findMany({
    where: eq(hubRequests.organizationId, organizationId),
    orderBy: desc(hubRequests.createdAt),
    limit: 100,
  });
  return { items: rows.map(serializeRequest) };
}

export async function createRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  input: z.output<typeof createIntegrationRequestSchema>,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.manage");
  const [open] = await ctx.db
    .select({ total: sql<number>`count(*)::int` })
    .from(hubRequests)
    .where(
      and(eq(hubRequests.organizationId, organizationId), inArray(hubRequests.status, [...OPEN])),
    );
  if ((open?.total ?? 0) >= MAX_OPEN_REQUESTS) {
    throw new AppError("RATE_LIMIT", "Há muitas solicitações abertas. Aguarde a análise delas.");
  }
  const [row] = await ctx.db
    .insert(hubRequests)
    .values({
      ...input,
      organizationId,
      requestedByUserId: account.user.id,
      dueAt: deadline(),
    })
    .returning();
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId,
    action: "integration_hub.request_created",
    resourceType: "hub_request",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { systemName: input.systemName },
  });
  return { request: serializeRequest(row!) };
}

async function changeOwnRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  from: ReadonlyArray<Row["status"]>,
  patch: (row: Row) => Partial<typeof hubRequests.$inferInsert>,
) {
  requireOrganizationPermission(account, organizationId, "integration.manage");
  const current = await ctx.db.query.hubRequests.findFirst({
    where: and(eq(hubRequests.id, id), eq(hubRequests.organizationId, organizationId)),
  });
  if (!current) throw new AppError("NOT_FOUND", "Solicitação não encontrada.");
  if (!from.includes(current.status)) {
    throw new AppError("CONFLICT", "Esta solicitação não aceita essa ação agora.");
  }
  const [row] = await ctx.db
    .update(hubRequests)
    .set({ ...patch(current), updatedAt: new Date() })
    .where(and(eq(hubRequests.id, id), eq(hubRequests.status, current.status)))
    .returning();
  if (!row) throw new AppError("CONFLICT", "A solicitação mudou de estado. Atualize a página.");
  return { request: serializeRequest(row) };
}

/** A resposta devolve a solicitação ao Admin e reinicia o prazo de análise. */
export function replyRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  message: string,
) {
  return changeOwnRequest(ctx, account, organizationId, id, ["needs_info"], (row) => ({
    status: "submitted",
    dueAt: deadline(),
    history: [
      ...row.history,
      { at: new Date().toISOString(), by: "user", event: "replied", notes: message },
    ],
  }));
}

export function cancelRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  return changeOwnRequest(ctx, account, organizationId, id, OPEN, () => ({ status: "cancelled" }));
}
