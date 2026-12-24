import {
  adminProductSchema,
  adminRefundSchema,
  commercialSettingsSchema,
  parseInput,
  sendProposalSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { financeDeps } from "../finance/routes.js";
import {
  adminRefund,
  checkAsaas,
  exportOrders,
  financeOverview,
  grantCourtesy,
  listOrders,
  listProducts,
  reconcileNow,
  saveCommercialSettings,
  saveProduct,
  setSales,
  type StoreAdminDeps,
} from "./admin.js";
import { adminProposals, answerProposal } from "./proposals.js";
import { storeDeps } from "./routes.js";

export const storeAdminDeps = (deps: ApiDeps): StoreAdminDeps => ({
  ...storeDeps(deps),
  payments: financeDeps(deps).payments,
});

const ordersQuery = z.object({
  status: z
    .enum(["pending_payment", "paid", "refunded", "disputed", "failed", "cancelled"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
const exportQuery = z.object({ since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const skuParam = z.string().regex(/^[A-Z0-9_]{2,80}$/);

export async function registerStoreAdminRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const root = "/platform/finance";
  const store = () => storeAdminDeps(deps);
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const param = (request: FastifyRequest, key: string) =>
    (request.params as Record<string, string>)[key];

  app.get(root, async (request) => financeOverview(store(), await who(request)));
  app.post(`${root}/check`, async (request) =>
    checkAsaas(
      store(),
      await who(request),
      parseInput(z.object({ connectWebhook: z.boolean().default(false) }), request.body ?? {}),
      meta(request),
    ),
  );
  app.post(`${root}/sales`, async (request) =>
    setSales(
      store(),
      await who(request),
      parseInput(z.object({ open: z.boolean(), confirm: z.literal(true) }), request.body),
      meta(request),
    ),
  );
  app.put(`${root}/settings`, async (request) =>
    saveCommercialSettings(
      store(),
      await who(request),
      parseInput(commercialSettingsSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/reconcile`, async (request) =>
    reconcileNow(store(), await who(request), meta(request)),
  );
  app.get(`${root}/products`, async (request) => listProducts(store(), await who(request)));
  app.put(`${root}/products/:sku`, async (request) =>
    saveProduct(
      store(),
      await who(request),
      parseInput(skuParam, param(request, "sku")),
      parseInput(adminProductSchema, request.body),
      meta(request),
    ),
  );
  app.get(`${root}/proposals`, async (request) => adminProposals(deps.db, await who(request)));
  app.post(`${root}/proposals/:id/send`, async (request) =>
    answerProposal(
      store(),
      await who(request),
      parseInput(uuidSchema, param(request, "id")),
      parseInput(sendProposalSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/proposals/:id/decline`, async (request) =>
    answerProposal(
      store(),
      await who(request),
      parseInput(uuidSchema, param(request, "id")),
      null,
      meta(request),
    ),
  );
  app.get(`${root}/orders`, async (request) =>
    listOrders(store(), await who(request), parseInput(ordersQuery, request.query)),
  );
  app.post(`${root}/orders/:id/refund`, async (request) => {
    const { amountCents, reason } = parseInput(adminRefundSchema, request.body);
    return adminRefund(
      store(),
      await who(request),
      parseInput(uuidSchema, param(request, "id")),
      { reason, ...(amountCents ? { amountCents } : {}) },
      meta(request),
    );
  });
  app.get(`${root}/export`, async (request, reply) => {
    const { since } = parseInput(exportQuery, request.query);
    const csv = await exportOrders(store(), await who(request), new Date(`${since}T03:00:00Z`));
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="verasjuris-pedidos-${since}.csv"`)
      .send(csv);
  });
  app.post(`${root}/courtesies`, async (request, reply) =>
    reply.status(201).send(
      await grantCourtesy(
        store(),
        await who(request),
        parseInput(
          z.object({
            organizationId: uuidSchema,
            sku: skuParam,
            days: z.number().int().min(1).max(366),
          }),
          request.body,
        ),
        meta(request),
      ),
    ),
  );
}
