/** Stories de 24 horas e moderação da rede. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  profiles,
  socialBlocks,
  socialComments,
  socialConnections,
  socialFollows,
  socialPosts,
  socialProfiles,
  socialReports,
  socialStories,
  socialStoryViews,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, asc, count, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { notifyUser } from "../inbox/service.js";
import { attachMedia, deleteMedia, type MediaDeps } from "../media/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { ensureSocialProfile } from "./service.js";

const DAY = 86_400_000;

export async function createStory(
  db: AppDatabase,
  account: SessionAccount,
  input: { body?: string; mediaId?: string },
) {
  const me = account.user.id;
  await ensureSocialProfile(db, me);
  const [recent] = await db
    .select({ value: count() })
    .from(socialStories)
    .where(and(eq(socialStories.authorUserId, me), gt(socialStories.expiresAt, new Date())));
  if ((recent?.value ?? 0) >= 20) {
    throw new AppError("RATE_LIMIT", "Você já tem 20 stories no ar. Espere algum sair.");
  }
  const [media] = input.mediaId
    ? await attachMedia(db, me, [input.mediaId], "social", null, /^(image|video)\//)
    : [];
  await db.insert(socialStories).values({
    authorUserId: me,
    body: input.body || null,
    mediaId: media?.id ?? null,
    mediaType: media?.mimeType ?? null,
    expiresAt: new Date(Date.now() + DAY),
  });
  return listStories(db, account);
}

/** Meus stories e os de quem sigo ou com quem tenho conexão, sem bloqueados. */
export async function listStories(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  const rows = await db
    .select({
      story: socialStories,
      name: profiles.displayName,
      avatarUrl: socialProfiles.avatarUrl,
      seen: sql<boolean>`exists (select 1 from ${socialStoryViews} v where v.story_id = ${socialStories.id} and v.user_id = ${me})`,
      views: sql<number>`(select count(*)::int from ${socialStoryViews} v where v.story_id = ${socialStories.id})`,
    })
    .from(socialStories)
    .innerJoin(profiles, eq(profiles.userId, socialStories.authorUserId))
    .leftJoin(socialProfiles, eq(socialProfiles.userId, socialStories.authorUserId))
    .where(
      and(
        gt(socialStories.expiresAt, new Date()),
        or(
          eq(socialStories.authorUserId, me),
          sql`exists (select 1 from ${socialFollows} f where f.follower_user_id = ${me} and f.following_user_id = ${socialStories.authorUserId} and coalesce(${socialProfiles.profileVisibility}, 'public') = 'public')`,
          sql`exists (select 1 from ${socialConnections} c where c.status = 'accepted' and ((c.requester_user_id = ${me} and c.addressee_user_id = ${socialStories.authorUserId}) or (c.addressee_user_id = ${me} and c.requester_user_id = ${socialStories.authorUserId})))`,
        ),
        sql`not exists (select 1 from ${socialBlocks} b where (b.blocker_user_id = ${me} and b.blocked_user_id = ${socialStories.authorUserId}) or (b.blocked_user_id = ${me} and b.blocker_user_id = ${socialStories.authorUserId}))`,
      ),
    )
    .orderBy(asc(socialStories.createdAt))
    .limit(300);
  const people = new Map<
    string,
    { userId: string; name: string; avatarUrl: string | null; mine: boolean; items: unknown[] }
  >();
  for (const { story, name, avatarUrl, seen, views } of rows) {
    const mine = story.authorUserId === me;
    const person = people.get(story.authorUserId) ?? {
      userId: story.authorUserId,
      name,
      avatarUrl,
      mine,
      items: [],
    };
    person.items.push({
      id: story.id,
      body: story.body,
      mediaId: story.mediaId,
      mediaType: story.mediaType,
      seen: mine || seen,
      views: mine ? views : null,
      createdAt: story.createdAt.toISOString(),
      expiresAt: story.expiresAt.toISOString(),
    });
    people.set(story.authorUserId, person);
  }
  return { people: [...people.values()].sort((a, b) => Number(b.mine) - Number(a.mine)) };
}

export async function viewStory(db: AppDatabase, account: SessionAccount, id: string) {
  const { people } = await listStories(db, account);
  const visible = people.some((person) =>
    (person.items as Array<{ id: string }>).some((item) => item.id === id),
  );
  if (!visible) throw new AppError("NOT_FOUND", "Este story já saiu do ar.");
  await db
    .insert(socialStoryViews)
    .values({ storyId: id, userId: account.user.id })
    .onConflictDoNothing();
  return { seen: true };
}

export async function deleteStory(deps: MediaDeps, account: SessionAccount, id: string) {
  const [row] = await deps.db
    .delete(socialStories)
    .where(and(eq(socialStories.id, id), eq(socialStories.authorUserId, account.user.id)))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Story não encontrado.");
  if (row.mediaId) await deleteMedia(deps, [row.mediaId]);
  return listStories(deps.db, account);
}

/** Rotina: apaga de verdade os stories vencidos, com a foto ou o vídeo. */
export async function pruneStories(deps: MediaDeps): Promise<number> {
  const rows = await deps.db
    .delete(socialStories)
    .where(lt(socialStories.expiresAt, new Date()))
    .returning();
  await deleteMedia(
    deps,
    rows.flatMap((row) => row.mediaId ?? []),
  );
  return rows.length;
}

export async function reportContent(
  db: AppDatabase,
  account: SessionAccount,
  target: { commentId?: string; userId?: string },
  input: { reasonCode: string; description?: string },
) {
  const comment = target.commentId
    ? await db.query.socialComments.findFirst({ where: eq(socialComments.id, target.commentId) })
    : null;
  const reported = comment?.authorUserId ?? target.userId;
  if (!reported || reported === account.user.id) {
    throw new AppError("NOT_FOUND", "Não encontramos o que denunciar.");
  }
  await db.insert(socialReports).values({
    reporterUserId: account.user.id,
    commentId: comment?.id ?? null,
    postId: comment?.postId ?? null,
    reportedUserId: reported,
    reasonCode: input.reasonCode,
    description: input.description ?? null,
  });
  return { reported: true };
}

export async function moderationQueue(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.social.moderate");
  const [rows, [totals]] = await Promise.all([
    db
      .select({ report: socialReports, post: socialPosts, comment: socialComments })
      .from(socialReports)
      .leftJoin(socialPosts, eq(socialPosts.id, socialReports.postId))
      .leftJoin(socialComments, eq(socialComments.id, socialReports.commentId))
      .orderBy(
        sql`case when ${socialReports.status} in ('open', 'under_review') then 0 else 1 end`,
        desc(socialReports.createdAt),
      )
      .limit(200),
    db
      .select({
        posts: sql<number>`count(*)::int`,
        week: sql<number>`count(*) filter (where ${socialPosts.createdAt} > now() - interval '7 days')::int`,
        removed: sql<number>`count(*) filter (where ${socialPosts.status} = 'removed')::int`,
      })
      .from(socialPosts),
  ]);
  const ids = rows.flatMap((row) => [
    row.report.reporterUserId,
    ...(row.report.reportedUserId ? [row.report.reportedUserId] : []),
  ]);
  const people = ids.length
    ? await db
        .select({ id: profiles.userId, name: profiles.displayName })
        .from(profiles)
        .where(inArray(profiles.userId, [...new Set(ids)]))
    : [];
  const name = (id: string | null) =>
    people.find((row) => row.id === id)?.name ?? "Conta encerrada";
  return {
    totals: totals ?? { posts: 0, week: 0, removed: 0 },
    items: rows.map(({ report, post, comment }) => ({
      id: report.id,
      kind: report.commentId ? "comment" : report.postId ? "post" : "user",
      reporter: name(report.reporterUserId),
      reported: name(report.reportedUserId),
      reportedUserId: report.reportedUserId,
      reason: report.reasonCode,
      description: report.description,
      content: comment?.body ?? post?.body ?? null,
      attachments: comment ? [] : (post?.attachments ?? []),
      gone: Boolean(comment ? comment.deletedAt : post?.deletedAt),
      status: report.status,
      resolution: report.resolution,
      createdAt: report.createdAt.toISOString(),
    })),
  };
}

export async function decideReport(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: { action: "dismiss" | "remove"; reason: string },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.social.moderate");
  const report = await db.query.socialReports.findFirst({ where: eq(socialReports.id, id) });
  if (!report || !["open", "under_review"].includes(report.status)) {
    throw new AppError("CONFLICT", "Esta denúncia já foi decidida.");
  }
  const now = new Date();
  if (input.action === "remove") {
    if (report.commentId) {
      await db
        .update(socialComments)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(socialComments.id, report.commentId));
    } else if (report.postId) {
      await db
        .update(socialPosts)
        .set({ status: "removed", deletedAt: now, updatedAt: now })
        .where(eq(socialPosts.id, report.postId));
    } else {
      throw new AppError("CONFLICT", "Para bloquear uma conta, use Usuários.");
    }
  }
  // Outras denúncias do mesmo conteúdo são resolvidas juntas.
  await db
    .update(socialReports)
    .set({
      status: input.action === "remove" ? "resolved" : "dismissed",
      resolution: input.reason,
      resolvedByUserId: account.user.id,
      resolvedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        inArray(socialReports.status, ["open", "under_review"]),
        report.commentId
          ? eq(socialReports.commentId, report.commentId)
          : report.postId
            ? and(eq(socialReports.postId, report.postId), sql`${socialReports.commentId} is null`)
            : eq(socialReports.id, id),
      ),
    );
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: `platform.social_${input.action}`,
    resourceType: "social_report",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { reason: input.reason },
  });
  if (input.action === "remove" && report.reportedUserId) {
    await notifyUser(db, report.reportedUserId, {
      title: "Conteúdo removido",
      message: input.reason,
      resourceType: "social_report",
      resourceId: id,
    });
  }
  return moderationQueue(db, account);
}
