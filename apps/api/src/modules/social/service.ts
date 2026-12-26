import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  isUniqueViolation,
  lawyerProfiles,
  professionalProfiles,
  profiles,
  socialBlocks,
  socialBookmarks,
  socialComments,
  socialConnections,
  socialFollows,
  socialHides,
  socialNotifications,
  socialGroups,
  socialPollVotes,
  socialPostLikes,
  socialPosts,
  socialProfiles,
  socialReports,
  socialReposts,
  type AppDatabase,
} from "@verasjuris/database";
import type { MemoryRateLimiter } from "@verasjuris/security";
import { AppError } from "@verasjuris/types";
import { and, desc, eq, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { escapeLike, iso } from "../ai/shared.js";
import type { RequestMeta } from "../auth/service.js";
import { attachMedia } from "../media/service.js";
import { canReadGroup, requireMember } from "./groups.js";

type DbTx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

export type SocialModuleDeps = {
  rateLimiter?: MemoryRateLimiter;
};

const SCORE_LIKE = 3;
const SCORE_COMMENT = 5;
const SCORE_REPOST = 4;

function sanitizeText(value: string): string {
  return Array.from(value)
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      if (code === 0x09 || code === 0x0a || code === 0x0d) return true;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .trim();
}

function consumeRateLimit(deps: SocialModuleDeps | undefined, key: string, label: string) {
  if (!deps?.rateLimiter) return;
  const result = deps.rateLimiter.consume(key, 30, 60_000);
  if (!result.allowed) {
    throw new AppError(
      "RATE_LIMIT",
      `Muitas tentativas de ${label}. Aguarde ${result.retryAfterSeconds}s e tente novamente.`,
    );
  }
}

export async function ensureSocialProfile(db: AppDatabase | DbTx, userId: string) {
  await db.insert(socialProfiles).values({ userId }).onConflictDoNothing();
  const row = await db.query.socialProfiles.findFirst({
    where: eq(socialProfiles.userId, userId),
  });
  if (!row) throw new AppError("INTERNAL_ERROR", "Não foi possível criar o perfil social.");
  return row;
}

export async function publicAuthorProjection(db: AppDatabase | DbTx, userId: string) {
  const [identity, social, professional, lawyer] = await Promise.all([
    db.query.profiles.findFirst({ where: eq(profiles.userId, userId) }),
    db.query.socialProfiles.findFirst({ where: eq(socialProfiles.userId, userId) }),
    db.query.professionalProfiles.findFirst({
      where: eq(professionalProfiles.userId, userId),
    }),
    db.query.lawyerProfiles.findFirst({ where: eq(lawyerProfiles.userId, userId) }),
  ]);

  const verificationStatus = professional?.verificationStatus ?? "not_submitted";
  const oabVerificationStatus = lawyer?.oabVerificationStatus ?? null;

  return {
    userId,
    displayName: identity?.displayName ?? "Usuário",
    headline: social?.headline ?? lawyer?.marketplaceHeadline ?? null,
    avatarUrl: social?.avatarUrl ?? null,
    locationLabel: social?.locationLabel ?? null,
    practiceAreas: social?.practiceAreas ?? lawyer?.practiceAreas ?? null,
    verificationStatus,
    oabVerificationStatus,
    verified: verificationStatus === "verified" || oabVerificationStatus === "verified",
  };
}

async function notify(
  db: AppDatabase | DbTx,
  input: {
    userId: string;
    actorUserId: string | null;
    type: string;
    postId?: string | null;
    commentId?: string | null;
    body: string;
  },
) {
  if (input.actorUserId && input.actorUserId === input.userId) return;
  await db.insert(socialNotifications).values({
    userId: input.userId,
    actorUserId: input.actorUserId,
    type: input.type,
    postId: input.postId ?? null,
    commentId: input.commentId ?? null,
    body: sanitizeText(input.body).slice(0, 500),
  });
}

function serializeSocialProfile(row: typeof socialProfiles.$inferSelect) {
  return {
    userId: row.userId,
    bio: row.bio,
    headline: row.headline,
    practiceAreas: row.practiceAreas,
    locationLabel: row.locationLabel,
    coverImageUrl: row.coverImageUrl,
    avatarUrl: row.avatarUrl,
    profileVisibility: row.profileVisibility,
    whoCanFollow: row.whoCanFollow,
    whoCanMessage: row.whoCanMessage,
    whoCanConnect: row.whoCanConnect,
    showOrganization: row.showOrganization,
    marketplaceOptIn: row.marketplaceOptIn,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

async function serializePost(
  db: AppDatabase | DbTx,
  row: typeof socialPosts.$inferSelect,
  viewerUserId?: string | null,
) {
  const author = await publicAuthorProjection(db, row.authorUserId);
  let likedByMe = false;
  let bookmarkedByMe = false;
  let repostedByMe = false;
  if (viewerUserId) {
    const [like, bookmark, repost] = await Promise.all([
      db.query.socialPostLikes.findFirst({
        where: and(eq(socialPostLikes.postId, row.id), eq(socialPostLikes.userId, viewerUserId)),
      }),
      db.query.socialBookmarks.findFirst({
        where: and(eq(socialBookmarks.postId, row.id), eq(socialBookmarks.userId, viewerUserId)),
      }),
      db.query.socialReposts.findFirst({
        where: and(eq(socialReposts.postId, row.id), eq(socialReposts.userId, viewerUserId)),
      }),
    ]);
    likedByMe = Boolean(like);
    bookmarkedByMe = Boolean(bookmark);
    repostedByMe = Boolean(repost);
  }
  const [group, poll] = await Promise.all([
    row.groupId
      ? db.query.socialGroups.findFirst({ where: eq(socialGroups.id, row.groupId) })
      : null,
    row.poll ? readPoll(db, row, viewerUserId ?? null) : null,
  ]);
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    group: group ? { id: group.id, name: group.name } : null,
    poll,
    authorUserId: row.authorUserId,
    organizationId: row.organizationId,
    body: row.body,
    visibility: row.visibility,
    status: row.status,
    legalCategory: row.legalCategory,
    hashtags: row.hashtags,
    linkUrl: row.linkUrl,
    attachments: row.attachments,
    mentions: row.mentions,
    likeCount: row.likeCount,
    commentCount: row.commentCount,
    repostCount: row.repostCount,
    bookmarkCount: row.bookmarkCount,
    score24h: row.score24h,
    score7d: row.score7d,
    publishedAt: iso(row.publishedAt),
    archivedAt: iso(row.archivedAt),
    deletedAt: iso(row.deletedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    likedByMe,
    bookmarkedByMe,
    repostedByMe,
    author,
  };
}

/** O resultado aparece para quem votou, para o autor e para todos quando termina. */
async function readPoll(
  db: AppDatabase | DbTx,
  row: typeof socialPosts.$inferSelect,
  viewerId: string | null,
) {
  const votes = await db
    .select({
      optionId: socialPollVotes.optionId,
      n: sql<number>`count(*)::int`,
      mine: sql<boolean>`coalesce(bool_or(${socialPollVotes.userId} = ${viewerId}::uuid), false)`,
    })
    .from(socialPollVotes)
    .where(eq(socialPollVotes.postId, row.id))
    .groupBy(socialPollVotes.optionId);
  const mine = votes.find((vote) => vote.mine)?.optionId ?? null;
  const ended = new Date(row.poll!.endsAt) <= new Date();
  const show = ended || mine !== null || row.authorUserId === viewerId;
  return {
    endsAt: row.poll!.endsAt,
    ended,
    mine,
    total: votes.reduce((sum, vote) => sum + vote.n, 0),
    options: row.poll!.options.map((option) => ({
      ...option,
      votes: show ? (votes.find((vote) => vote.optionId === option.id)?.n ?? 0) : null,
    })),
  };
}

export async function votePoll(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  optionId: string,
) {
  const post = await readablePost(db, account.user.id, postId);
  if (post.groupId) await requireMember(db, post.groupId, account.user.id);
  if (!post.poll?.options.some((option) => option.id === optionId)) {
    throw new AppError("NOT_FOUND", "Esta opção não existe.");
  }
  if (new Date(post.poll.endsAt) <= new Date()) {
    throw new AppError("CONFLICT", "Esta enquete já terminou.");
  }
  const [vote] = await db
    .insert(socialPollVotes)
    .values({ postId, userId: account.user.id, optionId })
    .onConflictDoNothing()
    .returning();
  if (!vote) throw new AppError("CONFLICT", "Você já votou nesta enquete.");
  return { post: await serializePost(db, post, account.user.id) };
}

function serializeComment(
  row: typeof socialComments.$inferSelect,
  author: Awaited<ReturnType<typeof publicAuthorProjection>>,
) {
  return {
    id: row.id,
    postId: row.postId,
    authorUserId: row.authorUserId,
    parentCommentId: row.parentCommentId,
    body: row.deletedAt ? null : row.body,
    deletedAt: iso(row.deletedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    author,
  };
}

async function requirePost(
  db: AppDatabase | DbTx,
  postId: string,
  opts?: { allowDeleted?: boolean },
) {
  const row = await db.query.socialPosts.findFirst({
    where: eq(socialPosts.id, postId),
  });
  if (!row || (!opts?.allowDeleted && row.deletedAt)) {
    throw new AppError("NOT_FOUND", "Não encontramos esta publicação.");
  }
  return row;
}

/** Porta única de leitura: rascunho, só eu, conexões, grupo e bloqueio. */
async function readablePost(
  db: AppDatabase,
  viewerId: string | null,
  postId: string,
  options: { ignoreBlock?: boolean } = {},
) {
  const row = await requirePost(db, postId);
  const missing = () => new AppError("NOT_FOUND", "Não encontramos esta publicação.");
  if (!options.ignoreBlock && viewerId) {
    if ((await viewerBlockSet(db, viewerId)).has(row.authorUserId)) throw missing();
  }
  if (row.authorUserId === viewerId) return row;
  if (row.status !== "published") throw missing();
  if (row.groupId) {
    if (!(await canReadGroup(db, row.groupId, viewerId))) throw missing();
    return row;
  }
  if (row.visibility === "public") return row;
  if (row.visibility === "connections" && viewerId) {
    if (await areConnected(db, viewerId, row.authorUserId)) return row;
  }
  throw missing();
}

async function viewerBlockSet(db: AppDatabase | DbTx, viewerUserId: string) {
  const rows = await db
    .select({
      blockerUserId: socialBlocks.blockerUserId,
      blockedUserId: socialBlocks.blockedUserId,
    })
    .from(socialBlocks)
    .where(
      or(
        eq(socialBlocks.blockerUserId, viewerUserId),
        eq(socialBlocks.blockedUserId, viewerUserId),
      ),
    );
  const blocked = new Set<string>();
  for (const row of rows) {
    if (row.blockerUserId === viewerUserId) blocked.add(row.blockedUserId);
    if (row.blockedUserId === viewerUserId) blocked.add(row.blockerUserId);
  }
  return blocked;
}

async function viewerHiddenPostIds(db: AppDatabase | DbTx, viewerUserId: string) {
  const rows = await db
    .select({ postId: socialHides.postId })
    .from(socialHides)
    .where(eq(socialHides.userId, viewerUserId));
  return new Set(rows.map((r) => r.postId));
}

async function areConnected(db: AppDatabase | DbTx, a: string, b: string) {
  const row = await db.query.socialConnections.findFirst({
    where: and(
      eq(socialConnections.status, "accepted"),
      or(
        and(eq(socialConnections.requesterUserId, a), eq(socialConnections.addresseeUserId, b)),
        and(eq(socialConnections.requesterUserId, b), eq(socialConnections.addresseeUserId, a)),
      ),
    ),
  });
  return Boolean(row);
}

function bumpScore(weight: number) {
  return {
    score7d: sql`${socialPosts.score7d} + ${weight}`,
    score24h: sql`${socialPosts.score24h} + ${weight}`,
  };
}

export async function getOrCreateMySocialProfile(db: AppDatabase, account: SessionAccount) {
  const row = await ensureSocialProfile(db, account.user.id);
  const author = await publicAuthorProjection(db, account.user.id);
  return { profile: serializeSocialProfile(row), author };
}

export async function patchMySocialProfile(
  db: AppDatabase,
  account: SessionAccount,
  input: {
    bio?: string;
    headline?: string;
    practiceAreas?: string;
    locationLabel?: string;
    coverImageUrl?: string | null;
    avatarUrl?: string | null;
    profileVisibility?: string;
    whoCanFollow?: string;
    whoCanMessage?: string;
    whoCanConnect?: string;
    showOrganization?: boolean;
    marketplaceOptIn?: boolean;
    avatarMediaId?: string | null;
    coverMediaId?: string | null;
  },
  meta: RequestMeta,
) {
  await ensureSocialProfile(db, account.user.id);
  const now = new Date();
  const patch: Partial<typeof socialProfiles.$inferInsert> = { updatedAt: now };
  if (input.bio !== undefined) patch.bio = sanitizeText(input.bio);
  if (input.headline !== undefined) patch.headline = sanitizeText(input.headline);
  if (input.practiceAreas !== undefined) patch.practiceAreas = sanitizeText(input.practiceAreas);
  if (input.locationLabel !== undefined) patch.locationLabel = sanitizeText(input.locationLabel);
  if (input.coverImageUrl !== undefined) patch.coverImageUrl = input.coverImageUrl;
  if (input.avatarUrl !== undefined) patch.avatarUrl = input.avatarUrl;
  for (const [mediaId, column] of [
    [input.avatarMediaId, "avatarUrl"],
    [input.coverMediaId, "coverImageUrl"],
  ] as const) {
    if (mediaId === undefined) continue;
    if (mediaId) await attachMedia(db, account.user.id, [mediaId], "social", null, /^image\//);
    patch[column] = mediaId ? `/api/v1/media/${mediaId}` : null;
  }
  if (input.profileVisibility !== undefined) patch.profileVisibility = input.profileVisibility;
  if (input.whoCanFollow !== undefined) patch.whoCanFollow = input.whoCanFollow;
  if (input.whoCanMessage !== undefined) patch.whoCanMessage = input.whoCanMessage;
  if (input.whoCanConnect !== undefined) patch.whoCanConnect = input.whoCanConnect;
  if (input.showOrganization !== undefined) patch.showOrganization = input.showOrganization;
  if (input.marketplaceOptIn !== undefined) patch.marketplaceOptIn = input.marketplaceOptIn;

  const [row] = await db
    .update(socialProfiles)
    .set(patch)
    .where(eq(socialProfiles.userId, account.user.id))
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.profile_updated",
    resourceType: "social_profile",
    resourceId: account.user.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { profile: serializeSocialProfile(row!) };
}

export async function createPost(
  db: AppDatabase,
  account: SessionAccount,
  input: {
    body: string;
    visibility?: "public" | "connections" | "private" | "draft";
    legalCategory?: string;
    hashtags?: string;
    linkUrl?: string;
    status?: "published" | "draft";
    mediaIds?: string[];
    mentionUserIds?: string[];
    kind?: "post" | "article" | "poll";
    title?: string;
    groupId?: string;
    poll?: { options: string[]; days: number };
  },
  meta: RequestMeta,
  deps?: SocialModuleDeps,
) {
  consumeRateLimit(deps, `social:post:${account.user.id}`, "publicação");
  await ensureSocialProfile(db, account.user.id);
  const kind = input.kind ?? "post";
  if (kind === "article" && (!input.title || input.body.length < 200)) {
    throw new AppError("VALIDATION_ERROR", "O artigo precisa de título e de ao menos 200 letras.");
  }
  if (kind !== "article" && input.body.length > 5_000) {
    throw new AppError("VALIDATION_ERROR", "A publicação passa de 5.000 letras. Use um artigo.");
  }
  if (kind === "poll" && (!input.poll || !input.body)) {
    throw new AppError("VALIDATION_ERROR", "Escreva a pergunta e as opções da enquete.");
  }
  const group = input.groupId
    ? (await requireMember(db, input.groupId, account.user.id)).group
    : null;
  // No grupo quem decide é o grupo: fechado, só membros leem.
  const visibility = group
    ? group.privacy === "public"
      ? "public"
      : "private"
    : (input.visibility ?? "public");
  let status = input.status ?? "published";
  if (visibility === "draft") status = "draft";
  const now = new Date();
  if (!input.body && !input.mediaIds?.length) {
    throw new AppError("VALIDATION_ERROR", "Escreva algo ou envie um arquivo.", [
      { path: "body", message: "A publicação está vazia." },
    ]);
  }
  const attachments = await attachMedia(db, account.user.id, input.mediaIds ?? [], "social", null);
  const mentions = await mentionable(db, account.user.id, input.mentionUserIds ?? [], input.body);
  const [row] = await db
    .insert(socialPosts)
    .values({
      attachments,
      mentions,
      kind,
      title: input.title ? sanitizeText(input.title) : null,
      groupId: group?.id ?? null,
      poll:
        kind === "poll"
          ? {
              options: input.poll!.options.map((text, i) => ({
                id: `o${i + 1}`,
                text: sanitizeText(text),
              })),
              endsAt: new Date(now.getTime() + input.poll!.days * 86_400_000).toISOString(),
            }
          : null,
      authorUserId: account.user.id,
      body: sanitizeText(input.body),
      visibility,
      status,
      legalCategory: input.legalCategory ? sanitizeText(input.legalCategory) : null,
      hashtags: hashtagsOf(input.body, input.hashtags),
      linkUrl: input.linkUrl || null,
      publishedAt: status === "published" ? now : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.post_created",
    resourceType: "social_post",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  if (status === "published" && visibility === "public") {
    for (const person of mentions) {
      await notify(db, {
        userId: person.userId,
        actorUserId: account.user.id,
        type: "mention",
        postId: row!.id,
        body: `${account.user.displayName} citou você em uma publicação.`,
      });
    }
  }
  return { post: await serializePost(db, row!, account.user.id) };
}

/** Marcadores (#assunto) saem do próprio texto, em minúsculas. */
function hashtagsOf(body: string, extra?: string): string | null {
  const found = [...`${body} ${extra ?? ""}`.matchAll(/#([\p{L}\p{N}_]{2,50})/gu)].map((match) =>
    match[1]!.toLowerCase(),
  );
  return found.length ? [...new Set(found)].slice(0, 20).join(" ") : null;
}

/** Só cita quem tem perfil na rede, não bloqueou a pessoa e aparece no texto com @. */
async function mentionable(db: AppDatabase, me: string, ids: string[], body: string) {
  if (!ids.length) return [];
  const [rows, blocked] = await Promise.all([
    db
      .select({ userId: profiles.userId, name: profiles.displayName })
      .from(profiles)
      .innerJoin(socialProfiles, eq(socialProfiles.userId, profiles.userId))
      .where(
        and(inArray(profiles.userId, ids), sql`${socialProfiles.profileVisibility} <> 'private'`),
      ),
    viewerBlockSet(db, me),
  ]);
  return rows.filter((row) => !blocked.has(row.userId) && body.includes(`@${row.name}`));
}

export async function updatePost(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  input: {
    body?: string;
    visibility?: "public" | "connections" | "private" | "draft";
    legalCategory?: string;
    hashtags?: string;
    linkUrl?: string;
    status?: "published" | "draft";
    title?: string;
  },
  meta: RequestMeta,
) {
  const existing = await requirePost(db, postId);
  if (existing.authorUserId !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Você não pode editar esta publicação.");
  }
  const now = new Date();
  const patch: Partial<typeof socialPosts.$inferInsert> = { updatedAt: now };
  if (input.body !== undefined) {
    patch.body = sanitizeText(input.body);
    patch.hashtags = hashtagsOf(input.body);
    patch.mentions = existing.mentions.filter((item) => input.body!.includes(`@${item.name}`));
  }
  if (input.title !== undefined && existing.kind === "article") {
    patch.title = sanitizeText(input.title) || existing.title;
  }
  if (existing.kind !== "article" && (input.body?.length ?? 0) > 5_000) {
    throw new AppError("VALIDATION_ERROR", "A publicação passa de 5.000 letras.");
  }
  // Em grupo a visibilidade é a do grupo e não muda na edição.
  if (existing.groupId) input = { ...input, visibility: undefined };
  if (input.visibility !== undefined) patch.visibility = input.visibility;
  if (input.legalCategory !== undefined) {
    patch.legalCategory = input.legalCategory ? sanitizeText(input.legalCategory) : null;
  }
  if (input.hashtags !== undefined) {
    patch.hashtags = input.hashtags ? sanitizeText(input.hashtags) : null;
  }
  if (input.linkUrl !== undefined) patch.linkUrl = input.linkUrl || null;

  let nextStatus = input.status ?? existing.status;
  const nextVisibility = input.visibility ?? existing.visibility;
  if (nextVisibility === "draft") nextStatus = "draft";
  if (input.status !== undefined || input.visibility !== undefined) {
    patch.status = nextStatus === "draft" ? "draft" : nextStatus;
    if (patch.status === "published" && !existing.publishedAt) {
      patch.publishedAt = now;
    }
  }

  const [row] = await db
    .update(socialPosts)
    .set(patch)
    .where(eq(socialPosts.id, postId))
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.post_updated",
    resourceType: "social_post",
    resourceId: postId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { post: await serializePost(db, row!, account.user.id) };
}

export async function deletePost(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  meta: RequestMeta,
) {
  const existing = await requirePost(db, postId);
  if (existing.authorUserId !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Você não pode remover esta publicação.");
  }
  const now = new Date();
  const [row] = await db
    .update(socialPosts)
    .set({ deletedAt: now, status: "removed", updatedAt: now })
    .where(eq(socialPosts.id, postId))
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.post_deleted",
    resourceType: "social_post",
    resourceId: postId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { post: await serializePost(db, row!, account.user.id) };
}

export async function getFeed(
  db: AppDatabase,
  account: SessionAccount | null,
  query: {
    mode?: "for_you" | "following" | "recent" | "saved";
    legalCategory?: string;
    cursor?: string;
    limit?: number;
    q?: string;
    hashtag?: string;
    authorUserId?: string;
    groupId?: string;
    kind?: "article" | "poll";
  },
) {
  if (query.groupId && !(await canReadGroup(db, query.groupId, account?.user.id ?? null))) {
    throw new AppError("AUTHORIZATION_ERROR", "Entre no grupo para ler as publicações.");
  }
  const mode = query.mode ?? "recent";
  const limit = query.limit ?? 20;
  const viewerId = account?.user.id ?? null;

  if ((mode === "following" || mode === "saved") && !viewerId) {
    throw new AppError(
      "AUTHENTICATION_ERROR",
      "Entre para continuar. Nenhuma alteração foi feita.",
    );
  }

  const filters: SQL[] = [eq(socialPosts.status, "published"), isNull(socialPosts.deletedAt)];

  if (query.kind) filters.push(eq(socialPosts.kind, query.kind));
  if (query.groupId) {
    filters.push(eq(socialPosts.groupId, query.groupId));
  } else if (mode === "saved") {
    // visibility filter applied after join via bookmarks
  } else if (mode === "following") {
    // authors filtered below
  } else if (query.authorUserId && query.authorUserId === viewerId) {
    // No próprio perfil a pessoa vê tudo que publicou.
  } else if (
    query.authorUserId &&
    viewerId &&
    (await areConnected(db, viewerId, query.authorUserId))
  ) {
    filters.push(inArray(socialPosts.visibility, ["public", "connections"]));
  } else {
    filters.push(eq(socialPosts.visibility, "public"));
  }
  if (query.authorUserId) {
    // O perfil mostra o que a pessoa escreveu e o que republicou.
    filters.push(
      sql`(${socialPosts.authorUserId} = ${query.authorUserId} or ${socialPosts.visibility} = 'public' and exists (select 1 from ${socialReposts} r where r.post_id = ${socialPosts.id} and r.user_id = ${query.authorUserId}))`,
    );
  }
  // Fora do grupo, o que é dele não aparece no perfil nem no feed de quem não participa.
  if (!query.groupId && mode !== "saved") {
    filters.push(
      sql`(${socialPosts.groupId} is null or exists (select 1 from ${socialGroups} g where g.id = ${socialPosts.groupId} and g.privacy = 'public' and g.removed_at is null))`,
    );
  }
  if (query.q) {
    const term = `%${escapeLike(query.q)}%`;
    filters.push(or(ilike(socialPosts.body, term), ilike(socialPosts.title, term))!);
  }
  if (query.hashtag) {
    filters.push(sql`${query.hashtag} = any(string_to_array(${socialPosts.hashtags}, ' '))`);
  }

  if (query.legalCategory) {
    filters.push(eq(socialPosts.legalCategory, query.legalCategory));
  }
  if (query.cursor) {
    filters.push(lt(socialPosts.publishedAt, new Date(query.cursor)));
  }

  let blocked = new Set<string>();
  let hidden = new Set<string>();
  if (viewerId) {
    [blocked, hidden] = await Promise.all([
      viewerBlockSet(db, viewerId),
      viewerHiddenPostIds(db, viewerId),
    ]);
  }

  let rows: Array<typeof socialPosts.$inferSelect> = [];

  if (mode === "saved" && viewerId) {
    const joined = await db
      .select({ post: socialPosts })
      .from(socialBookmarks)
      .innerJoin(socialPosts, eq(socialBookmarks.postId, socialPosts.id))
      .where(
        and(
          eq(socialBookmarks.userId, viewerId),
          eq(socialPosts.status, "published"),
          isNull(socialPosts.deletedAt),
          query.cursor ? lt(socialPosts.publishedAt, new Date(query.cursor)) : undefined,
          query.legalCategory ? eq(socialPosts.legalCategory, query.legalCategory) : undefined,
        ),
      )
      .orderBy(desc(socialPosts.publishedAt))
      .limit(limit + 20);
    rows = joined.map((r) => r.post);
  } else if (mode === "following" && viewerId) {
    const follows = await db
      .select({ followingUserId: socialFollows.followingUserId })
      .from(socialFollows)
      .where(eq(socialFollows.followerUserId, viewerId));
    const followingIds = follows.map((f) => f.followingUserId);
    if (followingIds.length === 0) {
      return { items: [], nextCursor: null };
    }
    rows = await db
      .select()
      .from(socialPosts)
      .where(
        and(
          ...filters,
          or(
            inArray(socialPosts.authorUserId, followingIds),
            sql`exists (select 1 from ${socialReposts} r join ${socialFollows} f on f.following_user_id = r.user_id where r.post_id = ${socialPosts.id} and f.follower_user_id = ${viewerId})`,
          ),
          // Seguir não basta para ver publicação restrita: precisa haver conexão aceita.
          or(
            eq(socialPosts.visibility, "public"),
            and(
              eq(socialPosts.visibility, "connections"),
              sql`exists (select 1 from social_connections c where c.status = 'accepted' and ((c.requester_user_id = ${viewerId} and c.addressee_user_id = ${socialPosts.authorUserId}) or (c.addressee_user_id = ${viewerId} and c.requester_user_id = ${socialPosts.authorUserId})))`,
            ),
          ),
        ),
      )
      .orderBy(desc(socialPosts.publishedAt))
      .limit(limit + 20);
  } else if (mode === "for_you") {
    rows = await db
      .select()
      .from(socialPosts)
      .where(and(...filters))
      .orderBy(desc(socialPosts.score7d), desc(socialPosts.publishedAt))
      .limit(limit + 20);
  } else {
    rows = await db
      .select()
      .from(socialPosts)
      .where(and(...filters))
      .orderBy(desc(socialPosts.publishedAt))
      .limit(limit + 20);
  }

  const filtered = rows
    .filter((row) => {
      if (viewerId && blocked.has(row.authorUserId)) return false;
      if (viewerId && hidden.has(row.id)) return false;
      return true;
    })
    .slice(0, limit);

  const items = [];
  for (const row of filtered) {
    if (mode === "saved") {
      // Salvou quando podia ler: se o autor fechou, a publicação sai da lista.
      const ok = await readablePost(db, viewerId, row.id).catch(() => null);
      if (!ok) continue;
    }
    items.push(await serializePost(db, row, viewerId));
  }
  const last = filtered[filtered.length - 1];
  return {
    items,
    nextCursor: last?.publishedAt ? iso(last.publishedAt) : null,
  };
}

export async function getPost(db: AppDatabase, account: SessionAccount | null, postId: string) {
  const viewerId = account?.user.id ?? null;
  const row = await readablePost(db, viewerId, postId);
  return { post: await serializePost(db, row, viewerId) };
}

export async function listComments(
  db: AppDatabase,
  account: SessionAccount | null,
  postId: string,
) {
  await getPost(db, account, postId);
  const rows = await db
    .select()
    .from(socialComments)
    .where(and(eq(socialComments.postId, postId), isNull(socialComments.deletedAt)))
    .orderBy(desc(socialComments.createdAt))
    .limit(200);
  const items = [];
  for (const row of rows) {
    items.push(serializeComment(row, await publicAuthorProjection(db, row.authorUserId)));
  }
  return { items };
}

export async function createComment(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  input: { body: string; parentCommentId?: string },
  meta: RequestMeta,
  deps?: SocialModuleDeps,
) {
  consumeRateLimit(deps, `social:comment:${account.user.id}`, "comentário");
  const post = await readablePost(db, account.user.id, postId);
  if (post.groupId) await requireMember(db, post.groupId, account.user.id);
  if (post.status !== "published") {
    throw new AppError("CONFLICT", "Não é possível comentar nesta publicação.");
  }
  if (input.parentCommentId) {
    const parent = await db.query.socialComments.findFirst({
      where: eq(socialComments.id, input.parentCommentId),
    });
    if (!parent || parent.postId !== postId || parent.deletedAt) {
      throw new AppError("NOT_FOUND", "Não encontramos o comentário pai.");
    }
    if (parent.parentCommentId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Respostas só são permitidas em um nível (sem encadear respostas).",
      );
    }
  }

  const now = new Date();
  const [row] = await db
    .insert(socialComments)
    .values({
      postId,
      authorUserId: account.user.id,
      parentCommentId: input.parentCommentId ?? null,
      body: sanitizeText(input.body),
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await db
    .update(socialPosts)
    .set({
      commentCount: sql`${socialPosts.commentCount} + 1`,
      ...bumpScore(SCORE_COMMENT),
      updatedAt: now,
    })
    .where(eq(socialPosts.id, postId));

  await notify(db, {
    userId: post.authorUserId,
    actorUserId: account.user.id,
    type: "comment",
    postId,
    commentId: row!.id,
    body: `${account.user.displayName} comentou na sua publicação.`,
  });

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.comment_created",
    resourceType: "social_comment",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });

  return {
    comment: serializeComment(row!, await publicAuthorProjection(db, account.user.id)),
  };
}

export async function updateComment(
  db: AppDatabase,
  account: SessionAccount,
  commentId: string,
  input: { body: string },
  meta: RequestMeta,
) {
  const existing = await db.query.socialComments.findFirst({
    where: eq(socialComments.id, commentId),
  });
  if (!existing || existing.deletedAt) {
    throw new AppError("NOT_FOUND", "Não encontramos este comentário.");
  }
  if (existing.authorUserId !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Você não pode editar este comentário.");
  }
  const now = new Date();
  const [row] = await db
    .update(socialComments)
    .set({ body: sanitizeText(input.body), updatedAt: now })
    .where(eq(socialComments.id, commentId))
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.comment_updated",
    resourceType: "social_comment",
    resourceId: commentId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return {
    comment: serializeComment(row!, await publicAuthorProjection(db, account.user.id)),
  };
}

export async function deleteComment(
  db: AppDatabase,
  account: SessionAccount,
  commentId: string,
  meta: RequestMeta,
) {
  const existing = await db.query.socialComments.findFirst({
    where: eq(socialComments.id, commentId),
  });
  if (!existing || existing.deletedAt) {
    throw new AppError("NOT_FOUND", "Não encontramos este comentário.");
  }
  if (existing.authorUserId !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Você não pode remover este comentário.");
  }
  const now = new Date();
  await db
    .update(socialComments)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(socialComments.id, commentId));
  await db
    .update(socialPosts)
    .set({
      commentCount: sql`GREATEST(${socialPosts.commentCount} - 1, 0)`,
      updatedAt: now,
    })
    .where(eq(socialPosts.id, existing.postId));
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.comment_deleted",
    resourceType: "social_comment",
    resourceId: commentId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { deleted: true };
}

export async function toggleLike(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  meta: RequestMeta,
) {
  const post = await readablePost(db, account.user.id, postId);
  if (post.status !== "published") {
    throw new AppError("CONFLICT", "Não é possível curtir esta publicação.");
  }
  const existing = await db.query.socialPostLikes.findFirst({
    where: and(eq(socialPostLikes.postId, postId), eq(socialPostLikes.userId, account.user.id)),
  });
  const now = new Date();
  if (existing) {
    await db.delete(socialPostLikes).where(eq(socialPostLikes.id, existing.id));
    await db
      .update(socialPosts)
      .set({
        likeCount: sql`GREATEST(${socialPosts.likeCount} - 1, 0)`,
        score7d: sql`GREATEST(${socialPosts.score7d} - ${SCORE_LIKE}, 0)`,
        score24h: sql`GREATEST(${socialPosts.score24h} - ${SCORE_LIKE}, 0)`,
        updatedAt: now,
      })
      .where(eq(socialPosts.id, postId));
    await recordAudit(db, {
      actorUserId: account.user.id,
      action: "social.like_removed",
      resourceType: "social_post",
      resourceId: postId,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
    });
    const refreshed = await requirePost(db, postId);
    return { liked: false, post: await serializePost(db, refreshed, account.user.id) };
  }

  try {
    await db.insert(socialPostLikes).values({
      postId,
      userId: account.user.id,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const refreshed = await requirePost(db, postId);
    return { liked: true, post: await serializePost(db, refreshed, account.user.id) };
  }

  await db
    .update(socialPosts)
    .set({
      likeCount: sql`${socialPosts.likeCount} + 1`,
      ...bumpScore(SCORE_LIKE),
      updatedAt: now,
    })
    .where(eq(socialPosts.id, postId));

  await notify(db, {
    userId: post.authorUserId,
    actorUserId: account.user.id,
    type: "like",
    postId,
    body: `${account.user.displayName} curtiu sua publicação.`,
  });

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.like_added",
    resourceType: "social_post",
    resourceId: postId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });

  const refreshed = await requirePost(db, postId);
  return { liked: true, post: await serializePost(db, refreshed, account.user.id) };
}

export async function toggleBookmark(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  meta: RequestMeta,
) {
  await readablePost(db, account.user.id, postId);
  const existing = await db.query.socialBookmarks.findFirst({
    where: and(eq(socialBookmarks.postId, postId), eq(socialBookmarks.userId, account.user.id)),
  });
  const now = new Date();
  if (existing) {
    await db.delete(socialBookmarks).where(eq(socialBookmarks.id, existing.id));
    await db
      .update(socialPosts)
      .set({
        bookmarkCount: sql`GREATEST(${socialPosts.bookmarkCount} - 1, 0)`,
        updatedAt: now,
      })
      .where(eq(socialPosts.id, postId));
    await recordAudit(db, {
      actorUserId: account.user.id,
      action: "social.bookmark_removed",
      resourceType: "social_post",
      resourceId: postId,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
    });
    const refreshed = await requirePost(db, postId);
    return { bookmarked: false, post: await serializePost(db, refreshed, account.user.id) };
  }

  try {
    await db.insert(socialBookmarks).values({ postId, userId: account.user.id });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const refreshed = await requirePost(db, postId);
    return { bookmarked: true, post: await serializePost(db, refreshed, account.user.id) };
  }

  await db
    .update(socialPosts)
    .set({
      bookmarkCount: sql`${socialPosts.bookmarkCount} + 1`,
      updatedAt: now,
    })
    .where(eq(socialPosts.id, postId));

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.bookmark_added",
    resourceType: "social_post",
    resourceId: postId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });

  const refreshed = await requirePost(db, postId);
  return { bookmarked: true, post: await serializePost(db, refreshed, account.user.id) };
}

export async function createRepost(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  input: { commentary?: string },
  meta: RequestMeta,
) {
  const post = await readablePost(db, account.user.id, postId);
  if (post.visibility !== "public" || post.groupId) {
    throw new AppError("CONFLICT", "Só dá para republicar o que é público.");
  }
  if (post.status !== "published") {
    throw new AppError("CONFLICT", "Não é possível republicar esta publicação.");
  }
  const existing = await db.query.socialReposts.findFirst({
    where: and(eq(socialReposts.postId, postId), eq(socialReposts.userId, account.user.id)),
  });
  if (existing) {
    throw new AppError("CONFLICT", "Você já republicou esta publicação.");
  }

  const now = new Date();
  try {
    await db.insert(socialReposts).values({
      postId,
      userId: account.user.id,
      commentary: input.commentary ? sanitizeText(input.commentary) : null,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("CONFLICT", "Você já republicou esta publicação.");
    }
    throw error;
  }

  await db
    .update(socialPosts)
    .set({
      repostCount: sql`${socialPosts.repostCount} + 1`,
      ...bumpScore(SCORE_REPOST),
      updatedAt: now,
    })
    .where(eq(socialPosts.id, postId));

  await notify(db, {
    userId: post.authorUserId,
    actorUserId: account.user.id,
    type: "repost",
    postId,
    body: `${account.user.displayName} republicou sua publicação.`,
  });

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.repost_created",
    resourceType: "social_post",
    resourceId: postId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });

  const refreshed = await requirePost(db, postId);
  return { reposted: true, post: await serializePost(db, refreshed, account.user.id) };
}

export async function hidePost(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  meta: RequestMeta,
) {
  await readablePost(db, account.user.id, postId);
  try {
    await db.insert(socialHides).values({ userId: account.user.id, postId });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.post_hidden",
    resourceType: "social_post",
    resourceId: postId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { hidden: true };
}

export async function blockUser(
  db: AppDatabase,
  account: SessionAccount,
  targetUserId: string,
  meta: RequestMeta,
) {
  if (targetUserId === account.user.id) {
    throw new AppError("VALIDATION_ERROR", "Você não pode bloquear a si mesmo.");
  }
  const target = await db.query.profiles.findFirst({ where: eq(profiles.userId, targetUserId) });
  if (!target) throw new AppError("NOT_FOUND", "Não encontramos este usuário.");

  try {
    await db.insert(socialBlocks).values({
      blockerUserId: account.user.id,
      blockedUserId: targetUserId,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }

  await db
    .delete(socialFollows)
    .where(
      or(
        and(
          eq(socialFollows.followerUserId, account.user.id),
          eq(socialFollows.followingUserId, targetUserId),
        ),
        and(
          eq(socialFollows.followerUserId, targetUserId),
          eq(socialFollows.followingUserId, account.user.id),
        ),
      ),
    );

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.user_blocked",
    resourceType: "user",
    resourceId: targetUserId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { blocked: true };
}

export async function unblockUser(
  db: AppDatabase,
  account: SessionAccount,
  targetUserId: string,
  meta: RequestMeta,
) {
  await db
    .delete(socialBlocks)
    .where(
      and(
        eq(socialBlocks.blockerUserId, account.user.id),
        eq(socialBlocks.blockedUserId, targetUserId),
      ),
    );
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.user_unblocked",
    resourceType: "user",
    resourceId: targetUserId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { blocked: false };
}

export async function listBlocked(db: AppDatabase, account: SessionAccount) {
  const rows = await db.query.socialBlocks.findMany({
    where: eq(socialBlocks.blockerUserId, account.user.id),
    limit: 200,
  });
  return {
    items: await Promise.all(rows.map((row) => publicAuthorProjection(db, row.blockedUserId))),
  };
}

export async function reportPost(
  db: AppDatabase,
  account: SessionAccount,
  postId: string,
  input: { reasonCode: string; description?: string },
  meta: RequestMeta,
) {
  const post = await readablePost(db, account.user.id, postId, {
    // Quem bloqueou uma pessoa continua podendo denunciá-la.
    ignoreBlock: true,
  });
  const [row] = await db
    .insert(socialReports)
    .values({
      reporterUserId: account.user.id,
      postId,
      reportedUserId: post.authorUserId,
      reasonCode: sanitizeText(input.reasonCode),
      description: input.description ? sanitizeText(input.description) : null,
      status: "open",
    })
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.post_reported",
    resourceType: "social_report",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return {
    report: {
      id: row!.id,
      postId: row!.postId,
      reasonCode: row!.reasonCode,
      status: row!.status,
      createdAt: iso(row!.createdAt),
    },
  };
}

export async function followUser(
  db: AppDatabase,
  account: SessionAccount,
  targetUserId: string,
  meta: RequestMeta,
) {
  if (targetUserId === account.user.id) {
    throw new AppError("VALIDATION_ERROR", "Você não pode seguir a si mesmo.");
  }
  const targetProfile = await ensureSocialProfile(db, targetUserId);
  if (targetProfile.whoCanFollow === "connections") {
    const connected = await areConnected(db, account.user.id, targetUserId);
    if (!connected) {
      throw new AppError(
        "AUTHORIZATION_ERROR",
        "Este perfil só aceita seguidores que já são conexões.",
      );
    }
  }

  try {
    await db.insert(socialFollows).values({
      followerUserId: account.user.id,
      followingUserId: targetUserId,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { following: true };
    }
    throw error;
  }

  await notify(db, {
    userId: targetUserId,
    actorUserId: account.user.id,
    type: "follow",
    body: `${account.user.displayName} começou a seguir você.`,
  });

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.follow",
    resourceType: "user",
    resourceId: targetUserId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { following: true };
}

export async function unfollowUser(
  db: AppDatabase,
  account: SessionAccount,
  targetUserId: string,
  meta: RequestMeta,
) {
  await db
    .delete(socialFollows)
    .where(
      and(
        eq(socialFollows.followerUserId, account.user.id),
        eq(socialFollows.followingUserId, targetUserId),
      ),
    );
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.unfollow",
    resourceType: "user",
    resourceId: targetUserId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { following: false };
}

function serializeConnection(row: typeof socialConnections.$inferSelect) {
  return {
    id: row.id,
    requesterUserId: row.requesterUserId,
    addresseeUserId: row.addresseeUserId,
    status: row.status,
    respondedAt: iso(row.respondedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export async function requestConnection(
  db: AppDatabase,
  account: SessionAccount,
  targetUserId: string,
  meta: RequestMeta,
) {
  if (targetUserId === account.user.id) {
    throw new AppError("VALIDATION_ERROR", "Você não pode conectar-se a si mesmo.");
  }
  const target = await ensureSocialProfile(db, targetUserId);
  if (target.whoCanConnect === "nobody") {
    throw new AppError("AUTHORIZATION_ERROR", "Este perfil não aceita pedidos de conexão.");
  }

  const existing = await db.query.socialConnections.findFirst({
    where: or(
      and(
        eq(socialConnections.requesterUserId, account.user.id),
        eq(socialConnections.addresseeUserId, targetUserId),
      ),
      and(
        eq(socialConnections.requesterUserId, targetUserId),
        eq(socialConnections.addresseeUserId, account.user.id),
      ),
    ),
  });

  if (existing) {
    if (existing.status === "accepted") {
      throw new AppError("CONFLICT", "Vocês já estão conectados.");
    }
    if (existing.status === "pending") {
      throw new AppError("CONFLICT", "Já existe um pedido de conexão pendente.");
    }
    const now = new Date();
    const [row] = await db
      .update(socialConnections)
      .set({
        requesterUserId: account.user.id,
        addresseeUserId: targetUserId,
        status: "pending",
        respondedAt: null,
        updatedAt: now,
      })
      .where(eq(socialConnections.id, existing.id))
      .returning();
    await notify(db, {
      userId: targetUserId,
      actorUserId: account.user.id,
      type: "connection_request",
      body: `${account.user.displayName} enviou um pedido de conexão.`,
    });
    return { connection: serializeConnection(row!) };
  }

  const [row] = await db
    .insert(socialConnections)
    .values({
      requesterUserId: account.user.id,
      addresseeUserId: targetUserId,
      status: "pending",
    })
    .returning();

  await notify(db, {
    userId: targetUserId,
    actorUserId: account.user.id,
    type: "connection_request",
    body: `${account.user.displayName} enviou um pedido de conexão.`,
  });

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.connection_requested",
    resourceType: "social_connection",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });

  return { connection: serializeConnection(row!) };
}

export async function respondConnection(
  db: AppDatabase,
  account: SessionAccount,
  connectionId: string,
  action: "accept" | "decline",
  meta: RequestMeta,
) {
  const existing = await db.query.socialConnections.findFirst({
    where: eq(socialConnections.id, connectionId),
  });
  if (!existing || existing.status !== "pending") {
    throw new AppError("NOT_FOUND", "Não encontramos este pedido de conexão.");
  }
  if (existing.addresseeUserId !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Você não pode responder este pedido.");
  }
  const now = new Date();
  const status = action === "accept" ? "accepted" : "declined";
  const [row] = await db
    .update(socialConnections)
    .set({ status, respondedAt: now, updatedAt: now })
    .where(eq(socialConnections.id, connectionId))
    .returning();

  if (action === "accept") {
    await notify(db, {
      userId: existing.requesterUserId,
      actorUserId: account.user.id,
      type: "connection_accepted",
      body: `${account.user.displayName} aceitou seu pedido de conexão.`,
    });
  }

  await recordAudit(db, {
    actorUserId: account.user.id,
    action: `social.connection_${action}`,
    resourceType: "social_connection",
    resourceId: connectionId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });

  return { connection: serializeConnection(row!) };
}

export async function cancelConnectionRequest(
  db: AppDatabase,
  account: SessionAccount,
  connectionId: string,
  meta: RequestMeta,
) {
  const existing = await db.query.socialConnections.findFirst({
    where: eq(socialConnections.id, connectionId),
  });
  if (!existing || existing.status !== "pending") {
    throw new AppError("NOT_FOUND", "Não encontramos este pedido de conexão.");
  }
  if (existing.requesterUserId !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Você não pode cancelar este pedido.");
  }
  const now = new Date();
  const [row] = await db
    .update(socialConnections)
    .set({ status: "cancelled", respondedAt: now, updatedAt: now })
    .where(eq(socialConnections.id, connectionId))
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.connection_cancelled",
    resourceType: "social_connection",
    resourceId: connectionId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { connection: serializeConnection(row!) };
}

export async function removeConnection(
  db: AppDatabase,
  account: SessionAccount,
  connectionId: string,
  meta: RequestMeta,
) {
  const existing = await db.query.socialConnections.findFirst({
    where: eq(socialConnections.id, connectionId),
  });
  if (!existing) {
    throw new AppError("NOT_FOUND", "Não encontramos esta conexão.");
  }
  const isParty =
    existing.requesterUserId === account.user.id || existing.addresseeUserId === account.user.id;
  if (!isParty) {
    throw new AppError("AUTHORIZATION_ERROR", "Você não pode remover esta conexão.");
  }

  if (existing.status === "pending" && existing.requesterUserId === account.user.id) {
    return cancelConnectionRequest(db, account, connectionId, meta);
  }

  if (existing.status !== "accepted") {
    throw new AppError("CONFLICT", "Só é possível remover conexões aceitas.");
  }

  await db.delete(socialConnections).where(eq(socialConnections.id, connectionId));
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "social.connection_removed",
    resourceType: "social_connection",
    resourceId: connectionId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return { removed: true };
}

export async function listConnections(db: AppDatabase, account: SessionAccount) {
  const rows = await db
    .select()
    .from(socialConnections)
    .where(
      and(
        or(
          eq(socialConnections.requesterUserId, account.user.id),
          eq(socialConnections.addresseeUserId, account.user.id),
        ),
        inArray(socialConnections.status, ["pending", "accepted"]),
      ),
    )
    .orderBy(desc(socialConnections.updatedAt))
    .limit(200);
  const items = [];
  for (const row of rows) {
    const incoming = row.addresseeUserId === account.user.id;
    items.push({
      ...serializeConnection(row),
      incoming,
      user: await publicAuthorProjection(db, incoming ? row.requesterUserId : row.addresseeUserId),
    });
  }
  return { items };
}

export async function listFollowers(
  db: AppDatabase,
  account: SessionAccount | null,
  userId: string,
) {
  // Só quem pode ver o perfil vê a lista.
  await getPublicProfile(db, account, userId);
  const rows = await db
    .select()
    .from(socialFollows)
    .where(eq(socialFollows.followingUserId, userId))
    .orderBy(desc(socialFollows.createdAt))
    .limit(100);
  const items = [];
  for (const row of rows) {
    items.push({
      ...serializeFollow(row),
      user: await publicAuthorProjection(db, row.followerUserId),
    });
  }
  return { items };
}

export async function listFollowing(
  db: AppDatabase,
  account: SessionAccount | null,
  userId: string,
) {
  await getPublicProfile(db, account, userId);
  const rows = await db
    .select()
    .from(socialFollows)
    .where(eq(socialFollows.followerUserId, userId))
    .orderBy(desc(socialFollows.createdAt))
    .limit(100);
  const items = [];
  for (const row of rows) {
    items.push({
      ...serializeFollow(row),
      user: await publicAuthorProjection(db, row.followingUserId),
    });
  }
  return { items };
}

function serializeFollow(row: typeof socialFollows.$inferSelect) {
  return {
    id: row.id,
    followerUserId: row.followerUserId,
    followingUserId: row.followingUserId,
    createdAt: iso(row.createdAt),
  };
}

export async function searchPeople(
  db: AppDatabase,
  account: SessionAccount,
  query: { q?: string; limit?: number; offset?: number },
) {
  const limit = query.limit ?? 20;
  const offset = query.offset ?? 0;
  const blocked = await viewerBlockSet(db, account.user.id);
  const filters: SQL[] = [
    sql`${socialProfiles.profileVisibility} <> 'private'`,
    sql`${profiles.userId} <> ${account.user.id}`,
  ];
  if (query.q) {
    filters.push(ilike(profiles.displayName, `%${escapeLike(query.q)}%`));
  }
  const rows = await db
    .select({
      userId: profiles.userId,
      displayName: profiles.displayName,
    })
    .from(profiles)
    .innerJoin(socialProfiles, eq(socialProfiles.userId, profiles.userId))
    .where(and(...filters))
    .orderBy(profiles.displayName)
    .limit(limit)
    .offset(offset);

  const items = [];
  for (const row of rows) {
    if (blocked.has(row.userId)) continue;
    items.push(await publicAuthorProjection(db, row.userId));
  }
  return { items };
}

export async function getTrending(
  db: AppDatabase,
  account: SessionAccount | null,
  query: { window?: "24h" | "7d" | "30d"; limit?: number },
) {
  const limit = query.limit ?? 20;
  const window = query.window ?? "7d";
  const scoreCol = window === "24h" ? socialPosts.score24h : socialPosts.score7d;
  const viewerId = account?.user.id ?? null;

  let blocked = new Set<string>();
  let hidden = new Set<string>();
  if (viewerId) {
    [blocked, hidden] = await Promise.all([
      viewerBlockSet(db, viewerId),
      viewerHiddenPostIds(db, viewerId),
    ]);
  }

  const rows = await db
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.status, "published"),
        eq(socialPosts.visibility, "public"),
        isNull(socialPosts.deletedAt),
        sql`${scoreCol} > 0`,
      ),
    )
    .orderBy(desc(scoreCol), desc(socialPosts.publishedAt))
    .limit(limit + 20);

  const filtered = rows
    .filter((row) => {
      if (viewerId && blocked.has(row.authorUserId)) return false;
      if (viewerId && hidden.has(row.id)) return false;
      return true;
    })
    .slice(0, limit);

  const items = [];
  for (const row of filtered) {
    items.push(await serializePost(db, row, viewerId));
  }
  return { items, window };
}

export async function listNotifications(
  db: AppDatabase,
  account: SessionAccount,
  query: { limit?: number; unreadOnly?: boolean },
) {
  const limit = query.limit ?? 30;
  const filters: SQL[] = [eq(socialNotifications.userId, account.user.id)];
  if (query.unreadOnly) filters.push(isNull(socialNotifications.readAt));
  const rows = await db
    .select()
    .from(socialNotifications)
    .where(and(...filters))
    .orderBy(desc(socialNotifications.createdAt))
    .limit(limit);
  return {
    items: rows.map((row) => ({
      id: row.id,
      type: row.type,
      body: row.body,
      postId: row.postId,
      commentId: row.commentId,
      actorUserId: row.actorUserId,
      readAt: iso(row.readAt),
      createdAt: iso(row.createdAt),
    })),
  };
}

export async function markNotificationRead(
  db: AppDatabase,
  account: SessionAccount,
  notificationId: string,
) {
  const existing = await db.query.socialNotifications.findFirst({
    where: and(
      eq(socialNotifications.id, notificationId),
      eq(socialNotifications.userId, account.user.id),
    ),
  });
  if (!existing) throw new AppError("NOT_FOUND", "Não encontramos esta notificação.");
  if (!existing.readAt) {
    await db
      .update(socialNotifications)
      .set({ readAt: new Date() })
      .where(eq(socialNotifications.id, notificationId));
  }
  return { read: true };
}

export async function markAllNotificationsRead(db: AppDatabase, account: SessionAccount) {
  await db
    .update(socialNotifications)
    .set({ readAt: new Date() })
    .where(
      and(eq(socialNotifications.userId, account.user.id), isNull(socialNotifications.readAt)),
    );
  return { read: true };
}

export async function getPublicProfile(
  db: AppDatabase,
  account: SessionAccount | null,
  userId: string,
) {
  const identity = await db.query.profiles.findFirst({ where: eq(profiles.userId, userId) });
  if (!identity) throw new AppError("NOT_FOUND", "Não encontramos este perfil.");

  const viewerId = account?.user.id ?? null;
  // Quem nunca usou a rede não tem perfil público: o cadastro da pessoa não vira página.
  const social =
    viewerId === userId
      ? await ensureSocialProfile(db, userId)
      : await db.query.socialProfiles.findFirst({ where: eq(socialProfiles.userId, userId) });
  if (!social) throw new AppError("NOT_FOUND", "Não encontramos este perfil.");

  if (social.profileVisibility === "private" && viewerId !== userId) {
    throw new AppError("NOT_FOUND", "Não encontramos este perfil.");
  }
  if (social.profileVisibility === "connections" && viewerId !== userId) {
    if (!viewerId || !(await areConnected(db, viewerId, userId))) {
      throw new AppError("NOT_FOUND", "Não encontramos este perfil.");
    }
  }

  if (viewerId) {
    const blocked = await viewerBlockSet(db, viewerId);
    if (blocked.has(userId)) {
      throw new AppError("NOT_FOUND", "Não encontramos este perfil.");
    }
  }

  const author = await publicAuthorProjection(db, userId);
  let following = false;
  let connected = false;
  let connection: { id: string; status: string; incoming: boolean } | null = null;
  if (viewerId && viewerId !== userId) {
    const link = await db.query.socialConnections.findFirst({
      where: and(
        inArray(socialConnections.status, ["pending", "accepted"]),
        or(
          and(
            eq(socialConnections.requesterUserId, viewerId),
            eq(socialConnections.addresseeUserId, userId),
          ),
          and(
            eq(socialConnections.requesterUserId, userId),
            eq(socialConnections.addresseeUserId, viewerId),
          ),
        ),
      ),
    });
    if (link) {
      connection = {
        id: link.id,
        status: link.status,
        incoming: link.addresseeUserId === viewerId,
      };
    }
    const follow = await db.query.socialFollows.findFirst({
      where: and(
        eq(socialFollows.followerUserId, viewerId),
        eq(socialFollows.followingUserId, userId),
      ),
    });
    following = Boolean(follow);
    connected = await areConnected(db, viewerId, userId);
  }

  const [followersCount] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(socialFollows)
    .where(eq(socialFollows.followingUserId, userId));
  const [followingCount] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(socialFollows)
    .where(eq(socialFollows.followerUserId, userId));

  return {
    profile: {
      ...serializeSocialProfile(social),
      bio: social.profileVisibility === "private" && viewerId !== userId ? null : social.bio,
    },
    author,
    following,
    connected,
    connection,
    mine: viewerId === userId,
    counts: {
      followers: followersCount?.value ?? 0,
      following: followingCount?.value ?? 0,
    },
  };
}
