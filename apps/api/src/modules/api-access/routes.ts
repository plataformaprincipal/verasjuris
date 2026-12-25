import {
  createApiKeySchema,
  createApiWebhookSchema,
  parseInput,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import type { HubContext } from "../integration-hub/context.js";
import {
  apiOverview,
  changeWebhook,
  createApiKey,
  createWebhook,
  revokeApiKey,
  webhookLog,
} from "./service.js";

export async function registerApiAccessRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  hub: HubContext,
): Promise<void> {
  const { db } = deps;
  const base = "/organizations/:organizationId/api-access";
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const id = (request: FastifyRequest, key = "id") =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const org = (request: FastifyRequest) => id(request, "organizationId");

  app.get(base, async (request) => apiOverview(db, await who(request), org(request)));
  app.post(`${base}/keys`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await createApiKey(
          db,
          await who(request),
          org(request),
          parseInput(createApiKeySchema, request.body),
          meta(request),
        ),
      ),
  );
  app.delete(`${base}/keys/:id`, async (request) =>
    revokeApiKey(db, await who(request), org(request), id(request), meta(request)),
  );
  app.post(`${base}/webhooks`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await createWebhook(
          hub,
          await who(request),
          org(request),
          parseInput(createApiWebhookSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get(`${base}/webhooks/:id/deliveries`, async (request) =>
    webhookLog(db, await who(request), org(request), id(request)),
  );
  app.post(`${base}/webhooks/:id/:action`, async (request) =>
    changeWebhook(
      db,
      await who(request),
      org(request),
      id(request),
      parseInput(
        z.enum(["pause", "resume", "delete"]),
        (request.params as { action: string }).action,
      ),
    ),
  );
}
