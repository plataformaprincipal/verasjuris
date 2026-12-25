/** Serviços contratados: etapas, encontros, entrega e aceite. A conversa usa o canal de atendimento. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  aiUsage,
  auditEvents,
  dataImports,
  organizations,
  serviceJobs,
  serviceSessions,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import type { EmailProvider } from "@verasjuris/email";
import { AppError } from "@verasjuris/types";
import { SERVICE_TEMPLATES } from "@verasjuris/validation";
import { and, asc, count, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { membershipOf } from "../ai/shared.js";
import type { RequestMeta } from "../auth/service.js";
import { dispatchTransactionalEmail } from "../email/dispatch.js";
import { notifyUser, sendMessage, supportReply } from "../inbox/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { planUsage } from "../store/quota.js";

export type ServiceDeps = { db: AppDatabase; email?: EmailProvider; webOrigin?: string };
type Job = typeof serviceJobs.$inferSelect;
type Session = typeof serviceSessions.$inferSelect;

const sessionView = (row: Session) => ({
  id: row.id,
  status: row.status,
  options: row.options,
  note: row.note,
  startsAt: row.startsAt?.toISOString() ?? null,
  durationMinutes: row.durationMinutes,
  meetingUrl: row.meetingUrl,
});

async function jobViews(db: AppDatabase, rows: Job[]) {
  const sessions = rows.length
    ? await db.query.serviceSessions.findMany({
        where: inArray(
          serviceSessions.jobId,
          rows.map((row) => row.id),
        ),
        orderBy: asc(serviceSessions.createdAt),
      })
    : [];
  return rows.map((row) => {
    const own = sessions.filter((item) => item.jobId === row.id);
    const used = own.filter((item) => item.status !== "cancelled").length;
    return {
      id: row.id,
      sku: row.skuCode,
      title: row.title,
      status: row.status,
      steps: row.steps,
      sessionsLeft: Math.max(0, row.sessionsIncluded - used),
      sessions: own.map(sessionView),
      importRows: SERVICE_TEMPLATES[row.skuCode]?.importRows ?? 0,
      threadId: row.threadId,
      dueAt: row.dueAt?.toISOString() ?? null,
      deliveryNote: row.deliveryNote,
      deliveredAt: row.deliveredAt?.toISOString() ?? null,
      acceptedAt: row.acceptedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

const requireMember = (account: SessionAccount, organizationId: string) => {
  const membership = membershipOf(account, organizationId);
  if (membership?.membershipStatus !== "active") {
    throw new AppError("NOT_FOUND", "Serviço não encontrado.");
  }
};

async function ownJob(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
): Promise<Job> {
  requireMember(account, organizationId);
  const row = await db.query.serviceJobs.findFirst({
    where: and(eq(serviceJobs.id, id), eq(serviceJobs.organizationId, organizationId)),
  });
  if (!row) throw new AppError("NOT_FOUND", "Serviço não encontrado.");
  return row;
}

/* ─── Cliente ─── */

export async function listJobs(db: AppDatabase, account: SessionAccount, organizationId: string) {
  requireMember(account, organizationId);
  const rows = await db.query.serviceJobs.findMany({
    where: eq(serviceJobs.organizationId, organizationId),
    orderBy: desc(serviceJobs.createdAt),
    limit: 100,
  });
  return { items: await jobViews(db, rows) };
}

export async function requestSession(
  deps: ServiceDeps,
  account: SessionAccount,
  organizationId: string,
  jobId: string,
  input: { options: string[]; note: string },
) {
  const { db } = deps;
  const job = await ownJob(db, account, organizationId, jobId);
  if (job.status !== "open") throw new AppError("CONFLICT", "Este serviço já foi encerrado.");
  await db.transaction(async (tx) => {
    // A trava impede dois pedidos simultâneos de passarem do que foi contratado.
    await tx.select().from(serviceJobs).where(eq(serviceJobs.id, jobId)).for("update");
    const [used] = await tx
      .select({ value: count() })
      .from(serviceSessions)
      .where(and(eq(serviceSessions.jobId, jobId), ne(serviceSessions.status, "cancelled")));
    if ((used?.value ?? 0) >= job.sessionsIncluded) {
      throw new AppError("CONFLICT", "Os encontros deste serviço já foram usados.");
    }
    await tx.insert(serviceSessions).values({ jobId, options: input.options, note: input.note });
  });
  await notifyTeam(deps, job, "Pedido de horário", "Um cliente sugeriu horários para um encontro.");
  return listJobs(db, account, organizationId);
}

export async function cancelSession(
  deps: ServiceDeps,
  account: SessionAccount,
  organizationId: string,
  jobId: string,
  sessionId: string,
) {
  const job = await ownJob(deps.db, account, organizationId, jobId);
  const [row] = await deps.db
    .update(serviceSessions)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(serviceSessions.id, sessionId),
        eq(serviceSessions.jobId, jobId),
        inArray(serviceSessions.status, ["requested", "confirmed"]),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este encontro não pode mais ser desmarcado.");
  if (row.startsAt) {
    await notifyTeam(deps, job, "Encontro desmarcado", "Um cliente desmarcou um encontro.");
  }
  return listJobs(deps.db, account, organizationId);
}

/** Aceita a entrega ou devolve com o que falta. */
export async function decideJob(
  deps: ServiceDeps,
  account: SessionAccount,
  organizationId: string,
  jobId: string,
  input: { accept: true } | { accept: false; reason: string },
  meta: RequestMeta,
) {
  const job = await ownJob(deps.db, account, organizationId, jobId);
  const now = new Date();
  const [row] = await deps.db
    .update(serviceJobs)
    .set(
      input.accept
        ? { status: "accepted", acceptedAt: now, updatedAt: now }
        : { status: "open", deliveredAt: null, updatedAt: now },
    )
    .where(and(eq(serviceJobs.id, jobId), eq(serviceJobs.status, "delivered")))
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este serviço não está esperando o seu aceite.");
  if (!input.accept && job.threadId && job.buyerUserId === account.user.id) {
    await sendMessage(deps, account, job.threadId, {
      body: `Ainda falta: ${input.reason}`,
      mediaIds: [],
    });
  }
  await recordAudit(deps.db, {
    actorUserId: account.user.id,
    organizationId,
    action: input.accept ? "service.accepted" : "service.returned",
    resourceType: "service_job",
    resourceId: jobId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: input.accept ? {} : { reason: input.reason },
  });
  await notifyTeam(
    deps,
    job,
    input.accept ? "Serviço aceito" : "Cliente pediu ajuste",
    input.accept ? "O cliente aceitou a entrega." : "O cliente disse o que ainda falta.",
  );
  return listJobs(deps.db, account, organizationId);
}

/** Uso real do trimestre, para a revisão. */
export async function usageReport(db: AppDatabase, organizationId: string, days = 90) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [usage, actions, ai] = await Promise.all([
    planUsage(db, organizationId),
    db
      .select({ action: auditEvents.action, value: count() })
      .from(auditEvents)
      .where(
        and(eq(auditEvents.organizationId, organizationId), gte(auditEvents.occurredAt, since)),
      )
      .groupBy(auditEvents.action)
      .orderBy(desc(count())),
    db
      .select({
        calls: count(),
        people: sql<number>`count(distinct ${aiUsage.userId})::int`,
      })
      .from(aiUsage)
      .where(and(eq(aiUsage.organizationId, organizationId), gte(aiUsage.recordedAt, since))),
  ]);
  const done = (action: string) => actions.find((item) => item.action === action)?.value ?? 0;
  return {
    days,
    limits: usage,
    created: {
      clientes: done("crm.client_created"),
      casos: done("matter.created"),
      processos: done("judicial_process.created"),
      prazos: done("deadline.created"),
      tarefas: done("task.created"),
      documentos: done("document.created"),
    },
    ai: { calls: ai[0]?.calls ?? 0, people: ai[0]?.people ?? 0 },
  };
}

export async function jobReport(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  jobId: string,
) {
  const job = await ownJob(db, account, organizationId, jobId);
  if (job.skuCode !== "SRV_REVISAO_OPERACIONAL") {
    throw new AppError("NOT_FOUND", "Este serviço não tem relatório de uso.");
  }
  return usageReport(db, organizationId);
}

/* ─── Equipe ─── */

export async function staffJob(db: AppDatabase, account: SessionAccount, id: string) {
  requirePlatformPermission(account, "platform.support.write");
  const row = await db.query.serviceJobs.findFirst({ where: eq(serviceJobs.id, id) });
  if (!row) throw new AppError("NOT_FOUND", "Serviço não encontrado.");
  return row;
}

export async function adminJobs(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.support.read");
  const rows = await db
    .select({ job: serviceJobs, organization: organizations.name, email: users.email })
    .from(serviceJobs)
    .innerJoin(organizations, eq(organizations.id, serviceJobs.organizationId))
    .leftJoin(users, eq(users.id, serviceJobs.buyerUserId))
    .orderBy(
      sql`case ${serviceJobs.status} when 'open' then 0 when 'delivered' then 1 else 2 end`,
      asc(serviceJobs.dueAt),
    )
    .limit(300);
  const views = await jobViews(
    db,
    rows.map((row) => row.job),
  );
  return {
    items: views.map((view, i) => ({
      ...view,
      organizationId: rows[i]!.job.organizationId,
      organization: rows[i]!.organization,
      email: rows[i]!.email,
      late: view.status === "open" && view.dueAt !== null && Date.parse(view.dueAt) < Date.now(),
    })),
  };
}

export async function updateJob(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: {
    steps?: Array<{ key: string; done: boolean }>;
    dueAt?: string;
    assignToMe?: boolean;
  },
) {
  const job = await staffJob(db, account, id);
  if (["accepted", "cancelled"].includes(job.status)) {
    throw new AppError("CONFLICT", "Este serviço já foi encerrado.");
  }
  const now = new Date();
  const wanted = new Map(input.steps?.map((step) => [step.key, step.done]));
  await db
    .update(serviceJobs)
    .set({
      steps: job.steps.map((step) =>
        wanted.has(step.key)
          ? { ...step, doneAt: wanted.get(step.key) ? (step.doneAt ?? now.toISOString()) : null }
          : step,
      ),
      startedAt: job.startedAt ?? now,
      ...(input.dueAt ? { dueAt: new Date(`${input.dueAt}T23:59:59-03:00`) } : {}),
      ...(input.assignToMe === undefined
        ? {}
        : { assignedToUserId: input.assignToMe ? account.user.id : null }),
      updatedAt: now,
    })
    .where(eq(serviceJobs.id, id));
  return adminJobs(db, account);
}

export async function confirmSession(
  deps: ServiceDeps,
  account: SessionAccount,
  jobId: string,
  sessionId: string,
  input: { startsAt: string; durationMinutes: number; meetingUrl: string },
) {
  const { db } = deps;
  const job = await staffJob(db, account, jobId);
  const startsAt = new Date(input.startsAt);
  const [row] = await db
    .update(serviceSessions)
    .set({
      status: "confirmed",
      startsAt,
      durationMinutes: input.durationMinutes,
      meetingUrl: input.meetingUrl,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(serviceSessions.id, sessionId),
        eq(serviceSessions.jobId, jobId),
        inArray(serviceSessions.status, ["requested", "confirmed"]),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este encontro não está esperando confirmação.");
  const when = startsAt.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "full",
    timeStyle: "short",
  });
  await notifyClient(
    deps,
    job,
    "Encontro confirmado",
    `Seu encontro de ${job.title} será ${when}, horário de Brasília. O link está em Serviços.`,
    `session:${sessionId}:${startsAt.getTime()}`,
  );
  return adminJobs(db, account);
}

export async function closeSession(
  db: AppDatabase,
  account: SessionAccount,
  jobId: string,
  sessionId: string,
  done: boolean,
) {
  await staffJob(db, account, jobId);
  const [row] = await db
    .update(serviceSessions)
    .set({ status: done ? "done" : "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(serviceSessions.id, sessionId),
        eq(serviceSessions.jobId, jobId),
        inArray(serviceSessions.status, done ? ["confirmed"] : ["requested", "confirmed"]),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este encontro já foi encerrado.");
  return adminJobs(db, account);
}

export async function deliverJob(
  deps: ServiceDeps,
  account: SessionAccount,
  id: string,
  note: string,
  meta: RequestMeta,
) {
  const { db } = deps;
  const job = await staffJob(db, account, id);
  const pending = job.steps.filter((step) => !step.doneAt);
  if (pending.length) {
    throw new AppError(
      "CONFLICT",
      `Marque antes: ${pending.map((step) => step.label).join("; ")}.`,
    );
  }
  const preview = await db.query.dataImports.findFirst({
    where: and(eq(dataImports.jobId, id), eq(dataImports.status, "preview")),
  });
  if (preview) throw new AppError("CONFLICT", "Há uma planilha esperando confirmação.");
  const now = new Date();
  const [row] = await db
    .update(serviceJobs)
    .set({ status: "delivered", deliveryNote: note, deliveredAt: now, updatedAt: now })
    .where(and(eq(serviceJobs.id, id), eq(serviceJobs.status, "open")))
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este serviço não está em andamento.");
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: job.organizationId,
    action: "service.delivered",
    resourceType: "service_job",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  if (job.threadId) {
    await supportReply(deps, account, job.threadId, { body: `Entrega: ${note}`, mediaIds: [] });
  }
  await notifyClient(
    deps,
    job,
    "Serviço entregue",
    `${job.title} foi entregue. Confira e diga se está tudo certo.`,
    `delivered:${id}:${now.getTime()}`,
  );
  return adminJobs(db, account);
}

export async function adminReport(db: AppDatabase, account: SessionAccount, id: string) {
  return usageReport(db, (await staffJob(db, account, id)).organizationId);
}

/* ─── Avisos ─── */

async function notifyClient(
  deps: ServiceDeps,
  job: Job,
  title: string,
  text: string,
  key: string,
): Promise<void> {
  if (!job.buyerUserId) return;
  await notifyUser(deps.db, job.buyerUserId, {
    title,
    message: job.title,
    resourceType: "service_job",
    resourceId: job.id,
  });
  const user = await deps.db.query.users.findFirst({ where: eq(users.id, job.buyerUserId) });
  if (!user || !deps.email) return;
  await dispatchTransactionalEmail(deps.db, deps.email, {
    kind: "engagement_update",
    to: user.email,
    subject: `${title}: ${job.title}`,
    text: `${text}\n\n${deps.webOrigin ?? ""}/app/servicos`,
    recipientUserId: user.id,
    organizationId: job.organizationId,
    idempotencyKey: `service:${key}`,
    category: "operational",
  }).catch(() => undefined);
}

async function notifyTeam(deps: ServiceDeps, job: Job, title: string, message: string) {
  const { db } = deps;
  const people = job.assignedToUserId
    ? [job.assignedToUserId]
    : (
        await db.query.platformStaff.findMany({
          where: (table, { and: all, eq: is }) =>
            all(is(table.status, "active"), is(table.roleKey, "SUPER_ADMIN")),
          columns: { userId: true },
        })
      ).map((row) => row.userId);
  for (const userId of people) {
    await notifyUser(db, userId, {
      title,
      message: `${message} ${job.title}.`,
      resourceType: "service_job_admin",
      resourceId: job.id,
    });
  }
}
