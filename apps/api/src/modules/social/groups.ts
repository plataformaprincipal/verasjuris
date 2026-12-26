/** Grupos da rede: públicos ou fechados, com pedido de entrada e moderação. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  profiles,
  socialGroupMembers,
  socialGroups,
  socialPosts,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import type { socialGroupSchema } from "@verasjuris/validation";
import { and, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { escapeLike } from "../ai/shared.js";
import type { RequestMeta } from "../auth/service.js";
import { notifyUser } from "../inbox/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";

type Group = typeof socialGroups.$inferSelect;
const MAX_OWNED = 20;

const membership = (db: AppDatabase, groupId: string, userId: string | null) =>
  userId
    ? db.query.socialGroupMembers.findFirst({
        where: and(eq(socialGroupMembers.groupId, groupId), eq(socialGroupMembers.userId, userId)),
      })
    : Promise.resolve(undefined);

async function find(db: AppDatabase, id: string): Promise<Group> {
  const row = await db.query.socialGroups.findFirst({
    where: and(eq(socialGroups.id, id), isNull(socialGroups.removedAt)),
  });
  if (!row) throw new AppError("NOT_FOUND", "Grupo não encontrado.");
  return row;
}

/** Quem pode ler o que o grupo publica. Porta usada também pelas publicações e arquivos. */
export async function canReadGroup(
  db: AppDatabase,
  groupId: string,
  userId: string | null,
): Promise<boolean> {
  const group = await db.query.socialGroups.findFirst({
    where: and(eq(socialGroups.id, groupId), isNull(socialGroups.removedAt)),
  });
  if (!group) return false;
  const mine = await membership(db, groupId, userId);
  if (mine?.status === "banned") return false;
  return group.privacy === "public" || mine?.status === "active";
}

export async function requireMember(db: AppDatabase, groupId: string, userId: string) {
  const group = await find(db, groupId);
  const mine = await membership(db, groupId, userId);
  if (mine?.status !== "active") {
    throw new AppError("AUTHORIZATION_ERROR", "Entre no grupo para participar.");
  }
  return { group, mine };
}

async function requireModerator(db: AppDatabase, groupId: string, userId: string) {
  const { group, mine } = await requireMember(db, groupId, userId);
  if (mine.role === "member") {
    throw new AppError("AUTHORIZATION_ERROR", "Só quem modera o grupo pode fazer isso.");
  }
  return { group, mine };
}

export async function listGroups(
  db: AppDatabase,
  account: SessionAccount,
  query: { q?: string; mine?: boolean },
) {
  const me = account.user.id;
  const rows = await db
    .select({
      group: socialGroups,
      role: socialGroupMembers.role,
      status: socialGroupMembers.status,
      members: sql<number>`(select count(*)::int from social_group_members m where m.group_id = ${socialGroups.id} and m.status = 'active')`,
    })
    .from(socialGroups)
    .leftJoin(
      socialGroupMembers,
      and(eq(socialGroupMembers.groupId, socialGroups.id), eq(socialGroupMembers.userId, me)),
    )
    .where(
      and(
        isNull(socialGroups.removedAt),
        sql`${socialGroupMembers.status} is distinct from 'banned'`,
        query.mine ? eq(socialGroupMembers.status, "active") : undefined,
        query.q
          ? or(
              ilike(socialGroups.name, `%${escapeLike(query.q)}%`),
              ilike(socialGroups.description, `%${escapeLike(query.q)}%`),
            )
          : undefined,
      ),
    )
    .orderBy(
      sql`${socialGroupMembers.status} = 'active' desc nulls last`,
      desc(socialGroups.updatedAt),
    )
    .limit(100);
  return {
    items: rows.map(({ group, role, status, members }) => ({
      id: group.id,
      name: group.name,
      description: group.description,
      topic: group.topic,
      privacy: group.privacy,
      members,
      role: status === "active" ? role : null,
      status: status ?? null,
    })),
  };
}

export async function readGroup(db: AppDatabase, account: SessionAccount, id: string) {
  const me = account.user.id;
  const group = await find(db, id);
  const mine = await membership(db, id, me);
  if (mine?.status === "banned") throw new AppError("NOT_FOUND", "Grupo não encontrado.");
  const moderates = mine?.status === "active" && mine.role !== "member";
  const canRead = group.privacy === "public" || mine?.status === "active";
  const people = canRead
    ? await db
        .select({
          userId: socialGroupMembers.userId,
          role: socialGroupMembers.role,
          status: socialGroupMembers.status,
          name: profiles.displayName,
        })
        .from(socialGroupMembers)
        .innerJoin(profiles, eq(profiles.userId, socialGroupMembers.userId))
        .where(
          and(
            eq(socialGroupMembers.groupId, id),
            inArray(
              socialGroupMembers.status,
              moderates ? ["active", "pending", "banned"] : ["active"],
            ),
          ),
        )
        .orderBy(socialGroupMembers.createdAt)
        .limit(500)
    : [];
  return {
    group: {
      id: group.id,
      name: group.name,
      description: group.description,
      rules: group.rules,
      topic: group.topic,
      privacy: group.privacy,
    },
    role: mine?.status === "active" ? mine.role : null,
    status: mine?.status ?? null,
    canRead,
    members: people,
  };
}

export async function saveGroup(
  db: AppDatabase,
  account: SessionAccount,
  id: string | null,
  input: z.infer<typeof socialGroupSchema>,
  meta: RequestMeta,
) {
  const me = account.user.id;
  let groupId = id;
  if (groupId) {
    const { group } = await requireModerator(db, groupId, me);
    // Abrir um grupo fechado exporia o que as pessoas escreveram achando que era reservado.
    if (group.privacy === "private" && input.privacy === "public") {
      throw new AppError("CONFLICT", "Um grupo fechado não pode virar público.");
    }
    await db
      .update(socialGroups)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(socialGroups.id, groupId));
    if (group.privacy !== input.privacy) {
      await db
        .update(socialPosts)
        .set({ visibility: "private" })
        .where(eq(socialPosts.groupId, groupId));
    }
  } else {
    const [owned] = await db
      .select({ n: count() })
      .from(socialGroups)
      .where(and(eq(socialGroups.createdByUserId, me), isNull(socialGroups.removedAt)));
    if ((owned?.n ?? 0) >= MAX_OWNED) {
      throw new AppError("RATE_LIMIT", `Você já criou ${MAX_OWNED} grupos.`);
    }
    groupId = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(socialGroups)
        .values({ ...input, createdByUserId: me })
        .returning();
      await tx
        .insert(socialGroupMembers)
        .values({ groupId: row!.id, userId: me, role: "owner", status: "active" });
      return row!.id;
    });
  }
  await recordAudit(db, {
    actorUserId: me,
    action: id ? "social.group_updated" : "social.group_created",
    resourceType: "social_group",
    resourceId: groupId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return readGroup(db, account, groupId);
}

export async function joinGroup(db: AppDatabase, account: SessionAccount, id: string) {
  const me = account.user.id;
  const group = await find(db, id);
  const status = group.privacy === "public" ? "active" : "pending";
  const [added] = await db
    .insert(socialGroupMembers)
    .values({ groupId: id, userId: me, status })
    .onConflictDoNothing()
    .returning();
  if (added && status === "pending") {
    const moderators = await db.query.socialGroupMembers.findMany({
      where: and(
        eq(socialGroupMembers.groupId, id),
        inArray(socialGroupMembers.role, ["owner", "moderator"]),
      ),
    });
    for (const row of moderators) {
      await notifyUser(db, row.userId, {
        title: "Pedido para entrar no grupo",
        message: `${account.user.displayName} quer entrar em ${group.name}.`,
        resourceType: "social_group",
        resourceId: id,
      });
    }
  }
  return readGroup(db, account, id);
}

export async function leaveGroup(db: AppDatabase, account: SessionAccount, id: string) {
  const me = account.user.id;
  const mine = await membership(db, id, me);
  if (!mine || mine.status === "banned") throw new AppError("NOT_FOUND", "Grupo não encontrado.");
  if (mine.role === "owner") {
    const [next] = await db
      .select()
      .from(socialGroupMembers)
      .where(
        and(
          eq(socialGroupMembers.groupId, id),
          eq(socialGroupMembers.status, "active"),
          sql`${socialGroupMembers.userId} <> ${me}`,
        ),
      )
      .orderBy(sql`${socialGroupMembers.role} = 'moderator' desc`, socialGroupMembers.createdAt)
      .limit(1);
    // O grupo não fica sem responsável: passa ao moderador mais antigo ou, sozinho, é encerrado.
    if (next) {
      await db
        .update(socialGroupMembers)
        .set({ role: "owner" })
        .where(and(eq(socialGroupMembers.groupId, id), eq(socialGroupMembers.userId, next.userId)));
    } else {
      await closeGroup(db, id);
    }
  }
  await db
    .delete(socialGroupMembers)
    .where(and(eq(socialGroupMembers.groupId, id), eq(socialGroupMembers.userId, me)));
  return listGroups(db, account, {});
}

export async function moderateMember(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  userId: string,
  action: "accept" | "remove" | "ban" | "unban" | "promote" | "demote",
  meta: RequestMeta,
) {
  const { group, mine } = await requireModerator(db, id, account.user.id);
  const target = await membership(db, id, userId);
  if (!target || target.role === "owner" || userId === account.user.id) {
    throw new AppError("NOT_FOUND", "Pessoa não encontrada neste grupo.");
  }
  if ((action === "promote" || action === "demote") && mine.role !== "owner") {
    throw new AppError("AUTHORIZATION_ERROR", "Só quem criou o grupo escolhe os moderadores.");
  }
  if (target.role === "moderator" && mine.role !== "owner") {
    throw new AppError("AUTHORIZATION_ERROR", "Só quem criou o grupo tira um moderador.");
  }
  const where = and(eq(socialGroupMembers.groupId, id), eq(socialGroupMembers.userId, userId));
  if (action === "remove" || action === "unban") await db.delete(socialGroupMembers).where(where);
  else {
    await db
      .update(socialGroupMembers)
      .set(
        action === "accept"
          ? { status: "active" as const }
          : action === "ban"
            ? { status: "banned" as const, role: "member" as const }
            : { role: action === "promote" ? ("moderator" as const) : ("member" as const) },
      )
      .where(where);
  }
  if (action === "accept") {
    await notifyUser(db, userId, {
      title: "Você entrou no grupo",
      message: group.name,
      resourceType: "social_group",
      resourceId: id,
    });
  }
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: `social.group_${action}`,
    resourceType: "social_group",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { userId },
  });
  return readGroup(db, account, id);
}

/** O que era público do grupo também sai do ar. */
async function closeGroup(db: AppDatabase, id: string) {
  await db.update(socialGroups).set({ removedAt: new Date() }).where(eq(socialGroups.id, id));
  await db.update(socialPosts).set({ visibility: "private" }).where(eq(socialPosts.groupId, id));
}

/** Moderação da plataforma: encerra o grupo inteiro. */
export async function removeGroup(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.social.moderate");
  const group = await find(db, id);
  await closeGroup(db, id);
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "platform.social_group_removed",
    resourceType: "social_group",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { reason },
  });
  if (group.createdByUserId) {
    await notifyUser(db, group.createdByUserId, {
      title: "Grupo encerrado pela moderação",
      message: `${group.name}: ${reason}`,
      resourceType: "social_report",
      resourceId: null,
    });
  }
  return { removed: true };
}
