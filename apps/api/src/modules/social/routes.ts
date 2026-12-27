import { z } from "zod";
import {
  joinGroup,
  leaveGroup,
  listGroups,
  moderateMember,
  readGroup,
  removeGroup,
  saveGroup,
} from "./groups.js";
import {
  createSocialCommentSchema,
  newsQuerySchema,
  createSocialPostSchema,
  createSocialReportSchema,
  createStorySchema,
  groupMemberActionSchema,
  moderateReportSchema,
  pollVoteSchema,
  socialGroupSchema,
  parseInput,
  patchSocialProfileSchema,
  socialFeedQuerySchema,
  socialNotificationsQuerySchema,
  socialSearchPeopleSchema,
  socialTrendingQuerySchema,
  updateSocialCommentSchema,
  updateSocialPostSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { adminNews, hideNews, listNews } from "./news.js";
import { mediaDeps } from "../media/routes.js";
import {
  createStory,
  decideReport,
  deleteStory,
  listStories,
  moderationQueue,
  reportContent,
  viewStory,
} from "./extras.js";
import { meta, readAccount, requireAccount, type ApiDeps } from "../auth/routes.js";
import {
  blockUser,
  listBlocked,
  unblockUser,
  createComment,
  createPost,
  createRepost,
  deleteComment,
  deletePost,
  followUser,
  getFeed,
  getOrCreateMySocialProfile,
  getPost,
  getPublicProfile,
  getTrending,
  hidePost,
  listComments,
  listConnections,
  listFollowers,
  listFollowing,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  patchMySocialProfile,
  removeConnection,
  reportPost,
  requestConnection,
  respondConnection,
  searchPeople,
  toggleBookmark,
  toggleLike,
  unfollowUser,
  updateComment,
  updatePost,
  votePoll,
  type SocialModuleDeps,
} from "./service.js";

type Params = {
  postId?: string;
  commentId?: string;
  userId?: string;
  id?: string;
};

function socialDeps(deps: ApiDeps): SocialModuleDeps {
  return { rateLimiter: deps.rateLimiter };
}

/** Sessão opcional para feeds/perfis públicos. */
async function optionalAccount(deps: ApiDeps, request: FastifyRequest) {
  try {
    return await readAccount(deps, request);
  } catch {
    return null;
  }
}

export async function registerSocialRoutes(app: FastifyInstance, deps: ApiDeps) {
  const moduleDeps = () => socialDeps(deps);

  app.get("/social/feed", async (request) => {
    const account = await optionalAccount(deps, request);
    const query = parseInput(socialFeedQuerySchema, request.query ?? {});
    return getFeed(deps.db, account, query);
  });

  const param = (request: FastifyRequest, key: keyof Params) =>
    parseInput(uuidSchema, (request.params as Params)[key]);
  app.get("/social/stories", async (request) =>
    listStories(deps.db, await requireAccount(deps, request)),
  );
  app.post("/social/stories", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const body = parseInput(createStorySchema, request.body);
    return reply.status(201).send(await createStory(deps.db, account, body));
  });
  app.post("/social/stories/:id/view", async (request) =>
    viewStory(deps.db, await requireAccount(deps, request), param(request, "id")),
  );
  app.delete("/social/stories/:id", async (request) =>
    deleteStory(mediaDeps(deps), await requireAccount(deps, request), param(request, "id")),
  );
  app.post("/social/comments/:commentId/reports", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const body = parseInput(createSocialReportSchema, request.body);
    return reply
      .status(201)
      .send(
        await reportContent(deps.db, account, { commentId: param(request, "commentId") }, body),
      );
  });
  app.post("/social/users/:userId/reports", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const body = parseInput(createSocialReportSchema, request.body);
    return reply
      .status(201)
      .send(await reportContent(deps.db, account, { userId: param(request, "userId") }, body));
  });
  app.post("/social/posts/:postId/votes", async (request) =>
    votePoll(
      deps.db,
      await requireAccount(deps, request),
      param(request, "postId"),
      parseInput(pollVoteSchema, request.body).optionId,
    ),
  );
  app.get("/social/groups", async (request) => {
    const query = parseInput(
      z.object({ q: z.string().trim().max(80).optional(), mine: z.enum(["1"]).optional() }),
      request.query,
    );
    return listGroups(deps.db, await requireAccount(deps, request), {
      ...(query.q ? { q: query.q } : {}),
      mine: query.mine === "1",
    });
  });
  app.post("/social/groups", async (request, reply) =>
    reply
      .status(201)
      .send(
        await saveGroup(
          deps.db,
          await requireAccount(deps, request),
          null,
          parseInput(socialGroupSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get("/social/groups/:id", async (request) =>
    readGroup(deps.db, await requireAccount(deps, request), param(request, "id")),
  );
  app.put("/social/groups/:id", async (request) =>
    saveGroup(
      deps.db,
      await requireAccount(deps, request),
      param(request, "id"),
      parseInput(socialGroupSchema, request.body),
      meta(request),
    ),
  );
  app.post("/social/groups/:id/join", async (request) =>
    joinGroup(deps.db, await requireAccount(deps, request), param(request, "id")),
  );
  app.post("/social/groups/:id/leave", async (request) =>
    leaveGroup(deps.db, await requireAccount(deps, request), param(request, "id")),
  );
  app.post("/social/groups/:id/members/:userId", async (request) =>
    moderateMember(
      deps.db,
      await requireAccount(deps, request),
      param(request, "id"),
      param(request, "userId"),
      parseInput(groupMemberActionSchema, request.body).action,
      meta(request),
    ),
  );
  app.post("/platform/social/groups/:id/remove", async (request) =>
    removeGroup(
      deps.db,
      await requireAccount(deps, request),
      param(request, "id"),
      parseInput(z.object({ reason: z.string().trim().min(5).max(500) }), request.body).reason,
      meta(request),
    ),
  );
  app.get("/social/news", async (request) =>
    listNews(deps.db, parseInput(newsQuerySchema, request.query ?? {})),
  );
  app.get("/platform/news", async (request) => {
    requirePlatformPermission(await requireAccount(deps, request), "platform.social.moderate");
    return adminNews(deps.db);
  });
  app.post("/platform/news/:id", async (request) => {
    requirePlatformPermission(await requireAccount(deps, request), "platform.social.moderate");
    const { hidden } = parseInput(z.object({ hidden: z.boolean() }), request.body);
    return hideNews(deps.db, param(request, "id"), hidden);
  });
  app.get("/platform/social", async (request) =>
    moderationQueue(deps.db, await requireAccount(deps, request)),
  );
  app.post("/platform/social/reports/:id", async (request) =>
    decideReport(
      deps.db,
      await requireAccount(deps, request),
      param(request, "id"),
      parseInput(moderateReportSchema, request.body),
      meta(request),
    ),
  );

  app.get("/social/trending", async (request) => {
    const account = await optionalAccount(deps, request);
    const query = parseInput(socialTrendingQuerySchema, request.query ?? {});
    return getTrending(deps.db, account, query);
  });

  app.get("/social/posts/:postId", async (request) => {
    const account = await optionalAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    return getPost(deps.db, account, postId);
  });

  app.post("/social/posts", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const body = parseInput(createSocialPostSchema, request.body ?? {});
    const result = await createPost(deps.db, account, body, meta(request), moduleDeps());
    return reply.status(201).send(result);
  });

  app.patch("/social/posts/:postId", async (request) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    const body = parseInput(updateSocialPostSchema, request.body ?? {});
    return updatePost(deps.db, account, postId, body, meta(request));
  });

  app.delete("/social/posts/:postId", async (request) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    return deletePost(deps.db, account, postId, meta(request));
  });

  app.post("/social/posts/:postId/likes", async (request) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    return toggleLike(deps.db, account, postId, meta(request));
  });

  app.post("/social/posts/:postId/comments", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    const body = parseInput(createSocialCommentSchema, request.body ?? {});
    const result = await createComment(deps.db, account, postId, body, meta(request), moduleDeps());
    return reply.status(201).send(result);
  });

  app.get("/social/posts/:postId/comments", async (request) => {
    const account = await optionalAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    return listComments(deps.db, account, postId);
  });

  app.patch("/social/comments/:commentId", async (request) => {
    const account = await requireAccount(deps, request);
    const commentId = parseInput(uuidSchema, (request.params as Params).commentId);
    const body = parseInput(updateSocialCommentSchema, request.body ?? {});
    return updateComment(deps.db, account, commentId, body, meta(request));
  });

  app.delete("/social/comments/:commentId", async (request) => {
    const account = await requireAccount(deps, request);
    const commentId = parseInput(uuidSchema, (request.params as Params).commentId);
    return deleteComment(deps.db, account, commentId, meta(request));
  });

  app.post("/social/posts/:postId/reposts", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    const body = (request.body ?? {}) as { commentary?: string };
    const result = await createRepost(
      deps.db,
      account,
      postId,
      { commentary: typeof body.commentary === "string" ? body.commentary : undefined },
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.post("/social/posts/:postId/bookmarks", async (request) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    return toggleBookmark(deps.db, account, postId, meta(request));
  });

  app.post("/social/posts/:postId/hide", async (request) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    return hidePost(deps.db, account, postId, meta(request));
  });

  app.post("/social/posts/:postId/reports", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const postId = parseInput(uuidSchema, (request.params as Params).postId);
    const body = parseInput(createSocialReportSchema, request.body ?? {});
    const result = await reportPost(deps.db, account, postId, body, meta(request));
    return reply.status(201).send(result);
  });

  app.get("/social/users/:userId", async (request) => {
    const account = await optionalAccount(deps, request);
    const userId = parseInput(uuidSchema, (request.params as Params).userId);
    return getPublicProfile(deps.db, account, userId);
  });

  app.post("/social/users/:userId/follow", async (request) => {
    const account = await requireAccount(deps, request);
    const userId = parseInput(uuidSchema, (request.params as Params).userId);
    return followUser(deps.db, account, userId, meta(request));
  });

  app.delete("/social/users/:userId/follow", async (request) => {
    const account = await requireAccount(deps, request);
    const userId = parseInput(uuidSchema, (request.params as Params).userId);
    return unfollowUser(deps.db, account, userId, meta(request));
  });

  app.get("/social/users/:userId/followers", async (request) => {
    const account = await optionalAccount(deps, request);
    const userId = parseInput(uuidSchema, (request.params as Params).userId);
    return listFollowers(deps.db, account, userId);
  });

  app.get("/social/users/:userId/following", async (request) => {
    const account = await optionalAccount(deps, request);
    const userId = parseInput(uuidSchema, (request.params as Params).userId);
    return listFollowing(deps.db, account, userId);
  });

  app.get("/social/people", async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(socialSearchPeopleSchema, request.query ?? {});
    return searchPeople(deps.db, account, query);
  });

  app.get("/social/connections", async (request) => {
    const account = await requireAccount(deps, request);
    return listConnections(deps.db, account);
  });

  app.post("/social/connections/requests", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const body = request.body as { userId?: string };
    const userId = parseInput(uuidSchema, body?.userId);
    const result = await requestConnection(deps.db, account, userId, meta(request));
    return reply.status(201).send(result);
  });

  app.post("/social/connections/requests/:id/accept", async (request) => {
    const account = await requireAccount(deps, request);
    const id = parseInput(uuidSchema, (request.params as Params).id);
    return respondConnection(deps.db, account, id, "accept", meta(request));
  });

  app.post("/social/connections/requests/:id/decline", async (request) => {
    const account = await requireAccount(deps, request);
    const id = parseInput(uuidSchema, (request.params as Params).id);
    return respondConnection(deps.db, account, id, "decline", meta(request));
  });

  app.delete("/social/connections/:id", async (request) => {
    const account = await requireAccount(deps, request);
    const id = parseInput(uuidSchema, (request.params as Params).id);
    return removeConnection(deps.db, account, id, meta(request));
  });

  app.post("/social/users/:userId/block", async (request) => {
    const account = await requireAccount(deps, request);
    const userId = parseInput(uuidSchema, (request.params as Params).userId);
    return blockUser(deps.db, account, userId, meta(request));
  });

  app.delete("/social/users/:userId/block", async (request) => {
    const account = await requireAccount(deps, request);
    const userId = parseInput(uuidSchema, (request.params as Params).userId);
    return unblockUser(deps.db, account, userId, meta(request));
  });
  app.get("/social/blocks", async (request) =>
    listBlocked(deps.db, await requireAccount(deps, request)),
  );

  app.get("/social/me", async (request) => {
    const account = await requireAccount(deps, request);
    return getOrCreateMySocialProfile(deps.db, account);
  });

  app.patch("/social/me", async (request) => {
    const account = await requireAccount(deps, request);
    const body = parseInput(patchSocialProfileSchema, request.body ?? {});
    return patchMySocialProfile(deps.db, account, body, meta(request));
  });

  app.get("/social/notifications", async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(socialNotificationsQuerySchema, request.query ?? {});
    return listNotifications(deps.db, account, query);
  });

  app.post("/social/notifications/read-all", async (request) => {
    const account = await requireAccount(deps, request);
    return markAllNotificationsRead(deps.db, account);
  });

  app.post("/social/notifications/:id/read", async (request) => {
    const account = await requireAccount(deps, request);
    const id = parseInput(uuidSchema, (request.params as Params).id);
    return markNotificationRead(deps.db, account, id);
  });
}
