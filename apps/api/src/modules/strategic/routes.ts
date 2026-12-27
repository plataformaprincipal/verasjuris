import { recordAudit } from "@verasjuris/audit";
import {
  centralQuerySchema,
  opportunitySchema,
  parseInput,
  runToolSchema,
  turnSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { SESSION_COOKIE } from "@verasjuris/security/constants";
import { asUser } from "../assistant/routes.js";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { removeRecord } from "../practice/records.js";
import { trackingBoard } from "../matters/tracking.js";
import * as central from "./central.js";
import * as tools from "./tools.js";

export async function registerStrategicRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  ctx: tools.ToolDeps,
): Promise<void> {
  const param = (request: FastifyRequest, key: string) =>
    (request.params as Record<string, string>)[key];
  const id = (request: FastifyRequest) => parseInput(uuidSchema, param(request, "id"));
  const who = async (request: FastifyRequest): Promise<tools.Caller> => ({
    account: await requireAccount(deps, request),
    organizationId: parseInput(uuidSchema, param(request, "organizationId")),
    meta: meta(request),
    api: asUser(app, request.cookies[SESSION_COOKIE] ?? "", request.ip),
  });
  const file = (
    reply: FastifyReply,
    { data, mime, name }: { data: Uint8Array; mime: string; name: string },
  ) =>
    reply
      .header("content-type", mime)
      .header("content-disposition", `attachment; filename="${name}"`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(Buffer.from(data));
  const paced = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const base = "/organizations/:organizationId/strategic";

  app.get(base, async (request) => central.desk(ctx, await who(request)));
  app.post(`${base}/runs`, paced(6), async (request, reply) =>
    reply
      .status(201)
      .send(
        await tools.startTool(ctx, await who(request), parseInput(runToolSchema, request.body)),
      ),
  );
  app.get(`${base}/runs/:id`, async (request) =>
    tools.getTool(ctx, await who(request), id(request), meta(request)),
  );
  app.post(`${base}/runs/:id/report`, paced(5), async (request) =>
    tools.runTool(ctx, await who(request), id(request)),
  );
  app.post(`${base}/runs/:id/turns`, paced(12), async (request) =>
    tools.playTurn(ctx, await who(request), id(request), parseInput(turnSchema, request.body)),
  );
  app.post(`${base}/runs/:id/refresh`, paced(3), async (request) =>
    tools.refreshTwin(ctx, await who(request), id(request), meta(request)),
  );
  app.get(`${base}/runs/:id/:format`, async (request, reply) =>
    file(
      reply,
      await tools.toolFile(
        ctx,
        await who(request),
        id(request),
        parseInput(z.enum(["pdf", "docx", "xlsx", "csv"]), param(request, "format")),
      ),
    ),
  );
  app.delete(`${base}/runs/:id`, async (request) => {
    const caller = await who(request);
    const { row } = await tools.loadTool(ctx, caller, id(request));
    return removeRecord(ctx, caller, row.kind as "tool" | "sim" | "twin", row.id, meta(request));
  });

  app.get("/organizations/:organizationId/tracking", async (request) =>
    trackingBoard(deps.db, await who(request)),
  );

  app.get(`${base}/opportunities`, async (request) =>
    central.listOpportunities(ctx, await who(request)),
  );
  app.post(`${base}/opportunities`, async (request) =>
    central.saveOpportunity(ctx, await who(request), parseInput(opportunitySchema, request.body)),
  );
  app.put(`${base}/opportunities/:id`, async (request) =>
    central.saveOpportunity(
      ctx,
      await who(request),
      parseInput(opportunitySchema, request.body),
      id(request),
    ),
  );
  app.delete(`${base}/opportunities/:id`, async (request) =>
    central.removeOpportunity(ctx, await who(request), id(request)),
  );

  app.get(`${base}/central`, paced(30), async (request) =>
    central.central(ctx, await who(request), parseInput(centralQuerySchema, request.query ?? {})),
  );
  app.get(`${base}/central/:format`, paced(6), async (request, reply) =>
    file(
      reply,
      await central.centralFile(
        ctx,
        await who(request),
        parseInput(centralQuerySchema, request.query ?? {}),
        parseInput(z.enum(["xlsx", "csv"]), param(request, "format")),
      ),
    ),
  );

  const admin = async (request: FastifyRequest) => {
    const account = await requireAccount(deps, request);
    requirePlatformPermission(account, "platform.ai.admin");
    return account;
  };
  app.get("/platform/strategic", async (request) => {
    await admin(request);
    return central.adminStrategic(ctx);
  });
  app.put("/platform/strategic", async (request) => {
    const account = await admin(request);
    const keys = z.array(z.string().max(30)).max(40);
    const input = parseInput(z.object({ off: keys, economy: keys }), request.body);
    const result = await central.saveAdminStrategic(ctx, account.user.id, input);
    const { requestId, ip } = meta(request);
    await recordAudit(deps.db, {
      actorUserId: account.user.id,
      organizationId: null,
      action: "platform.strategic_updated",
      resourceType: "platform_setting",
      resourceId: tools.STRATEGIC_KEY,
      source: "api",
      requestId,
      ip,
      after: input,
    });
    return result;
  });
}
