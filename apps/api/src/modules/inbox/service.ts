/**
 * Conversas em três canais separados: cliente e parceiro (por contratação), pessoa e atendimento
 * VerasJuris, e mensagens diretas da rede social. A administração só abre o canal de atendimento: a
 * conversa entre cliente e advogado é protegida pelo sigilo profissional.
 */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  chatMessages,
  chatParticipants,
  chatThreads,
  lawyerProfiles,
  marketplaceEngagements,
  marketplaceRequests,
  notifications,
  organizationMembers,
  platformStaff,
  profiles,
  socialBlocks,
  socialConnections,
  socialProfiles,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import type { EmailProvider } from "@verasjuris/email";
import { AppError } from "@verasjuris/types";
import type { OpenSupportInput, SendChatMessageInput } from "@verasjuris/validation";
import { and, asc, count, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { dispatchTransactionalEmail } from "../email/dispatch.js";
import { EntitlementService } from "../finance/entitlement-service.js";
import { push } from "./push.js";
import { noticeHref } from "./notices.js";
import { attachMedia } from "../media/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";

export type InboxDeps = { db: AppDatabase; email?: EmailProvider; webOrigin?: string };
type Thread = typeof chatThreads.$inferSelect;

export const clock = (date: Date) =>
  date.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Aviso dentro da plataforma. O aviso pertence a uma organização da própria pessoa. */
export async function notifyUser(
  db: AppDatabase,
  userId: string,
  notice: { title: string; message: string; resourceType: string; resourceId: string | null },
): Promise<void> {
  const member = await db.query.organizationMembers.findFirst({
    where: and(eq(organizationMembers.userId, userId), eq(organizationMembers.status, "active")),
    orderBy: asc(organizationMembers.createdAt),
  });
  if (!member) return;
  await db.insert(notifications).values({
    organizationId: member.organizationId,
    userId,
    type: "message",
    ...notice,
    pushedAt: new Date(),
  });
  await push(db, userId, {
    title: notice.title,
    body: notice.message.slice(0, 180),
    href: noticeHref(notice.resourceType, notice.resourceId) ?? "/app/avisos",
    tag: `${notice.resourceType}:${notice.resourceId ?? ""}`,
  });
}

const names = async (db: AppDatabase, ids: string[]) => {
  const rows = ids.length
    ? await db
        .select({ id: profiles.userId, name: profiles.displayName })
        .from(profiles)
        .where(inArray(profiles.userId, ids))
    : [];
  return new Map(rows.map((row) => [row.id, row.name]));
};

export async function ownThread(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
): Promise<Thread> {
  const [row] = await db
    .select({ thread: chatThreads })
    .from(chatThreads)
    .innerJoin(chatParticipants, eq(chatParticipants.threadId, chatThreads.id))
    .where(and(eq(chatThreads.id, id), eq(chatParticipants.userId, account.user.id)));
  if (!row) throw new AppError("NOT_FOUND", "Conversa não encontrada.");
  return row.thread;
}

export async function listThreads(db: AppDatabase, account: SessionAccount, kind?: string) {
  const me = account.user.id;
  const rows = await db
    .select({ thread: chatThreads, readAt: chatParticipants.lastReadAt })
    .from(chatThreads)
    .innerJoin(chatParticipants, eq(chatParticipants.threadId, chatThreads.id))
    .where(and(eq(chatParticipants.userId, me), kind ? eq(chatThreads.kind, kind) : undefined))
    .orderBy(desc(chatThreads.lastMessageAt))
    .limit(100);
  const ids = rows.map((row) => row.thread.id);
  if (!ids.length) return { items: [], unread: 0 };
  const [others, last, unread] = await Promise.all([
    db.query.chatParticipants.findMany({
      where: and(inArray(chatParticipants.threadId, ids), ne(chatParticipants.userId, me)),
    }),
    db
      .selectDistinctOn([chatMessages.threadId])
      .from(chatMessages)
      .where(inArray(chatMessages.threadId, ids))
      .orderBy(chatMessages.threadId, desc(chatMessages.createdAt)),
    db
      .select({ threadId: chatMessages.threadId, value: count() })
      .from(chatMessages)
      .innerJoin(
        chatParticipants,
        and(eq(chatParticipants.threadId, chatMessages.threadId), eq(chatParticipants.userId, me)),
      )
      .where(
        and(
          inArray(chatMessages.threadId, ids),
          or(ne(chatMessages.authorUserId, me), eq(chatMessages.fromTeam, true)),
          or(
            isNull(chatParticipants.lastReadAt),
            gt(chatMessages.createdAt, chatParticipants.lastReadAt),
          ),
        ),
      )
      .groupBy(chatMessages.threadId),
  ]);
  const people = await names(db, [...new Set(others.map((item) => item.userId))]);
  const items = rows.map(({ thread }) => {
    const other = others.find((item) => item.threadId === thread.id);
    const message = last.find((item) => item.threadId === thread.id);
    return {
      ...threadView(thread),
      with:
        thread.kind === "support"
          ? "Atendimento VerasJuris"
          : thread.kind === "group"
            ? thread.subject
            : ((other && people.get(other.userId)) ?? "Conta encerrada"),
      withUserId: thread.kind === "direct" ? (other?.userId ?? null) : null,
      preview: message
        ? message.deletedAt
          ? "Mensagem apagada"
          : message.body.slice(0, 120) || "Arquivo enviado"
        : "",
      unread: unread.find((item) => item.threadId === thread.id)?.value ?? 0,
    };
  });
  return { items, unread: items.reduce((sum, item) => sum + item.unread, 0) };
}

const threadView = (row: Thread) => ({
  id: row.id,
  kind: row.kind as "order" | "support" | "direct" | "group",
  audience: row.audience,
  subject: row.subject,
  status: row.status,
  urgent: row.urgent,
  dueAt: row.dueAt?.toISOString() ?? null,
  answered: row.firstResponseAt !== null,
  priority: row.priority,
  engagementId: row.engagementId,
  assignedToUserId: row.assignedToUserId,
  lastMessageAt: row.lastMessageAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
});

async function messagesOf(db: AppDatabase, threadId: string, viewerId: string, after?: Date) {
  const rows = await db.query.chatMessages.findMany({
    where: and(
      eq(chatMessages.threadId, threadId),
      after ? gt(chatMessages.createdAt, after) : undefined,
    ),
    orderBy: desc(chatMessages.createdAt),
    limit: 200,
  });
  const people = await names(db, [...new Set(rows.flatMap((row) => row.authorUserId ?? []))]);
  return rows.reverse().map((row) => ({
    id: row.id,
    mine: row.authorUserId === viewerId,
    fromTeam: row.fromTeam,
    author: row.fromTeam
      ? "Atendimento VerasJuris"
      : ((row.authorUserId && people.get(row.authorUserId)) ?? "Conta encerrada"),
    body: row.deletedAt ? "" : row.body,
    attachments: row.deletedAt ? [] : row.attachments,
    deleted: row.deletedAt !== null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function readThread(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  after?: Date,
) {
  const thread = await ownThread(db, account, id);
  const items = await messagesOf(db, id, account.user.id, after);
  await db
    .update(chatParticipants)
    .set({ lastReadAt: new Date() })
    .where(and(eq(chatParticipants.threadId, id), eq(chatParticipants.userId, account.user.id)));
  return { thread: threadView(thread), items };
}

async function addMessage(
  deps: InboxDeps,
  thread: Thread,
  authorId: string,
  input: SendChatMessageInput,
  fromTeam: boolean,
) {
  const { db } = deps;
  const attachments = await attachMedia(db, authorId, input.mediaIds, "thread", thread.id);
  const now = new Date();
  const status =
    thread.kind === "support" ? (fromTeam ? "waiting_user" : "waiting_team") : thread.status;
  await db.insert(chatMessages).values({
    threadId: thread.id,
    authorUserId: authorId,
    fromTeam,
    body: input.body,
    attachments,
    createdAt: now,
  });
  await db
    .update(chatThreads)
    .set({ lastMessageAt: now, updatedAt: now, status })
    .where(eq(chatThreads.id, thread.id));
  if (!fromTeam) {
    await db
      .update(chatParticipants)
      .set({ lastReadAt: now })
      .where(and(eq(chatParticipants.threadId, thread.id), eq(chatParticipants.userId, authorId)));
  }
  const targets = await db.query.chatParticipants.findMany({
    where: and(eq(chatParticipants.threadId, thread.id), ne(chatParticipants.userId, authorId)),
  });
  // O texto não vai no aviso nem no e-mail: pode ter assunto sigiloso.
  for (const target of targets) {
    const quiet = target.lastReadAt && now.getTime() - target.lastReadAt.getTime() < 60_000;
    if (quiet) continue;
    await notifyUser(db, target.userId, {
      title: fromTeam ? "O atendimento respondeu" : "Nova mensagem",
      message: thread.kind === "direct" ? "Abra Mensagens para ler." : thread.subject,
      resourceType: "chat_thread",
      resourceId: thread.id,
    });
    if (
      ["order", "support"].includes(thread.kind) &&
      deps.email &&
      deps.email.status !== "not_configured"
    ) {
      const user = await db.query.users.findFirst({ where: eq(users.id, target.userId) });
      if (!user) continue;
      await dispatchTransactionalEmail(db, deps.email, {
        kind: "notification",
        to: user.email,
        subject: fromTeam ? "O atendimento respondeu você" : "Você recebeu uma mensagem",
        text: [
          fromTeam
            ? "O atendimento VerasJuris respondeu à sua mensagem."
            : "Há uma nova mensagem na sua contratação no VerasJuris.",
          `Leia e responda em: ${deps.webOrigin ?? ""}/app/mensagens?conversa=${thread.id}`,
        ].join("\n\n"),
        recipientUserId: user.id,
        organizationId: null,
        idempotencyKey: `chat:${thread.id}:${target.userId}:${Math.floor(now.getTime() / 900_000)}`,
      } as never).catch(() => undefined);
    }
  }
}

/** Bloqueou depois de começar a conversar: nem mensagem, nem chamada. */
export async function assertThreadOpen(db: AppDatabase, account: SessionAccount, thread: Thread) {
  if (thread.kind !== "direct") return;
  const other = thread.pairKey!.split(":").find((user) => user !== account.user.id)!;
  await assertCanTalk(db, account.user.id, other, true);
}

const MAX_GROUP = 50;

/** Conversa coletiva. Só entra quem aceitaria uma mensagem direta de quem convida. */
export async function createGroupThread(
  db: AppDatabase,
  account: SessionAccount,
  input: { subject: string; userIds: string[] },
) {
  const me = account.user.id;
  const ids = [...new Set(input.userIds)].filter((id) => id !== me);
  for (const id of ids) await assertCanTalk(db, me, id, false);
  const thread = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(chatThreads)
      .values({ kind: "group", subject: input.subject, createdByUserId: me })
      .returning();
    await tx
      .insert(chatParticipants)
      .values([me, ...ids].map((userId) => ({ threadId: row!.id, userId })));
    return row!;
  });
  for (const id of ids) {
    await notifyUser(db, id, {
      title: "Você entrou em uma conversa",
      message: input.subject,
      resourceType: "chat_thread",
      resourceId: thread.id,
    });
  }
  return readThread(db, account, thread.id);
}

async function groupThread(db: AppDatabase, account: SessionAccount, id: string) {
  const thread = await ownThread(db, account, id);
  if (thread.kind !== "group") throw new AppError("NOT_FOUND", "Conversa não encontrada.");
  return thread;
}

export async function groupPeople(db: AppDatabase, account: SessionAccount, id: string) {
  const thread = await groupThread(db, account, id);
  const rows = await db.query.chatParticipants.findMany({
    where: eq(chatParticipants.threadId, id),
    orderBy: asc(chatParticipants.createdAt),
  });
  const people = await names(
    db,
    rows.map((row) => row.userId),
  );
  return {
    owner: thread.createdByUserId,
    mine: thread.createdByUserId === account.user.id,
    items: rows.map((row) => ({ userId: row.userId, name: people.get(row.userId) ?? "Pessoa" })),
  };
}

export async function addToGroup(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  userId: string,
) {
  const thread = await groupThread(db, account, id);
  if (thread.createdByUserId !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Só quem criou a conversa convida.");
  }
  const { items } = await groupPeople(db, account, id);
  if (items.length >= MAX_GROUP) {
    throw new AppError("VALIDATION_ERROR", `A conversa tem até ${MAX_GROUP} pessoas.`);
  }
  await assertCanTalk(db, account.user.id, userId, false);
  await db.insert(chatParticipants).values({ threadId: id, userId }).onConflictDoNothing();
  await notifyUser(db, userId, {
    title: "Você entrou em uma conversa",
    message: thread.subject,
    resourceType: "chat_thread",
    resourceId: id,
  });
  return groupPeople(db, account, id);
}

/** A pessoa sai, ou quem criou tira alguém. */
export async function removeFromGroup(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  userId: string,
) {
  const thread = await groupThread(db, account, id);
  const me = account.user.id;
  if (userId !== me && thread.createdByUserId !== me) {
    throw new AppError("AUTHORIZATION_ERROR", "Só quem criou a conversa tira alguém.");
  }
  await db
    .delete(chatParticipants)
    .where(and(eq(chatParticipants.threadId, id), eq(chatParticipants.userId, userId)));
  if (thread.createdByUserId === userId) {
    const next = await db.query.chatParticipants.findFirst({
      where: eq(chatParticipants.threadId, id),
      orderBy: asc(chatParticipants.createdAt),
    });
    await db
      .update(chatThreads)
      .set({ createdByUserId: next?.userId ?? null })
      .where(eq(chatThreads.id, id));
  }
  return { left: userId === me };
}

export async function sendMessage(
  deps: InboxDeps,
  account: SessionAccount,
  id: string,
  input: SendChatMessageInput,
) {
  const thread = await ownThread(deps.db, account, id);
  await assertThreadOpen(deps.db, account, thread);
  await addMessage(deps, thread, account.user.id, input, false);
  return readThread(deps.db, account, id);
}

export async function deleteMessage(db: AppDatabase, account: SessionAccount, id: string) {
  const [row] = await db
    .update(chatMessages)
    .set({ deletedAt: new Date(), body: "", attachments: [] })
    .where(
      and(
        eq(chatMessages.id, id),
        eq(chatMessages.authorUserId, account.user.id),
        eq(chatMessages.fromTeam, false),
        gt(chatMessages.createdAt, new Date(Date.now() - 3_600_000)),
      ),
    )
    .returning();
  if (!row) {
    throw new AppError("CONFLICT", "Só dá para apagar mensagem sua de até uma hora atrás.");
  }
  return { deleted: true };
}

/* ─── Atendimento ─── */

async function hasPrioritySupport(db: AppDatabase, account: SessionAccount): Promise<boolean> {
  const entitlements = new EntitlementService(db);
  for (const item of account.memberships) {
    if (item.membershipStatus !== "active") continue;
    const check = await entitlements.checkFeature({
      organizationId: item.organizationId,
      featureKey: "support.priority",
    });
    if (check.allowed) return true;
  }
  return false;
}

/** Minutos para a primeira resposta de quem contratou Suporte Crítico; null = não contratou. */
export async function urgentMinutes(
  db: AppDatabase,
  account: SessionAccount,
): Promise<number | null> {
  const entitlements = new EntitlementService(db);
  for (const { organizationId, membershipStatus } of account.memberships) {
    if (membershipStatus !== "active") continue;
    const plan = await entitlements.checkFeature({
      organizationId,
      featureKey: "support.critical",
    });
    if (!plan.allowed) continue;
    const time = await entitlements.checkFeature({
      organizationId,
      featureKey: "support.response_minutes",
    });
    return time.limitValue ?? 60;
  }
  return null;
}

export async function openSupport(
  deps: InboxDeps,
  account: SessionAccount,
  input: OpenSupportInput,
) {
  const { db } = deps;
  if (input.engagementId) await partiesOf(db, account.user.id, input.engagementId);
  const [open] = await db
    .select({ value: count() })
    .from(chatThreads)
    .where(
      and(
        eq(chatThreads.createdByUserId, account.user.id),
        eq(chatThreads.kind, "support"),
        ne(chatThreads.status, "closed"),
      ),
    );
  if ((open?.value ?? 0) >= 10) {
    throw new AppError("RATE_LIMIT", "Você já tem 10 atendimentos abertos. Continue em um deles.");
  }
  const minutes = input.urgent ? await urgentMinutes(db, account) : null;
  if (input.urgent && minutes === null) {
    throw new AppError("PLAN_LIMIT_REACHED", "Marcar como urgente faz parte do Suporte Crítico.");
  }
  const priority = minutes !== null || (await hasPrioritySupport(db, account));
  const dueAt = minutes === null ? null : new Date(Date.now() + minutes * 60_000);
  const [thread] = await db
    .insert(chatThreads)
    .values({
      kind: "support",
      priority: priority ? "high" : "normal",
      urgent: dueAt !== null,
      dueAt,
      audience: input.audience,
      subject: input.subject,
      status: "waiting_team",
      engagementId: input.engagementId ?? null,
      createdByUserId: account.user.id,
    })
    .returning();
  await db.insert(chatParticipants).values({ threadId: thread!.id, userId: account.user.id });
  await addMessage(deps, thread!, account.user.id, input, false);
  const staff = await db.query.platformStaff.findMany({
    where: eq(platformStaff.status, "active"),
    columns: { userId: true, roleKey: true },
  });
  for (const person of staff.filter((item) => /SUPER_ADMIN|SUPPORT/.test(item.roleKey))) {
    await notifyUser(db, person.userId, {
      title: dueAt ? "URGENTE" : priority ? "Atendimento prioritário" : "Novo atendimento",
      message: input.subject,
      resourceType: "support_thread",
      resourceId: thread!.id,
    });
    if (!priority || !deps.email) continue;
    const contact = await db.query.users.findFirst({ where: eq(users.id, person.userId) });
    if (!contact) continue;
    // O assunto pode ter dado sigiloso: o e-mail só avisa e leva ao Admin.
    await dispatchTransactionalEmail(db, deps.email, {
      kind: "engagement_update",
      to: contact.email,
      subject: dueAt
        ? `Urgente: responda até ${clock(dueAt)}`
        : "Atendimento prioritário esperando resposta",
      text: `${dueAt ? "Um cliente do Suporte Crítico abriu uma urgência." : "Um assinante do Suporte Premium abriu um atendimento."}\n\n${deps.webOrigin ?? ""}/admin/suporte`,
      recipientUserId: contact.id,
      organizationId: null,
      idempotencyKey: `priority_support:${thread!.id}:${contact.id}`,
      category: "operational",
    }).catch(() => undefined);
  }
  return readThread(db, account, thread!.id);
}

export async function closeSupport(db: AppDatabase, account: SessionAccount, id: string) {
  const thread = await ownThread(db, account, id);
  if (thread.kind !== "support") throw new AppError("CONFLICT", "Só o atendimento é encerrado.");
  await db
    .update(chatThreads)
    .set({ status: "closed", updatedAt: new Date() })
    .where(eq(chatThreads.id, id));
  return readThread(db, account, id);
}

/* ─── Cliente e parceiro ─── */

async function partiesOf(db: AppDatabase, userId: string, engagementId: string) {
  const [row] = await db
    .select({
      partnerId: marketplaceEngagements.professionalProfileId,
      clientId: marketplaceRequests.requesterUserId,
      title: marketplaceRequests.title,
    })
    .from(marketplaceEngagements)
    .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceEngagements.requestId))
    .where(eq(marketplaceEngagements.id, engagementId));
  if (!row || ![row.partnerId, row.clientId].includes(userId)) {
    throw new AppError("NOT_FOUND", "Contratação não encontrada.");
  }
  return row;
}

/** Abre (ou reabre) a conversa da contratação. Existe uma só por contratação. */
export async function openOrderThread(
  db: AppDatabase,
  account: SessionAccount,
  engagementId: string,
) {
  const parties = await partiesOf(db, account.user.id, engagementId);
  const thread = await openPair(db, {
    kind: "order",
    pairKey: `order:${engagementId}`,
    subject: parties.title,
    engagementId,
    people: [parties.clientId, parties.partnerId],
    createdBy: account.user.id,
  });
  return readThread(db, account, thread.id);
}

async function openPair(
  db: AppDatabase,
  input: {
    kind: "order" | "direct";
    pairKey: string;
    subject: string;
    engagementId?: string;
    people: string[];
    createdBy: string;
  },
): Promise<Thread> {
  await db
    .insert(chatThreads)
    .values({
      kind: input.kind,
      pairKey: input.pairKey,
      subject: input.subject,
      engagementId: input.engagementId ?? null,
      createdByUserId: input.createdBy,
    })
    .onConflictDoNothing();
  const thread = (await db.query.chatThreads.findFirst({
    where: eq(chatThreads.pairKey, input.pairKey),
  }))!;
  await db
    .insert(chatParticipants)
    .values([...new Set(input.people)].map((userId) => ({ threadId: thread.id, userId })))
    .onConflictDoNothing();
  return thread;
}

/* ─── Mensagem direta ─── */

async function assertCanTalk(db: AppDatabase, me: string, other: string, existing: boolean) {
  const pair = (a: typeof socialBlocks.blockerUserId, b: typeof socialBlocks.blockedUserId) =>
    or(and(eq(a, me), eq(b, other)), and(eq(a, other), eq(b, me)));
  const blocked = await db.query.socialBlocks.findFirst({
    where: pair(socialBlocks.blockerUserId, socialBlocks.blockedUserId),
  });
  if (blocked)
    throw new AppError("AUTHORIZATION_ERROR", "Não é possível conversar com esta pessoa.");
  if (existing) return;
  const target = await db.query.socialProfiles.findFirst({
    where: eq(socialProfiles.userId, other),
  });
  const rule = target?.whoCanMessage ?? "connections";
  if (rule === "everyone") return;
  // Quem anuncia no marketplace recebe perguntas de interessados.
  const seller = await db.query.lawyerProfiles.findFirst({
    where: and(
      eq(lawyerProfiles.userId, other),
      eq(lawyerProfiles.marketplaceEnabled, true),
      eq(lawyerProfiles.marketplaceStatus, "active"),
    ),
  });
  if (seller && rule !== "nobody") return;
  const connected = await db.query.socialConnections.findFirst({
    where: and(
      eq(socialConnections.status, "accepted"),
      or(
        and(
          eq(socialConnections.requesterUserId, me),
          eq(socialConnections.addresseeUserId, other),
        ),
        and(
          eq(socialConnections.requesterUserId, other),
          eq(socialConnections.addresseeUserId, me),
        ),
      ),
    ),
  });
  if (rule === "nobody" || !connected) {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      rule === "nobody"
        ? "Esta pessoa não recebe mensagens."
        : "Conecte-se com esta pessoa para conversar.",
    );
  }
}

export async function openDirect(db: AppDatabase, account: SessionAccount, userId: string) {
  const me = account.user.id;
  const other = await db.query.users.findFirst({
    where: and(eq(users.id, userId), eq(users.status, "active")),
  });
  if (!other || userId === me) throw new AppError("NOT_FOUND", "Pessoa não encontrada.");
  const pairKey = [me, userId].sort((a, b) => a.localeCompare(b)).join(":");
  const known = await db.query.chatThreads.findFirst({ where: eq(chatThreads.pairKey, pairKey) });
  await assertCanTalk(db, me, userId, Boolean(known));
  const thread =
    known ??
    (await openPair(db, {
      kind: "direct",
      pairKey,
      subject: "Mensagem direta",
      people: [me, userId],
      createdBy: me,
    }));
  return readThread(db, account, thread.id);
}

/* ─── Administração do atendimento ─── */

export async function supportQueue(
  db: AppDatabase,
  account: SessionAccount,
  filter: { status?: string; audience?: string; q?: string },
) {
  requirePlatformPermission(account, "platform.support.read");
  const [rows, totals] = await Promise.all([
    db
      .select({ thread: chatThreads, name: profiles.displayName, email: users.email })
      .from(chatThreads)
      .leftJoin(users, eq(users.id, chatThreads.createdByUserId))
      .leftJoin(profiles, eq(profiles.userId, chatThreads.createdByUserId))
      .where(
        and(
          eq(chatThreads.kind, "support"),
          filter.status ? eq(chatThreads.status, filter.status) : undefined,
          filter.audience ? eq(chatThreads.audience, filter.audience) : undefined,
          filter.q
            ? sql`(${chatThreads.subject} ilike ${`%${filter.q}%`} or ${users.email} ilike ${`%${filter.q}%`} or ${profiles.displayName} ilike ${`%${filter.q}%`})`
            : undefined,
        ),
      )
      .orderBy(
        sql`case ${chatThreads.status} when 'waiting_team' then 0 when 'waiting_user' then 1 else 2 end`,
        sql`case when ${chatThreads.urgent} and ${chatThreads.firstResponseAt} is null then 0 else 1 end`,
        sql`case ${chatThreads.priority} when 'high' then 0 when 'normal' then 1 else 2 end`,
        asc(chatThreads.lastMessageAt),
      )
      .limit(200),
    db
      .select({ status: chatThreads.status, value: count() })
      .from(chatThreads)
      .where(eq(chatThreads.kind, "support"))
      .groupBy(chatThreads.status),
  ]);
  const staff = await names(
    db,
    rows.flatMap((row) => row.thread.assignedToUserId ?? []),
  );
  return {
    totals: Object.fromEntries(totals.map((row) => [row.status, row.value])),
    items: rows.map((row) => ({
      ...threadView(row.thread),
      person: row.name ?? "Conta encerrada",
      email: row.email,
      assignedTo: (row.thread.assignedToUserId && staff.get(row.thread.assignedToUserId)) || null,
    })),
  };
}

const supportThread = async (db: AppDatabase, id: string) => {
  const thread = await db.query.chatThreads.findFirst({
    where: and(eq(chatThreads.id, id), eq(chatThreads.kind, "support")),
  });
  if (!thread) throw new AppError("NOT_FOUND", "Atendimento não encontrado.");
  return thread;
};

export async function supportDetail(db: AppDatabase, account: SessionAccount, id: string) {
  requirePlatformPermission(account, "platform.support.read");
  const thread = await supportThread(db, id);
  return { thread: threadView(thread), items: await messagesOf(db, id, account.user.id) };
}

export async function supportReply(
  deps: InboxDeps,
  account: SessionAccount,
  id: string,
  input: SendChatMessageInput,
) {
  requirePlatformPermission(account, "platform.support.write");
  const thread = await supportThread(deps.db, id);
  await addMessage(deps, thread, account.user.id, input, true);
  if (!thread.assignedToUserId || !thread.firstResponseAt) {
    await deps.db
      .update(chatThreads)
      .set({
        assignedToUserId: thread.assignedToUserId ?? account.user.id,
        firstResponseAt: thread.firstResponseAt ?? new Date(),
      })
      .where(eq(chatThreads.id, id));
  }
  return supportDetail(deps.db, account, id);
}

export async function supportUpdate(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: { status?: string; priority?: string; assignToMe?: boolean },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.support.write");
  const before = await supportThread(db, id);
  const change = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.assignToMe !== undefined
      ? { assignedToUserId: input.assignToMe ? account.user.id : null }
      : {}),
  };
  await db
    .update(chatThreads)
    .set({ ...change, updatedAt: new Date() })
    .where(eq(chatThreads.id, id));
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "platform.support_updated",
    resourceType: "chat_thread",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    before: { status: before.status, priority: before.priority },
    after: change,
  });
  return supportDetail(db, account, id);
}

/** Quem é parceiro pode abrir atendimento no canal de parceiros. */
export async function isPartner(db: AppDatabase, userId: string): Promise<boolean> {
  return Boolean(
    await db.query.lawyerProfiles.findFirst({ where: eq(lawyerProfiles.userId, userId) }),
  );
}
