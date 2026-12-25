import {
  areaInputSchema,
  areaPatchSchema,
  campaignActionSchema,
  connectionInputSchema,
  connectionPatchSchema,
  listInputSchema,
  listPatchSchema,
  orderSchema,
  orgNameSchema,
  parseInput,
  postModerationSchema,
  recordInputSchema,
  recordPatchSchema,
  recordQuerySchema,
  siteSettingsSchema,
  staffPatchSchema,
  userNameSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { readMultipartFile } from "../documents/upload.js";
import type { HubContext } from "../integration-hub/context.js";
import * as connections from "./connections.js";
import * as people from "./people.js";
import * as service from "./service.js";
import { getSite, publicSite, saveSite } from "./site.js";

/** Apagar não volta: a tela pergunta e o pedido precisa dizer que perguntou. */
const confirmed = z.object({ confirm: z.literal("1") });

export async function registerBackofficeRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  ctx: HubContext,
): Promise<void> {
  const { db } = deps;
  const root = "/platform/backoffice";
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const text = (request: FastifyRequest, key: string) =>
    parseInput(z.string().min(1).max(80), (request.params as Record<string, string>)[key]);
  const id = (request: FastifyRequest, key = "id") =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  /** Chama serviços externos ou lê arquivo grande: tem limite próprio. */
  const slow = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.get(root, async (request) => service.getMenu(db, await who(request)));
  app.put(`${root}/menu`, async (request) =>
    service.orderAreas(
      db,
      await who(request),
      parseInput(orderSchema, request.body).keys,
      meta(request),
    ),
  );
  app.post(`${root}/areas`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await service.createArea(
          db,
          await who(request),
          parseInput(areaInputSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get(`${root}/areas/:key`, async (request) =>
    service.getArea(db, await who(request), text(request, "key")),
  );
  app.patch(`${root}/areas/:key`, async (request) =>
    service.updateArea(
      db,
      await who(request),
      text(request, "key"),
      parseInput(areaPatchSchema, request.body),
      meta(request),
    ),
  );
  app.delete(`${root}/areas/:key`, async (request) => {
    parseInput(confirmed, request.query);
    return service.deleteArea(db, await who(request), text(request, "key"), meta(request));
  });

  app.post(`${root}/areas/:key/lists`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await service.createList(
          db,
          await who(request),
          text(request, "key"),
          parseInput(listInputSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.patch(`${root}/lists/:id`, async (request) =>
    service.updateList(
      db,
      await who(request),
      id(request),
      parseInput(listPatchSchema, request.body),
      meta(request),
    ),
  );
  app.delete(`${root}/lists/:id`, async (request) => {
    parseInput(confirmed, request.query);
    return service.deleteList(db, await who(request), id(request), meta(request));
  });

  app.get(`${root}/lists/:id/records`, async (request) =>
    service.listRecords(
      db,
      await who(request),
      id(request),
      parseInput(recordQuerySchema, request.query),
    ),
  );
  app.post(`${root}/lists/:id/records`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await service.createRecord(
          ctx,
          await who(request),
          id(request),
          parseInput(recordInputSchema, request.body).values,
          meta(request),
        ),
      ),
  );
  app.post(`${root}/lists/:id/import`, slow, async (request) => {
    const account = await who(request);
    const file = await readMultipartFile(request, 4 * 1024 * 1024);
    return service.importRecords(db, account, id(request), file, meta(request));
  });
  app.get(`${root}/lists/:id/export`, slow, async (request, reply) => {
    const file = await service.exportRecords(db, await who(request), id(request), meta(request));
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${file.filename}"`)
      .header("cache-control", "no-store")
      .send(file.body);
  });
  app.patch(`${root}/records/:id`, async (request) =>
    service.updateRecord(
      ctx,
      await who(request),
      id(request),
      parseInput(recordPatchSchema, request.body),
      meta(request),
    ),
  );
  app.delete(`${root}/records/:id`, async (request) => {
    parseInput(confirmed, request.query);
    return service.deleteRecord(ctx, await who(request), id(request), meta(request));
  });

  app.post(`${root}/areas/:key/connections`, slow, async (request, reply) =>
    reply
      .status(201)
      .send(
        await connections.createConnection(
          ctx,
          await who(request),
          text(request, "key"),
          parseInput(connectionInputSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.patch(`${root}/connections/:id`, slow, async (request) =>
    connections.updateConnection(
      ctx,
      await who(request),
      id(request),
      parseInput(connectionPatchSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/connections/:id/sync`, slow, async (request) =>
    connections.syncNow(ctx, await who(request), id(request)),
  );
  app.post(`${root}/connections/:id/address`, async (request) =>
    connections.renewIncoming(ctx, await who(request), id(request), meta(request)),
  );
  app.delete(`${root}/connections/:id`, async (request) => {
    parseInput(confirmed, request.query);
    return connections.deleteConnection(ctx, await who(request), id(request), meta(request));
  });
  app.get(`${root}/areas/:key/ads`, async (request) =>
    connections.getAds(
      ctx,
      await who(request),
      text(request, "key"),
      parseInput(
        z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }),
        request.query,
      ).days,
    ),
  );
  app.get(`${root}/connections/:id/campaigns`, slow, async (request) =>
    connections.listCampaigns(ctx, await who(request), id(request)),
  );
  app.post(`${root}/connections/:id/campaigns/:campaign`, slow, async (request) =>
    connections.switchCampaign(
      ctx,
      await who(request),
      id(request),
      text(request, "campaign"),
      parseInput(campaignActionSchema, request.body).action === "activate",
      meta(request),
    ),
  );

  app.post(
    "/webhooks/empresa/:token",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } }, bodyLimit: 256 * 1024 },
    async (request) => connections.receive(ctx, text(request, "token"), request.body),
  );

  app.get("/public/site", async (_request, reply) =>
    reply.header("cache-control", "public, max-age=60").send(await publicSite(db)),
  );
  app.get("/platform/site", async (request) => getSite(db, await who(request)));
  app.put("/platform/site", async (request) =>
    saveSite(db, await who(request), parseInput(siteSettingsSchema, request.body), meta(request)),
  );

  app.get("/platform/users/:id", async (request) =>
    people.getUser(db, await who(request), id(request)),
  );
  app.patch("/platform/users/:id", async (request) =>
    people.renameUser(
      db,
      await who(request),
      id(request),
      parseInput(userNameSchema, request.body).displayName,
      meta(request),
    ),
  );
  app.post("/platform/users/:id/end-sessions", async (request) =>
    people.endSessions(db, await who(request), id(request), meta(request)),
  );
  app.post("/platform/users/:id/reset", slow, async (request) =>
    people.sendReset(deps, await who(request), id(request), meta(request)),
  );
  app.get("/platform/organizations/:id", async (request) =>
    people.getOrganization(db, await who(request), id(request)),
  );
  app.patch("/platform/organizations/:id", async (request) =>
    people.renameOrganization(
      db,
      await who(request),
      id(request),
      parseInput(orgNameSchema, request.body).name,
      meta(request),
    ),
  );
  app.patch("/platform/staff/:id", async (request) =>
    people.updateStaff(
      db,
      await who(request),
      id(request),
      parseInput(staffPatchSchema, request.body),
      meta(request),
    ),
  );
  app.get("/platform/staff/invites", async (request) => people.listInvites(db, await who(request)));
  app.delete("/platform/staff/invites/:id", async (request) =>
    people.revokeInvite(db, await who(request), id(request), meta(request)),
  );
  app.get("/platform/social/posts", async (request) =>
    people.listPosts(
      db,
      await who(request),
      parseInput(z.object({ q: z.string().trim().max(120).optional() }), request.query).q,
    ),
  );
  app.post("/platform/social/posts/:id", async (request) =>
    people.moderatePost(
      db,
      await who(request),
      id(request),
      parseInput(postModerationSchema, request.body),
      meta(request),
    ),
  );
}
