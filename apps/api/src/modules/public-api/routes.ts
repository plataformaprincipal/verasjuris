import { AppError } from "@verasjuris/types";
import { parseInput, uuidSchema } from "@verasjuris/validation";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ApiDeps } from "../auth/routes.js";
import { apiPlan, authenticateApiCredential, chargeApiCall, requireApiScope } from "./auth.js";
import { getResource, listResource, openApi, RESOURCES } from "./resources.js";

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(300).optional(),
  updatedSince: z.iso.datetime({ offset: true }).optional(),
});

export async function registerPublicApiRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { db } = deps;
  app.get("/openapi.json", async () => openApi(deps.webOrigin));

  const enter = async (request: FastifyRequest) => {
    // Antes de conferir a chave: limita quem insiste com a mesma. O IP não serve, porque
    // as consultas chegam pelo servidor do site.
    const key = request.headers.authorization?.split(".")[0]?.slice(0, 80) ?? request.ip;
    if (!deps.rateLimiter.consume(`public-api:${key}`, 600, 60_000).allowed) {
      throw new AppError("RATE_LIMIT", "Muitas consultas com esta chave. Aguarde um minuto.");
    }
    return authenticateApiCredential(db, request);
  };
  const charged = async (request: FastifyRequest, reply: FastifyReply, name: string) => {
    const ctx = await enter(request);
    requireApiScope(ctx, RESOURCES[name]!.scope);
    const { limit, used } = await chargeApiCall(
      db,
      ctx,
      (perMinute) =>
        deps.rateLimiter.consume(`public-api-org:${ctx.organizationId}`, perMinute, 60_000).allowed,
    );
    reply.header("cache-control", "private, no-store").header("x-quota-used", used);
    if (limit !== null) reply.header("x-quota-limit", limit);
    return ctx;
  };

  for (const name of Object.keys(RESOURCES)) {
    app.get(`/${name}`, async (request, reply) => {
      const query = parseInput(listQuery, request.query);
      const ctx = await charged(request, reply, name);
      return listResource(db, ctx.organizationId, name, query);
    });
    app.get(`/${name}/:id`, async (request, reply) => {
      const id = parseInput(uuidSchema, (request.params as { id: string }).id);
      const ctx = await charged(request, reply, name);
      return getResource(db, ctx.organizationId, name, id);
    });
  }

  app.get("/usage", async (request) => {
    const { limit, used, perMinute } = await apiPlan(db, (await enter(request)).organizationId);
    return { limit, used, perMinute };
  });
}
