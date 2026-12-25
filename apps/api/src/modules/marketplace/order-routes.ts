import {
  adminCategorySchema,
  assignRoutingSchema,
  declineRoutingSchema,
  marketplacePartnerReviewSchema,
  marketplacePartnerSchema,
  marketplaceRoutingSettingsSchema,
  adminRefundSchema,
  couponSchema,
  orderActionSchema,
  parseInput,
  partnerPayoutSchema,
  payOrderSchema,
  payoutAccountSchema,
  requestQuoteSchema,
  resolveDisputeSchema,
  sendQuoteSchema,
  uuidSchema,
} from "@verasjuris/validation";
import { AppError } from "@verasjuris/types";
import { createSecretReferenceCodec } from "@verasjuris/security";
import { NotConfiguredKeyManagementProvider } from "@verasjuris/ai";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import {
  adminPartnerMoney,
  createPayout,
  listCoupons,
  partnerSummary,
  refundEngagement,
  revealPayoutAccount,
  saveCoupon,
  savePayoutAccount,
  toggleCoupon,
} from "../partner-money/service.js";
import { storeDeps } from "../store/routes.js";
import { adminMarketplace, decideDispute, hideService, saveCategory } from "./admin.js";
import {
  publicOffer,
  saveSellerProfile,
  sellerPerformance,
  sellerProfile,
  setSponsored,
  toggleFavorite,
} from "./catalog.js";
import {
  acceptQuote,
  cancelQuote,
  getOrder,
  listOrders,
  myQuotes,
  opportunities,
  orderAction,
  payOrder,
  requestQuote,
  sendQuote,
} from "./orders.js";
import {
  acceptRouting,
  assignRequest,
  declineRouting,
  partnerDesk,
  reviewMarketplacePartner,
  routingDesk,
  savePartner,
  saveRoutingSettings,
} from "./routing.js";
import { marketplaceDeps } from "./routes.js";

export async function registerMarketplaceOrderRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
): Promise<void> {
  const { db } = deps;
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const id = (request: FastifyRequest) =>
    parseInput(uuidSchema, (request.params as { id: string }).id);
  const secrets = createSecretReferenceCodec({
    kms: deps.keyManagementProvider ?? new NotConfiguredKeyManagementProvider(),
    appEncryptionKey: deps.appEncryptionKey,
  });
  const team = { db, email: deps.email, webOrigin: deps.webOrigin };
  const paced = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  app.get("/marketplace/offers/:id", async (request) => {
    const account = await who(request).catch((error: unknown) => {
      if (error instanceof AppError && error.code === "AUTHENTICATION_ERROR") return null;
      throw error;
    });
    return publicOffer(db, account, id(request));
  });
  app.put("/marketplace/favorites/:id", async (request) =>
    toggleFavorite(db, await who(request), id(request), true),
  );
  app.delete("/marketplace/favorites/:id", async (request) =>
    toggleFavorite(db, await who(request), id(request), false),
  );

  app.get("/marketplace/seller", async (request) => sellerProfile(db, await who(request)));
  app.put("/marketplace/seller", async (request) =>
    saveSellerProfile(
      db,
      await who(request),
      parseInput(
        z.object({
          headline: z.string().trim().max(200).default(""),
          description: z.string().trim().max(6_000).default(""),
          selling: z.boolean(),
        }),
        request.body,
      ),
    ),
  );

  app.put("/marketplace/seller/sponsored/:id", async (request) => {
    const { on } = parseInput(z.object({ on: z.boolean() }), request.body);
    return setSponsored(db, await who(request), id(request), on);
  });
  app.get("/marketplace/seller/performance", async (request) =>
    sellerPerformance(db, await who(request)),
  );
  app.get("/marketplace/quotes", async (request) => myQuotes(db, await who(request)));
  app.post("/marketplace/quotes", paced, async (request, reply) => {
    const { organizationId } = parseInput(
      z.object({ organizationId: uuidSchema.optional() }),
      request.query,
    );
    const input = parseInput(requestQuoteSchema, request.body);
    return reply
      .status(201)
      .send(await requestQuote(team, await who(request), organizationId, input, meta(request)));
  });
  app.post("/marketplace/quotes/:id/cancel", async (request) =>
    cancelQuote(db, await who(request), id(request)),
  );
  app.get("/marketplace/opportunities", async (request) => opportunities(db, await who(request)));
  app.post("/marketplace/quotes/:id/proposals", paced, async (request, reply) =>
    reply
      .status(201)
      .send(
        await sendQuote(
          db,
          await who(request),
          id(request),
          parseInput(sendQuoteSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.post("/marketplace/proposals/:id/accept", async (request, reply) =>
    reply.status(201).send(await acceptQuote(db, await who(request), id(request), meta(request))),
  );

  app.get("/marketplace/orders", async (request) => listOrders(db, await who(request)));
  app.get("/marketplace/orders/:id", async (request) =>
    getOrder(db, await who(request), id(request)),
  );
  app.post("/marketplace/orders/:id/pay", paced, async (request) =>
    payOrder(
      db,
      await who(request),
      id(request),
      parseInput(payOrderSchema, request.body),
      marketplaceDeps(deps),
      meta(request),
    ),
  );
  app.post("/marketplace/orders/:id/actions", paced, async (request) =>
    orderAction(
      db,
      await who(request),
      id(request),
      parseInput(orderActionSchema, request.body),
      meta(request),
    ),
  );

  app.get("/marketplace/desk", async (request) => partnerDesk(db, await who(request)));
  app.put("/marketplace/desk", paced, async (request) =>
    savePartner(
      team,
      await who(request),
      parseInput(marketplacePartnerSchema, request.body),
      meta(request),
    ),
  );
  app.post("/marketplace/desk/offers/:id/accept", async (request) =>
    acceptRouting(db, await who(request), id(request), meta(request)),
  );
  app.post("/marketplace/desk/offers/:id/decline", async (request) =>
    declineRouting(
      team,
      await who(request),
      id(request),
      parseInput(declineRoutingSchema, request.body).reason,
      meta(request),
    ),
  );

  app.get("/partner/money", async (request) => partnerSummary(db, await who(request)));
  app.put("/partner/money/account", paced, async (request) =>
    savePayoutAccount(
      db,
      secrets,
      await who(request),
      parseInput(payoutAccountSchema, request.body),
      meta(request),
    ),
  );

  const root = "/platform/marketplace";
  app.get(`${root}/routing`, async (request) => routingDesk(db, await who(request)));
  app.put(`${root}/routing/settings`, async (request) =>
    saveRoutingSettings(
      db,
      await who(request),
      parseInput(marketplaceRoutingSettingsSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/routing/partners/:id/review`, async (request) =>
    reviewMarketplacePartner(
      team,
      await who(request),
      id(request),
      parseInput(marketplacePartnerReviewSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/routing/requests/:id/assign`, async (request) =>
    assignRequest(
      team,
      await who(request),
      id(request),
      parseInput(assignRoutingSchema, request.body).partnerUserId,
      meta(request),
    ),
  );
  app.get(root, async (request) => adminMarketplace(db, await who(request)));
  app.post(`${root}/services/:id/visibility`, async (request) => {
    const { reason } = parseInput(
      z.object({ reason: z.string().trim().min(10, "Explique o motivo.").max(500).nullable() }),
      request.body,
    );
    return hideService(db, await who(request), id(request), reason, meta(request));
  });
  app.post(`${root}/categories`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await saveCategory(
          db,
          await who(request),
          null,
          parseInput(adminCategorySchema, request.body),
          meta(request),
        ),
      ),
  );
  app.put(`${root}/categories/:id`, async (request) =>
    saveCategory(
      db,
      await who(request),
      id(request),
      parseInput(adminCategorySchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/disputes/:id/decide`, async (request) =>
    decideDispute(
      storeDeps(deps),
      await who(request),
      id(request),
      parseInput(resolveDisputeSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/orders/:id/refund`, async (request) => {
    const account = await who(request);
    const input = parseInput(adminRefundSchema, request.body);
    await refundEngagement(
      storeDeps(deps),
      account,
      id(request),
      { reason: input.reason, ...(input.amountCents ? { amountCents: input.amountCents } : {}) },
      meta(request),
    );
    return adminMarketplace(db, account);
  });
  app.get(`${root}/coupons`, async (request) => listCoupons(db, await who(request)));
  app.post(`${root}/coupons`, async (request, reply) =>
    reply
      .status(201)
      .send(await saveCoupon(db, await who(request), parseInput(couponSchema, request.body))),
  );
  app.patch(`${root}/coupons/:id`, async (request) => {
    const { active } = parseInput(z.object({ active: z.boolean() }), request.body);
    return toggleCoupon(db, await who(request), id(request), active);
  });
  app.get(`${root}/money`, async (request) => adminPartnerMoney(db, await who(request)));
  app.post(`${root}/money/accounts/:id/reveal`, async (request) =>
    revealPayoutAccount(db, secrets, await who(request), id(request), meta(request)),
  );
  app.post(`${root}/money/payouts`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await createPayout(
          db,
          await who(request),
          parseInput(partnerPayoutSchema, request.body),
          meta(request),
        ),
      ),
  );
}
