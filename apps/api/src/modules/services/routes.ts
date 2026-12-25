import {
  confirmSessionSchema,
  decideJobSchema,
  deliverJobSchema,
  parseInput,
  requestSessionSchema,
  updateJobSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import {
  adminJobs,
  adminReport,
  cancelSession,
  closeSession,
  confirmSession,
  decideJob,
  deliverJob,
  jobReport,
  listJobs,
  requestSession,
  updateJob,
  type ServiceDeps,
} from "./service.js";

export async function registerServiceRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { db } = deps;
  const service: ServiceDeps = { db, email: deps.email, webOrigin: deps.webOrigin };
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const id = (request: FastifyRequest, key: string) =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const org = (request: FastifyRequest) => id(request, "organizationId");
  const base = "/organizations/:organizationId/services";

  app.get(base, async (request) => listJobs(db, await who(request), org(request)));
  app.get(`${base}/:id/report`, async (request) =>
    jobReport(db, await who(request), org(request), id(request, "id")),
  );
  app.post(`${base}/:id/sessions`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await requestSession(
          service,
          await who(request),
          org(request),
          id(request, "id"),
          parseInput(requestSessionSchema, request.body),
        ),
      ),
  );
  app.post(`${base}/:id/sessions/:session/cancel`, async (request) =>
    cancelSession(
      service,
      await who(request),
      org(request),
      id(request, "id"),
      id(request, "session"),
    ),
  );
  app.post(`${base}/:id/decision`, async (request) =>
    decideJob(
      service,
      await who(request),
      org(request),
      id(request, "id"),
      parseInput(decideJobSchema, request.body),
      meta(request),
    ),
  );

  const root = "/platform/services";
  app.get(root, async (request) => adminJobs(db, await who(request)));
  app.get(`${root}/:id/report`, async (request) =>
    adminReport(db, await who(request), id(request, "id")),
  );
  app.patch(`${root}/:id`, async (request) =>
    updateJob(db, await who(request), id(request, "id"), parseInput(updateJobSchema, request.body)),
  );
  app.post(`${root}/:id/sessions/:session/confirm`, async (request) =>
    confirmSession(
      service,
      await who(request),
      id(request, "id"),
      id(request, "session"),
      parseInput(confirmSessionSchema, request.body),
    ),
  );
  app.post(`${root}/:id/sessions/:session/close`, async (request) => {
    const { done } = parseInput(z.object({ done: z.boolean() }), request.body);
    return closeSession(db, await who(request), id(request, "id"), id(request, "session"), done);
  });
  app.post(`${root}/:id/deliver`, async (request) =>
    deliverJob(
      service,
      await who(request),
      id(request, "id"),
      parseInput(deliverJobSchema, request.body).note,
      meta(request),
    ),
  );
}
