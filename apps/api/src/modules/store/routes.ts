import {
  parseInput,
  requestProposalSchema,
  storeOrderSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import {
  cancelSubscription,
  createOrder,
  getOrder,
  myStore,
  publicStore,
  withdrawOrder,
  type StoreDeps,
} from "./service.js";
import { cancelProposal, requestProposal } from "./proposals.js";

export function storeDeps(deps: ApiDeps): StoreDeps {
  return {
    db: deps.db,
    asaas: deps.asaas ?? null,
    email: deps.email ?? null,
    webOrigin: deps.webOrigin,
  };
}

export async function registerStoreRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const store = storeDeps(deps);
  const base = "/organizations/:organizationId/store";
  const id = (request: FastifyRequest, key: string) =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const org = (request: FastifyRequest) => id(request, "organizationId");

  app.get("/store", async () => publicStore(store));
  app.get(base, async (request) =>
    myStore(store, await requireAccount(deps, request), org(request)),
  );
  app.post(
    `${base}/orders`,
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const account = await requireAccount(deps, request);
      const body = parseInput(storeOrderSchema, request.body);
      return reply
        .status(201)
        .send(await createOrder(store, account, org(request), body, meta(request)));
    },
  );
  app.post(
    `${base}/proposals`,
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const account = await requireAccount(deps, request);
      const body = parseInput(requestProposalSchema, request.body);
      return reply
        .status(201)
        .send(await requestProposal(store, account, org(request), body, meta(request)));
    },
  );
  app.post(`${base}/proposals/:id/cancel`, async (request) =>
    cancelProposal(deps.db, await requireAccount(deps, request), org(request), id(request, "id")),
  );
  app.get(`${base}/orders/:id`, async (request) =>
    getOrder(store, await requireAccount(deps, request), org(request), id(request, "id")),
  );
  app.post(`${base}/orders/:id/withdraw`, async (request) =>
    withdrawOrder(
      store,
      await requireAccount(deps, request),
      org(request),
      id(request, "id"),
      meta(request),
    ),
  );
  app.post(`${base}/subscriptions/:id/cancel`, async (request) =>
    cancelSubscription(
      store,
      await requireAccount(deps, request),
      org(request),
      id(request, "id"),
      meta(request),
    ),
  );
}
