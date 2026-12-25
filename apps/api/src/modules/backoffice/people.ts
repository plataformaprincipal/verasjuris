/** Edição de contas, organizações, equipe e publicações. */
import type { SessionAccount } from "@verasjuris/auth";
import { revokeAllUserSessions } from "@verasjuris/auth";
import { recordAudit } from "@verasjuris/audit";
import {
  organizationMembers,
  organizations,
  platformAdminInvites,
  platformStaff,
  profiles,
  sessions,
  socialPosts,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError, type PlatformRoleKey } from "@verasjuris/types";
import type { postModerationSchema, staffPatchSchema } from "@verasjuris/validation";
import { and, asc, count, desc, eq, gt, ilike, isNull, ne, or } from "drizzle-orm";
import type { z } from "zod";
import type { ApiDeps } from "../auth/routes.js";
import { requestPasswordReset, type RequestMeta } from "../auth/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";

const note = (
  db: AppDatabase,
  account: SessionAccount,
  meta: RequestMeta,
  action: string,
  [resourceType, resourceId]: [string, string],
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
) =>
  recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: resourceType === "organization" ? resourceId : null,
    action,
    resourceType,
    resourceId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    before,
    after,
  });

/** Quem não é super administrador não mexe na conta de alguém da equipe. */
export async function protectStaff(
  db: AppDatabase,
  account: SessionAccount,
  userId: string,
): Promise<void> {
  if (account.platform?.roles.includes("SUPER_ADMIN")) return;
  const staff = await db.query.platformStaff.findFirst({
    where: and(eq(platformStaff.userId, userId), ne(platformStaff.status, "revoked")),
  });
  if (staff) {
    throw new AppError("AUTHORIZATION_ERROR", "Só o super administrador altera contas da equipe.");
  }
}

async function findUser(db: AppDatabase, userId: string) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw new AppError("NOT_FOUND", "Usuário não encontrado.");
  return user;
}

export async function getUser(db: AppDatabase, account: SessionAccount, userId: string) {
  requirePlatformPermission(account, "platform.users.read");
  const user = await findUser(db, userId);
  const profile = await db.query.profiles.findFirst({ where: eq(profiles.userId, userId) });
  const orgs = await db
    .select({ id: organizations.id, name: organizations.name, status: organizationMembers.status })
    .from(organizationMembers)
    .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
    .where(eq(organizationMembers.userId, userId))
    .orderBy(asc(organizations.name));
  const [open] = await db
    .select({ n: count() })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    );
  return {
    id: user.id,
    email: user.email,
    displayName: profile?.displayName ?? null,
    status: user.status,
    organizations: orgs,
    openSessions: open?.n ?? 0,
    isMe: user.id === account.user.id,
  };
}

export async function renameUser(
  db: AppDatabase,
  account: SessionAccount,
  userId: string,
  displayName: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.users.write");
  await findUser(db, userId);
  await protectStaff(db, account, userId);
  const old = await db.query.profiles.findFirst({ where: eq(profiles.userId, userId) });
  await db
    .insert(profiles)
    .values({ userId, displayName })
    .onConflictDoUpdate({
      target: profiles.userId,
      set: { displayName, updatedAt: new Date() },
    });
  await note(
    db,
    account,
    meta,
    "platform.users.renamed",
    ["user", userId],
    { displayName: old?.displayName ?? null },
    { displayName },
  );
  return getUser(db, account, userId);
}

export async function endSessions(
  db: AppDatabase,
  account: SessionAccount,
  userId: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.users.suspend");
  await findUser(db, userId);
  await protectStaff(db, account, userId);
  await revokeAllUserSessions(db, userId);
  await note(db, account, meta, "platform.users.sessions_ended", ["user", userId], null, null);
  return { done: true };
}

export async function sendReset(
  deps: ApiDeps,
  account: SessionAccount,
  userId: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.users.write");
  const user = await findUser(deps.db, userId);
  await protectStaff(deps.db, account, userId);
  if (user.status !== "active") {
    throw new AppError("VALIDATION_ERROR", "Reative a conta antes de enviar o link.");
  }
  await requestPasswordReset(deps.db, user.email, meta, {
    provider: deps.email,
    webOrigin: deps.webOrigin,
  });
  await note(deps.db, account, meta, "platform.users.reset_sent", ["user", userId], null, null);
  return { done: true };
}

export async function getOrganization(db: AppDatabase, account: SessionAccount, id: string) {
  requirePlatformPermission(account, "platform.orgs.read");
  const row = await db.query.organizations.findFirst({ where: eq(organizations.id, id) });
  if (!row) throw new AppError("NOT_FOUND", "Organização não encontrada.");
  const members = await db
    .select({
      id: users.id,
      email: users.email,
      name: profiles.displayName,
      status: organizationMembers.status,
    })
    .from(organizationMembers)
    .innerJoin(users, eq(users.id, organizationMembers.userId))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(organizationMembers.organizationId, id))
    .orderBy(asc(users.email))
    .limit(200);
  return { id: row.id, name: row.name, status: row.status, members };
}

export async function renameOrganization(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  name: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.orgs.write");
  const before = await getOrganization(db, account, id);
  await db
    .update(organizations)
    .set({ name, updatedAt: new Date() })
    .where(eq(organizations.id, id));
  await note(
    db,
    account,
    meta,
    "platform.orgs.renamed",
    ["organization", id],
    { name: before.name },
    { name },
  );
  return getOrganization(db, account, id);
}

/* —— Equipe —— */

export async function updateStaff(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: z.infer<typeof staffPatchSchema>,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.staff.manage");
  await db.transaction(async (tx) => {
    const row = await tx.query.platformStaff.findFirst({ where: eq(platformStaff.id, id) });
    if (!row) throw new AppError("NOT_FOUND", "Pessoa não encontrada.");
    if (row.userId === account.user.id) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Peça a outro super administrador para mudar a sua função.",
      );
    }
    const roleKey = (input.roleKey ?? row.roleKey) as PlatformRoleKey;
    const status = input.status ?? row.status;
    // Trava as linhas dos super administradores: dois pedidos juntos não tiram os dois últimos.
    const supers = await tx
      .select({ id: platformStaff.id })
      .from(platformStaff)
      .where(and(eq(platformStaff.roleKey, "SUPER_ADMIN"), eq(platformStaff.status, "active")))
      .for("update");
    const stays = roleKey === "SUPER_ADMIN" && status === "active";
    if (!stays && supers.length === 1 && supers[0]!.id === id) {
      throw new AppError("VALIDATION_ERROR", "Este é o último super administrador ativo.");
    }
    if (roleKey !== row.roleKey) {
      const same = await tx.query.platformStaff.findFirst({
        where: and(eq(platformStaff.userId, row.userId), eq(platformStaff.roleKey, roleKey)),
      });
      if (same) throw new AppError("CONFLICT", "Esta pessoa já tem essa função.");
    }
    await tx
      .update(platformStaff)
      .set({
        roleKey,
        status,
        revokedAt: status === "revoked" ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(platformStaff.id, id));
    // A permissão nova vale já: a pessoa entra de novo.
    await revokeAllUserSessions(tx, row.userId);
    await note(
      tx as unknown as AppDatabase,
      account,
      meta,
      "platform.staff.updated",
      ["platform_staff", id],
      { roleKey: row.roleKey, status: row.status },
      { roleKey, status },
    );
  });
  return { done: true };
}

export async function listInvites(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.staff.manage");
  const rows = await db.query.platformAdminInvites.findMany({
    where: eq(platformAdminInvites.status, "pending"),
    orderBy: [desc(platformAdminInvites.createdAt)],
    limit: 100,
  });
  return {
    items: rows.map((row) => ({
      id: row.id,
      email: row.email,
      roleKey: row.roleKey,
      expiresAt: row.expiresAt.toISOString(),
      expired: row.expiresAt < new Date(),
    })),
  };
}

export async function revokeInvite(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.staff.manage");
  const [row] = await db
    .update(platformAdminInvites)
    .set({ status: "revoked", updatedAt: new Date() })
    .where(and(eq(platformAdminInvites.id, id), eq(platformAdminInvites.status, "pending")))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Convite não encontrado.");
  await note(
    db,
    account,
    meta,
    "platform.staff.invite_revoked",
    ["platform_admin_invite", id],
    null,
    {
      email: row.email,
    },
  );
  return listInvites(db, account);
}

/* —— Rede social —— */

export async function listPosts(db: AppDatabase, account: SessionAccount, q?: string) {
  requirePlatformPermission(account, "platform.social.moderate");
  const term = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const rows = await db
    .select({ post: socialPosts, author: profiles.displayName })
    .from(socialPosts)
    .leftJoin(profiles, eq(profiles.userId, socialPosts.authorUserId))
    .where(
      and(
        // Rascunho e publicação restrita não são públicos: só aparecem se alguém denunciar.
        eq(socialPosts.visibility, "public"),
        or(eq(socialPosts.status, "published"), eq(socialPosts.status, "removed")),
        term ? or(ilike(socialPosts.body, term), ilike(profiles.displayName, term)) : undefined,
      ),
    )
    .orderBy(desc(socialPosts.createdAt))
    .limit(100);
  return {
    items: rows.map(({ post, author }) => ({
      id: post.id,
      author: author ?? "Conta encerrada",
      body: post.body,
      removed: post.status === "removed",
      createdAt: post.createdAt.toISOString(),
    })),
  };
}

export async function moderatePost(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: z.infer<typeof postModerationSchema>,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.social.moderate");
  const remove = input.action === "remove";
  const now = new Date();
  const [row] = await db
    .update(socialPosts)
    .set({
      status: remove ? "removed" : "published",
      deletedAt: remove ? now : null,
      updatedAt: now,
    })
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.visibility, "public"),
        eq(socialPosts.status, remove ? "published" : "removed"),
      ),
    )
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Publicação não encontrada.");
  await note(
    db,
    account,
    meta,
    remove ? "platform.social.post_removed" : "platform.social.post_restored",
    ["social_post", id],
    null,
    { reason: input.reason },
  );
  return listPosts(db, account);
}
