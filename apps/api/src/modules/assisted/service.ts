import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  assistedDeadlines,
  assistedGuides,
  assistedRequests,
  documents,
  legalMatters,
  lookupRecords,
  notifications,
  partnerAccounts,
  partnerCases,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import {
  calculateDeadlineDueAt,
  NationalAdministrativeHolidayCalendar,
} from "@verasjuris/notifications";
import { AppError } from "@verasjuris/types";
import {
  ASSISTED_GUIDES,
  assistedGuideSchema,
  getDefaultGuide,
  LOOKUP_SOURCES,
  parseInput,
  type assistedRequirementSchema,
  type AssistedDeadline,
  type AssistedGuide,
  type AssistedOutcome,
  type createAssistedRequestSchema,
  type fileAssistedRequestSchema,
  type saveLookupSchema,
  type updateAssistedRequestSchema,
} from "@verasjuris/validation";
import { and, asc, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import type { z } from "zod";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { openSecret, sealSecret, type HubContext } from "../integration-hub/context.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";

type Request = typeof assistedRequests.$inferSelect;
const DAY_MS = 86_400_000;
const holidays = new NationalAdministrativeHolidayCalendar();

const canRead = (account: SessionAccount, organizationId: string) =>
  requireOrganizationPermission(account, organizationId, "administrative_process.read");
const canWrite = (account: SessionAccount, organizationId: string) =>
  requireOrganizationPermission(account, organizationId, "administrative_process.manage_requests");

/** Roteiro do sistema com a edição do Admin por cima. Edição inválida nunca chega ao usuário. */
async function loadGuides(db: AppDatabase) {
  const edits = new Map((await db.query.assistedGuides.findMany()).map((row) => [row.key, row]));
  return ASSISTED_GUIDES.map((original) => {
    const edit = edits.get(original.key);
    const parsed = edit?.content ? assistedGuideSchema.safeParse(edit.content) : null;
    return {
      guide: parsed?.success ? parsed.data : original,
      active: edit?.active ?? true,
      edited: Boolean(parsed?.success),
      updatedAt: edit?.updatedAt.toISOString() ?? null,
    };
  });
}

async function loadService(db: AppDatabase, guideKey: string, serviceKey: string) {
  const entry = (await loadGuides(db)).find((item) => item.guide.key === guideKey);
  const service = entry?.guide.services.find((item) => item.key === serviceKey);
  if (!entry || !service) throw new AppError("NOT_FOUND", "Roteiro não encontrado.");
  return { ...entry, service };
}

export async function listGuides(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
): Promise<{ items: AssistedGuide[] }> {
  canRead(account, organizationId);
  return {
    items: (await loadGuides(db)).filter((item) => item.active).map((item) => item.guide),
  };
}

async function requireRequest(db: AppDatabase, organizationId: string, id: string) {
  const row = await db.query.assistedRequests.findFirst({
    where: and(eq(assistedRequests.id, id), eq(assistedRequests.organizationId, organizationId)),
  });
  if (!row) throw new AppError("NOT_FOUND", "Pedido não encontrado.");
  return row;
}

async function assertMatter(
  db: AppDatabase,
  organizationId: string,
  id: string | null | undefined,
) {
  if (!id) return;
  const found = await db.query.legalMatters.findFirst({
    where: and(eq(legalMatters.id, id), eq(legalMatters.organizationId, organizationId)),
    columns: { id: true },
  });
  if (!found) throw new AppError("VALIDATION_ERROR", "Escolha um caso desta organização.");
}

async function assertDocuments(
  db: AppDatabase,
  organizationId: string,
  ids: Array<string | null | undefined>,
) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return;
  const found = await db.query.documents.findMany({
    where: and(inArray(documents.id, wanted), eq(documents.organizationId, organizationId)),
    columns: { id: true },
  });
  if (found.length !== wanted.length) {
    throw new AppError("VALIDATION_ERROR", "Escolha um documento desta organização.");
  }
}

const summary = (row: Request) => ({
  id: row.id,
  guideKey: row.guideKey,
  serviceKey: row.serviceKey,
  title: row.title,
  actingAs: row.actingAs,
  status: row.status,
  outcome: row.outcome,
  protocolNumber: row.protocolNumber,
  protocolDate: row.protocolDate,
  legalMatterId: row.legalMatterId,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

async function detail(ctx: HubContext, row: Request) {
  const [deadlines, lawyerCase] = await Promise.all([
    ctx.db.query.assistedDeadlines.findMany({
      where: eq(assistedDeadlines.requestId, row.id),
      orderBy: asc(assistedDeadlines.dueOn),
    }),
    ctx.db.query.partnerCases.findFirst({
      where: eq(partnerCases.requestId, row.id),
      orderBy: desc(partnerCases.createdAt),
    }),
  ]);
  const lawyer = lawyerCase?.partnerUserId
    ? (
        await ctx.db
          .select({
            name: partnerAccounts.professionalName,
            oabNumber: partnerAccounts.oabNumber,
            oabState: partnerAccounts.oabState,
            email: users.email,
          })
          .from(partnerAccounts)
          .innerJoin(users, eq(users.id, partnerAccounts.userId))
          .where(eq(partnerAccounts.userId, lawyerCase.partnerUserId))
      )[0]
    : undefined;
  return {
    request: {
      ...summary(row),
      answers: row.answersReference
        ? await openSecret<Record<string, string>>(ctx, row.answersReference)
        : {},
      documents: row.documents,
      receiptDocumentId: row.receiptDocumentId,
      deadlines: deadlines.map((item) => ({
        id: item.id,
        label: item.label,
        actor: item.actor,
        basis: item.basis,
        dueOn: item.dueOn,
        doneAt: item.doneAt?.toISOString() ?? null,
      })),
      lawyer: lawyerCase
        ? {
            caseId: lawyerCase.id,
            status: lawyerCase.status,
            sharesDocuments: lawyerCase.shareDocuments,
            mayFile: lawyerCase.filingAuthorizedAt !== null,
            lawyer: lawyer ?? null,
          }
        : null,
    },
  };
}

async function audit(
  db: AppDatabase,
  account: SessionAccount,
  row: Pick<Request, "id" | "organizationId">,
  action: string,
  meta: RequestMeta,
  after: Record<string, unknown> = {},
) {
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: row.organizationId,
    action: `assisted.${action}`,
    resourceType: "assisted_request",
    resourceId: row.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after,
  });
}

export async function listRequests(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  canRead(account, organizationId);
  const rows = await ctx.db.query.assistedRequests.findMany({
    where: eq(assistedRequests.organizationId, organizationId),
    orderBy: desc(assistedRequests.updatedAt),
    limit: 100,
  });
  const pending = rows.length
    ? await ctx.db.query.assistedDeadlines.findMany({
        where: and(
          inArray(
            assistedDeadlines.requestId,
            rows.map((row) => row.id),
          ),
          isNull(assistedDeadlines.doneAt),
          eq(assistedDeadlines.actor, "party"),
        ),
        orderBy: asc(assistedDeadlines.dueOn),
      })
    : [];
  return {
    items: rows.map((row) => ({
      ...summary(row),
      nextDueOn: pending.find((item) => item.requestId === row.id)?.dueOn ?? null,
    })),
  };
}

export async function getRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  canRead(account, organizationId);
  return detail(ctx, await requireRequest(ctx.db, organizationId, id));
}

export async function createRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  input: z.output<typeof createAssistedRequestSchema>,
  meta: RequestMeta,
) {
  canWrite(account, organizationId);
  const { active, service } = await loadService(ctx.db, input.guideKey, input.serviceKey);
  if (!active) throw new AppError("CONFLICT", "Este roteiro está em revisão. Volte mais tarde.");
  await assertMatter(ctx.db, organizationId, input.legalMatterId);
  const [row] = await ctx.db
    .insert(assistedRequests)
    .values({
      organizationId,
      createdByUserId: account.user.id,
      guideKey: input.guideKey,
      serviceKey: input.serviceKey,
      title: service.name,
      actingAs: input.actingAs,
      legalMatterId: input.legalMatterId ?? null,
      documents: service.documents.map((item) => ({
        key: item.key,
        done: false,
        documentId: null,
      })),
    })
    .returning();
  await audit(ctx.db, account, row!, "created", meta, { service: input.serviceKey });
  return detail(ctx, row!);
}

export async function updateRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  input: z.output<typeof updateAssistedRequestSchema>,
) {
  canWrite(account, organizationId);
  const current = await requireRequest(ctx.db, organizationId, id);
  if (current.status === "closed") throw new AppError("CONFLICT", "Este pedido já foi encerrado.");
  await assertMatter(ctx.db, organizationId, input.legalMatterId);
  await assertDocuments(
    ctx.db,
    organizationId,
    (input.documents ?? []).map((item) => item.documentId),
  );
  const [row] = await ctx.db
    .update(assistedRequests)
    .set({
      ...(input.answers ? { answersReference: await sealSecret(ctx, input.answers) } : {}),
      ...(input.documents ? { documents: input.documents } : {}),
      ...(input.legalMatterId === undefined ? {} : { legalMatterId: input.legalMatterId }),
      updatedAt: new Date(),
    })
    .where(eq(assistedRequests.id, id))
    .returning();
  return detail(ctx, row!);
}

/** Último dia do prazo. Dia não útil passa para o próximo dia útil. */
async function dueDate(startOn: string, rule: Pick<AssistedDeadline, "days" | "counting">) {
  const { calculatedDueAt } = await calculateDeadlineDueAt(
    {
      baseDate: new Date(`${startOn}T12:00:00.000Z`),
      ruleType: rule.counting === "business" ? "business_days" : "calendar_days",
      ruleDays: rule.days,
      timezone: "America/Sao_Paulo",
      manualDueAt: null,
    },
    holidays,
  );
  if (!calculatedDueAt) throw new AppError("VALIDATION_ERROR", "Não foi possível contar o prazo.");
  return calculatedDueAt.toISOString().slice(0, 10);
}

function assertPast(date: string) {
  if (date > new Date(Date.now() + DAY_MS / 2).toISOString().slice(0, 10)) {
    throw new AppError("VALIDATION_ERROR", "A data não pode estar no futuro.");
  }
}

/** Registra o protocolo e conta os prazos. Quem chama já conferiu a permissão. */
export async function registerProtocol(
  ctx: HubContext,
  current: Request,
  input: { protocolNumber: string; protocolDate: string; receiptDocumentId?: string | undefined },
): Promise<Request> {
  assertPast(input.protocolDate);
  const { service } = await loadService(ctx.db, current.guideKey, current.serviceKey);
  const rules = service.deadlines.filter((item) => item.from === "protocol");
  const deadlines = await Promise.all(
    rules.map(async (rule) => ({
      requestId: current.id,
      label: rule.label,
      actor: rule.actor,
      basis: rule.basis,
      dueOn: await dueDate(input.protocolDate, rule),
    })),
  );
  return ctx.db.transaction(async (tx) => {
    const [updated] = await tx
      .update(assistedRequests)
      .set({
        status: "filed",
        protocolNumber: input.protocolNumber,
        protocolDate: input.protocolDate,
        receiptDocumentId: input.receiptDocumentId ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(assistedRequests.id, current.id), eq(assistedRequests.status, "preparing")))
      .returning();
    if (!updated) throw new AppError("CONFLICT", "Este pedido já tem protocolo registrado.");
    if (deadlines.length > 0) await tx.insert(assistedDeadlines).values(deadlines);
    return updated;
  });
}

export async function fileRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  input: z.output<typeof fileAssistedRequestSchema>,
  meta: RequestMeta,
) {
  canWrite(account, organizationId);
  assertPast(input.protocolDate);
  const current = await requireRequest(ctx.db, organizationId, id);
  await assertDocuments(ctx.db, organizationId, [input.receiptDocumentId]);
  const row = await registerProtocol(ctx, current, input);
  await audit(ctx.db, account, row, "filed", meta, { protocolDate: input.protocolDate });
  return detail(ctx, row);
}

export async function addRequirement(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  input: z.output<typeof assistedRequirementSchema>,
  meta: RequestMeta,
) {
  canWrite(account, organizationId);
  assertPast(input.receivedOn);
  const current = await requireRequest(ctx.db, organizationId, id);
  if (current.status === "closed") throw new AppError("CONFLICT", "Este pedido já foi encerrado.");
  const dueOn =
    input.dueOn ??
    (await dueDate(input.receivedOn, { days: input.days!, counting: input.counting }));
  if (dueOn < input.receivedOn) {
    throw new AppError("VALIDATION_ERROR", "O prazo final é anterior ao recebimento.");
  }
  await ctx.db.insert(assistedDeadlines).values({
    requestId: id,
    label: input.description,
    actor: "party",
    basis: input.dueOn
      ? "Data informada na exigência."
      : `${input.days} dias ${input.counting === "business" ? "úteis" : "corridos"} a partir do recebimento. Confira na exigência.`,
    dueOn,
  });
  const [row] = await ctx.db
    .update(assistedRequests)
    .set({
      // Antes do protocolo, é só o prazo para apresentar o pedido.
      status: current.status === "preparing" ? "preparing" : "requirement",
      updatedAt: new Date(),
    })
    .where(eq(assistedRequests.id, id))
    .returning();
  await audit(ctx.db, account, row!, "requirement_added", meta, { dueOn });
  return detail(ctx, row!);
}

export async function completeDeadline(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  deadlineId: string,
  meta: RequestMeta,
) {
  canWrite(account, organizationId);
  const current = await requireRequest(ctx.db, organizationId, id);
  const [done] = await ctx.db
    .update(assistedDeadlines)
    .set({ doneAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(assistedDeadlines.id, deadlineId),
        eq(assistedDeadlines.requestId, id),
        isNull(assistedDeadlines.doneAt),
      ),
    )
    .returning();
  if (!done) throw new AppError("CONFLICT", "Este prazo já foi concluído.");
  const open = await ctx.db.query.assistedDeadlines.findFirst({
    where: and(
      eq(assistedDeadlines.requestId, id),
      eq(assistedDeadlines.actor, "party"),
      isNull(assistedDeadlines.doneAt),
    ),
  });
  const status = current.status === "requirement" && !open ? "filed" : current.status;
  const [row] = await ctx.db
    .update(assistedRequests)
    .set({ status, updatedAt: new Date() })
    .where(eq(assistedRequests.id, id))
    .returning();
  await audit(ctx.db, account, row!, "deadline_done", meta, { deadlineId });
  return detail(ctx, row!);
}

export async function closeRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  outcome: AssistedOutcome,
  meta: RequestMeta,
) {
  canWrite(account, organizationId);
  await requireRequest(ctx.db, organizationId, id);
  const now = new Date();
  await ctx.db
    .update(assistedDeadlines)
    .set({ doneAt: now, updatedAt: now })
    .where(and(eq(assistedDeadlines.requestId, id), isNull(assistedDeadlines.doneAt)));
  const [row] = await ctx.db
    .update(assistedRequests)
    .set({ status: "closed", outcome, updatedAt: now })
    .where(eq(assistedRequests.id, id))
    .returning();
  await audit(ctx.db, account, row!, "closed", meta, { outcome });
  return detail(ctx, row!);
}

/** Só rascunho pode ser apagado: pedido protocolado é histórico. */
export async function deleteRequest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  canWrite(account, organizationId);
  const [row] = await ctx.db
    .delete(assistedRequests)
    .where(
      and(
        eq(assistedRequests.id, id),
        eq(assistedRequests.organizationId, organizationId),
        eq(assistedRequests.status, "preparing"),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Só um pedido em preparação pode ser descartado.");
  await audit(ctx.db, account, row, "deleted", meta);
  return { deleted: true };
}

const NOTICES = [7, 3, 1, 0];

/** Avisa quem criou o pedido 7, 3 e 1 dia antes e no próprio dia. */
export async function notifyAssistedDeadlines(db: AppDatabase): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db
    .select({ deadline: assistedDeadlines, request: assistedRequests })
    .from(assistedDeadlines)
    .innerJoin(assistedRequests, eq(assistedRequests.id, assistedDeadlines.requestId))
    .where(
      and(
        isNull(assistedDeadlines.doneAt),
        lte(assistedDeadlines.dueOn, new Date(Date.now() + 8 * DAY_MS).toISOString().slice(0, 10)),
      ),
    );
  let sent = 0;
  for (const { deadline, request } of rows) {
    const left = Math.round((Date.parse(deadline.dueOn) - Date.parse(today)) / DAY_MS);
    const notice = NOTICES.filter((days) => left <= days).at(-1);
    if (notice === undefined) continue;
    if (deadline.noticeDays !== null && deadline.noticeDays <= notice) continue;
    // Prazo do órgão só interessa quando termina: aí cabe cobrar resposta.
    if (deadline.actor === "party" || left <= 0) {
      const when = left < 0 ? "venceu" : left === 0 ? "vence hoje" : `vence em ${left} dia(s)`;
      await db.insert(notifications).values({
        organizationId: request.organizationId,
        userId: request.createdByUserId,
        type: "assisted.deadline",
        title:
          deadline.actor === "party" ? `Prazo ${when}: ${request.title}` : `Sem resposta do órgão?`,
        message:
          deadline.actor === "party"
            ? deadline.label.slice(0, 300)
            : `${request.title}: ${deadline.label} terminou. Confira o andamento no site oficial.`,
        resourceType: "assisted_request",
        resourceId: request.id,
      });
      sent += 1;
    }
    await db
      .update(assistedDeadlines)
      .set({ noticeDays: notice })
      .where(eq(assistedDeadlines.id, deadline.id));
  }
  return sent;
}

// ------------------------------------------------------------------ Consultas

export async function listLookups(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
) {
  canRead(account, organizationId);
  const rows = await db.query.lookupRecords.findMany({
    where: eq(lookupRecords.organizationId, organizationId),
    orderBy: desc(lookupRecords.createdAt),
    limit: 100,
  });
  return {
    sources: LOOKUP_SOURCES,
    items: rows.map(({ organizationId: _org, createdAt, updatedAt: _updated, ...row }) => ({
      ...row,
      createdAt: createdAt.toISOString(),
    })),
  };
}

export async function saveLookup(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  input: z.output<typeof saveLookupSchema>,
  meta: RequestMeta,
) {
  canWrite(account, organizationId);
  if (!LOOKUP_SOURCES.some((item) => item.key === input.sourceKey)) {
    throw new AppError("NOT_FOUND", "Fonte de consulta não encontrada.");
  }
  await assertMatter(db, organizationId, input.legalMatterId);
  await assertDocuments(db, organizationId, [input.documentId]);
  const [row] = await db
    .insert(lookupRecords)
    .values({ organizationId, createdByUserId: account.user.id, ...input })
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId,
    action: "lookup.saved",
    resourceType: "lookup_record",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { source: input.sourceKey },
  });
  return { id: row!.id };
}

export async function deleteLookup(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  canWrite(account, organizationId);
  const [row] = await db
    .delete(lookupRecords)
    .where(and(eq(lookupRecords.id, id), eq(lookupRecords.organizationId, organizationId)))
    .returning({ id: lookupRecords.id });
  if (!row) throw new AppError("NOT_FOUND", "Consulta não encontrada.");
  return { deleted: true };
}

// ---------------------------------------------------------------------- Admin

export async function listGuidesAdmin(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.integrations.read");
  return { items: await loadGuides(db) };
}

export async function saveGuide(
  db: AppDatabase,
  account: SessionAccount,
  key: string,
  input: { active: boolean; guide?: unknown },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.integrations.manage");
  if (!getDefaultGuide(key)) throw new AppError("NOT_FOUND", "Roteiro não encontrado.");
  const guide =
    input.guide === undefined
      ? undefined
      : { ...parseInput(assistedGuideSchema, input.guide), key };
  const values = {
    active: input.active,
    ...(guide ? { content: guide } : {}),
    updatedByUserId: account.user.id,
    updatedAt: new Date(),
  };
  await db
    .insert(assistedGuides)
    .values({ key, ...values })
    .onConflictDoUpdate({ target: assistedGuides.key, set: values });
  await auditGuide(db, account, key, "saved", meta, { active: input.active });
  return { item: (await loadGuides(db)).find((item) => item.guide.key === key)! };
}

export async function restoreGuide(
  db: AppDatabase,
  account: SessionAccount,
  key: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.integrations.manage");
  if (!getDefaultGuide(key)) throw new AppError("NOT_FOUND", "Roteiro não encontrado.");
  await db.delete(assistedGuides).where(eq(assistedGuides.key, key));
  await auditGuide(db, account, key, "restored", meta);
  return { item: (await loadGuides(db)).find((item) => item.guide.key === key)! };
}

async function auditGuide(
  db: AppDatabase,
  account: SessionAccount,
  key: string,
  action: string,
  meta: RequestMeta,
  after: Record<string, unknown> = {},
) {
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: null,
    action: `assisted.guide_${action}`,
    resourceType: "assisted_guide",
    resourceId: null,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { guide: key, ...after },
  });
}
