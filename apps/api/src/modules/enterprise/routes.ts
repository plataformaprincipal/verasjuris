import {
  createEnterpriseSlaSchema,
  parseInput,
  updateOrganizationSecurityPolicySchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance } from "fastify";
import { requireAccount, type ApiDeps } from "../auth/routes.js";
import { EnterpriseService } from "./service.js";

export async function registerEnterpriseRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const svc = () => new EnterpriseService(deps.db);

  app.get("/organizations/:organizationId/enterprise/security-policy", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const organizationId = parseInput(
      uuidSchema,
      (request.params as { organizationId?: string }).organizationId,
    );
    return reply.send(await svc().getSecurityPolicy(account, organizationId));
  });

  app.put("/organizations/:organizationId/enterprise/security-policy", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const organizationId = parseInput(
      uuidSchema,
      (request.params as { organizationId?: string }).organizationId,
    );
    const body = parseInput(updateOrganizationSecurityPolicySchema, request.body ?? {});
    return reply.send(await svc().upsertSecurityPolicy(account, organizationId, body));
  });

  app.get("/organizations/:organizationId/enterprise/slas", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const organizationId = parseInput(
      uuidSchema,
      (request.params as { organizationId?: string }).organizationId,
    );
    return reply.send(await svc().listSlas(account, organizationId));
  });

  app.post("/organizations/:organizationId/enterprise/slas", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const organizationId = parseInput(
      uuidSchema,
      (request.params as { organizationId?: string }).organizationId,
    );
    const body = parseInput(createEnterpriseSlaSchema, request.body ?? {});
    return reply.status(201).send(await svc().createSla(account, organizationId, body));
  });
}
