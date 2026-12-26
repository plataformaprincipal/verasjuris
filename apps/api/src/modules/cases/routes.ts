import {
  createCaseStorySchema,
  KIT_KEYS,
  parseInput,
  sendStorySchema,
  updateStorySchema,
  uuidSchema,
  type KitKey,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import type { HubContext } from "../integration-hub/context.js";
import * as cases from "./service.js";

export async function registerCaseRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  hub: HubContext,
): Promise<void> {
  const ctx: cases.CaseDeps = {
    hub,
    studio: deps.studio ?? null,
    team: { db: deps.db, email: deps.email, webOrigin: deps.webOrigin },
  };
  const base = "/organizations/:organizationId/case-stories";
  const id = (request: FastifyRequest, key = "id") =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const org = (request: FastifyRequest) => id(request, "organizationId");
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const paced = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.get(base, async (request) => cases.listStories(ctx, await who(request), org(request)));
  app.post(base, paced, async (request, reply) =>
    reply
      .status(201)
      .send(
        await cases.createStory(
          ctx,
          await who(request),
          org(request),
          parseInput(createCaseStorySchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get(`${base}/:id`, async (request) =>
    cases.getStory(ctx, await who(request), org(request), id(request)),
  );
  app.patch(`${base}/:id`, async (request) =>
    cases.updateStory(
      ctx,
      await who(request),
      org(request),
      id(request),
      parseInput(updateStorySchema, request.body),
      meta(request),
    ),
  );
  app.delete(`${base}/:id`, async (request) =>
    cases.deleteStory(ctx, await who(request), org(request), id(request), meta(request)),
  );
  app.post(`${base}/:id/organize`, paced, async (request) =>
    cases.organizeStory(ctx, await who(request), org(request), id(request), meta(request)),
  );
  app.post(`${base}/:id/kit`, paced, async (request) => {
    const { kitKey } = parseInput(
      z.object({ kitKey: z.enum(KIT_KEYS as [KitKey, ...KitKey[]]) }),
      request.body,
    );
    return cases.openKit(ctx, await who(request), org(request), id(request), kitKey, meta(request));
  });
  app.post(`${base}/:id/kit/rewrite`, paced, async (request) =>
    cases.writeKit(ctx, await who(request), org(request), id(request), meta(request)),
  );
  app.get(`${base}/:id/kit/:format`, async (request, reply) => {
    const { format } = parseInput(z.object({ format: z.enum(["docx", "pdf"]) }), {
      format: (request.params as Record<string, string>).format,
    });
    const file = await cases.kitFile(ctx, await who(request), org(request), id(request), format);
    return reply
      .header("content-type", file.mime)
      .header("content-disposition", `attachment; filename="${file.name}"`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(Buffer.from(file.data));
  });
  app.post(`${base}/:id/send`, paced, async (request) =>
    cases.sendStory(
      ctx,
      await who(request),
      org(request),
      id(request),
      parseInput(sendStorySchema, request.body),
      meta(request),
    ),
  );
}
