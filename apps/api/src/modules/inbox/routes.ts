import {
  openSupportSchema,
  parseInput,
  sendChatMessageSchema,
  updateSupportSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { listNotices, noticeCounts, readNotices } from "./notices.js";
import {
  closeSupport,
  deleteMessage,
  isPartner,
  listThreads,
  openDirect,
  openOrderThread,
  openSupport,
  readThread,
  sendMessage,
  supportDetail,
  supportQueue,
  supportReply,
  supportUpdate,
  urgentMinutes,
  type InboxDeps,
} from "./service.js";
import { urgentReport } from "./urgent.js";

export async function registerInboxRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { db } = deps;
  const inbox: InboxDeps = { db, email: deps.email, webOrigin: deps.webOrigin };
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const id = (request: FastifyRequest) =>
    parseInput(uuidSchema, (request.params as { id: string }).id);
  const paced = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.get("/notices", async (request) => listNotices(db, await who(request)));
  app.get("/notices/count", async (request) => noticeCounts(db, await who(request)));
  app.post("/notices/read", async (request) => readNotices(db, await who(request)));

  app.get("/inbox", async (request) => {
    const { tipo } = parseInput(
      z.object({ tipo: z.enum(["order", "support", "direct"]).optional() }),
      request.query,
    );
    const account = await who(request);
    const [threads, partner, urgent] = await Promise.all([
      listThreads(db, account, tipo),
      isPartner(db, account.user.id),
      urgentMinutes(db, account),
    ]);
    return { ...threads, partner, urgentMinutes: urgent };
  });
  app.get("/organizations/:id/critical-support", async (request) =>
    urgentReport(db, await who(request), id(request)),
  );
  app.get("/inbox/threads/:id", async (request) => {
    const { after } = parseInput(z.object({ after: z.iso.datetime().optional() }), request.query);
    return readThread(db, await who(request), id(request), after ? new Date(after) : undefined);
  });
  app.post("/inbox/threads/:id/messages", paced, async (request, reply) =>
    reply
      .status(201)
      .send(
        await sendMessage(
          inbox,
          await who(request),
          id(request),
          parseInput(sendChatMessageSchema, request.body),
        ),
      ),
  );
  app.post("/inbox/threads/:id/close", async (request) =>
    closeSupport(db, await who(request), id(request)),
  );
  app.delete("/inbox/messages/:id", async (request) =>
    deleteMessage(db, await who(request), id(request)),
  );
  app.post("/inbox/support", paced, async (request, reply) =>
    reply
      .status(201)
      .send(
        await openSupport(inbox, await who(request), parseInput(openSupportSchema, request.body)),
      ),
  );
  app.post("/inbox/orders/:id", paced, async (request, reply) =>
    reply.status(201).send(await openOrderThread(db, await who(request), id(request))),
  );
  app.post("/inbox/direct/:id", paced, async (request, reply) =>
    reply.status(201).send(await openDirect(db, await who(request), id(request))),
  );

  const root = "/platform/support";
  app.get(root, async (request) =>
    supportQueue(
      db,
      await who(request),
      parseInput(
        z.object({
          status: z.enum(["waiting_team", "waiting_user", "closed"]).optional(),
          audience: z.enum(["client", "partner"]).optional(),
          q: z.string().trim().max(100).optional(),
        }),
        request.query,
      ),
    ),
  );
  app.get(`${root}/:id`, async (request) => supportDetail(db, await who(request), id(request)));
  app.post(`${root}/:id/messages`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await supportReply(
          inbox,
          await who(request),
          id(request),
          parseInput(sendChatMessageSchema, request.body),
        ),
      ),
  );
  app.patch(`${root}/:id`, async (request) =>
    supportUpdate(
      db,
      await who(request),
      id(request),
      parseInput(updateSupportSchema, request.body),
      meta(request),
    ),
  );
}
