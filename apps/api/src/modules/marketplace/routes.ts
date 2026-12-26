import {
  acceptMarketplaceProposalSchema,
  cancelMarketplaceEngagementSchema,
  marketplaceCatalogSearchSchema,
  requestMarketplaceRefundSchema,
  createMarketplaceDeliverySchema,
  createMarketplaceRequestSchema,
  addMarketplaceCartItemSchema,
  checkoutMarketplaceCartSchema,
  createMarketplaceReviewSchema,
  createMarketplaceServiceSchema,
  manualMarketplacePaymentSchema,
  marketplaceListQuerySchema,
  marketplaceProfessionalSearchSchema,
  openMarketplaceDisputeSchema,
  parseInput,
  patchMarketplaceProfileSchema,
  providerMarketplacePaymentSchema,
  resolveMarketplaceDisputeSchema,
  reviewMarketplaceDeliverySchema,
  submitMarketplaceProposalSchema,
  updateMarketplaceCartItemSchema,
  updateMarketplaceServiceSchema,
  uuidSchema,
} from "@verasjuris/validation";
import { AppError } from "@verasjuris/types";
import { routingSettings } from "./routing.js";
import { salesStatus } from "../store/sales.js";
import type { FastifyInstance } from "fastify";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import {
  addMarketplaceCartItem,
  checkoutMarketplaceCart,
  getMarketplaceCart,
  getMarketplaceCheckoutAttempt,
  removeMarketplaceCartItem,
  updateMarketplaceCartItem,
} from "./cart.js";
import {
  acceptMarketplaceProposal,
  cancelMarketplaceEngagement,
  completeMarketplaceEngagement,
  createMarketplaceRequest,
  createMarketplaceReview,
  createProfessionalService,
  getMarketplaceDispute,
  getMarketplaceEngagement,
  getMarketplacePaymentStatus,
  getMarketplaceProfessional,
  getMarketplaceRequest,
  getMarketplaceRequestPreview,
  initiateMarketplaceProviderPayment,
  listMarketplaceCategories,
  listMarketplaceEngagements,
  listMarketplaceOpportunities,
  listMarketplaceProposalsForRequest,
  listMarketplaceRequests,
  listMyMarketplaceProposals,
  listMyProfessionalServices,
  openMarketplaceDispute,
  patchMarketplaceLawyerProfile,
  publishMarketplaceRequest,
  recordManualMarketplacePayment,
  resolveMarketplaceDispute,
  requestMarketplaceRefund,
  reviewMarketplaceDelivery,
  searchMarketplaceCatalog,
  searchPublicMarketplaceCatalog,
  searchMarketplaceProfessionals,
  searchMarketplaceProfessionalsForOrg,
  submitMarketplaceDelivery,
  submitMarketplaceProposal,
  updateProfessionalService,
  type MarketplaceModuleDeps,
} from "./service.js";

type Params = {
  organizationId?: string;
  requestId?: string;
  proposalId?: string;
  engagementId?: string;
  deliveryId?: string;
  disputeId?: string;
  serviceId?: string;
  professionalUserId?: string;
};

export function marketplaceDeps(deps: ApiDeps): MarketplaceModuleDeps {
  if (!deps.paymentProvider) {
    throw new Error("PaymentProvider não configurado em ApiDeps.");
  }
  return {
    paymentProvider: deps.paymentProvider,
    rateLimiter: deps.rateLimiter,
    assertSalesOpen: async () => {
      // Sem Asaas ligado (testes e desenvolvimento) vale a regra do próprio provedor.
      if (!deps.asaas) return;
      const sales = await salesStatus({ db: deps.db, asaas: deps.asaas });
      if (!sales.open) {
        throw new AppError("CONFLICT", "As vendas ainda não foram abertas. Nada foi cobrado.");
      }
    },
  };
}

const CATALOG_ONLY =
  /\/marketplace\/(public\/catalog|catalog|professionals|offers|favorites|seller|services|requests|cart|proposals\/mine|profile$)/;

export async function registerMarketplaceRoutes(app: FastifyInstance, deps: ApiDeps) {
  const root = "/organizations/:organizationId";
  const org = (params: Params) => parseInput(uuidSchema, params.organizationId);
  const moduleDeps = () => marketplaceDeps(deps);

  // Modelo centralizado: vitrine, perfil e proposta entre desconhecidos não existem.
  app.addHook("preHandler", async (request) => {
    const path = request.routeOptions.url ?? "";
    if (path.includes("/platform/") || !CATALOG_ONLY.test(path)) return;
    if ((await routingSettings(deps.db)).mode === "central") {
      throw new AppError(
        "NOT_FOUND",
        "O marketplace é centralizado: conte o que precisa e nós encaminhamos.",
      );
    }
  });

  app.get("/marketplace/categories", async (request) => {
    await requireAccount(deps, request);
    return listMarketplaceCategories(deps.db);
  });

  app.get("/marketplace/public/categories", async () => {
    return listMarketplaceCategories(deps.db);
  });

  app.get("/marketplace/public/catalog", async (request) => {
    const query = parseInput(marketplaceCatalogSearchSchema, request.query ?? {});
    return searchPublicMarketplaceCatalog(deps.db, query);
  });

  app.get("/marketplace/catalog", async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceCatalogSearchSchema, request.query ?? {});
    return searchMarketplaceCatalog(deps.db, account, query);
  });

  app.get(`${root}/marketplace/catalog`, async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceCatalogSearchSchema, request.query ?? {});
    return searchMarketplaceCatalog(deps.db, account, query);
  });

  app.get("/marketplace/professionals", async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceProfessionalSearchSchema, request.query ?? {});
    return searchMarketplaceProfessionals(deps.db, account, query);
  });

  app.get("/marketplace/professionals/:professionalUserId", async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return getMarketplaceProfessional(
      deps.db,
      account,
      parseInput(uuidSchema, params.professionalUserId),
    );
  });

  app.get(`${root}/marketplace/providers/status`, async (request) => {
    const account = await requireAccount(deps, request);
    return getMarketplacePaymentStatus(account, org(request.params as Params), moduleDeps());
  });

  app.get(`${root}/marketplace/categories`, async (request) => {
    await requireAccount(deps, request);
    return listMarketplaceCategories(deps.db);
  });

  app.patch(`${root}/marketplace/profile`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(patchMarketplaceProfileSchema, request.body ?? {});
    return patchMarketplaceLawyerProfile(
      deps.db,
      account,
      org(request.params as Params),
      input,
      meta(request),
    );
  });

  app.get(`${root}/marketplace/professionals`, async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceProfessionalSearchSchema, request.query ?? {});
    return searchMarketplaceProfessionalsForOrg(
      deps.db,
      account,
      org(request.params as Params),
      query,
    );
  });

  app.post(`${root}/marketplace/services`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(createMarketplaceServiceSchema, request.body);
    const result = await createProfessionalService(
      deps.db,
      account,
      org(request.params as Params),
      input,
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.get(`${root}/marketplace/services/mine`, async (request) => {
    const account = await requireAccount(deps, request);
    return listMyProfessionalServices(deps.db, account, org(request.params as Params));
  });

  app.patch(`${root}/marketplace/services/:serviceId`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(updateMarketplaceServiceSchema, request.body ?? {});
    return updateProfessionalService(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.serviceId),
      input,
      meta(request),
    );
  });

  app.post(`${root}/marketplace/requests`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(createMarketplaceRequestSchema, request.body);
    const result = await createMarketplaceRequest(
      deps.db,
      account,
      org(request.params as Params),
      input,
      moduleDeps(),
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.get(`${root}/marketplace/requests`, async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceListQuerySchema, request.query ?? {});
    return listMarketplaceRequests(deps.db, account, org(request.params as Params), {
      status: query.status,
      limit: query.limit,
      offset: query.offset,
    });
  });

  app.get(`${root}/marketplace/requests/opportunities`, async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceListQuerySchema, request.query ?? {});
    return listMarketplaceOpportunities(deps.db, account, org(request.params as Params), {
      limit: query.limit,
      offset: query.offset,
    });
  });

  app.get(`${root}/marketplace/requests/:requestId`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return getMarketplaceRequest(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.requestId),
    );
  });

  app.get(`${root}/marketplace/requests/:requestId/preview`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return getMarketplaceRequestPreview(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.requestId),
    );
  });

  app.post(`${root}/marketplace/requests/:requestId/publish`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return publishMarketplaceRequest(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.requestId),
      meta(request),
    );
  });

  app.get(`${root}/marketplace/requests/:requestId/proposals`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return listMarketplaceProposalsForRequest(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.requestId),
    );
  });

  app.post(`${root}/marketplace/requests/:requestId/proposals`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(submitMarketplaceProposalSchema, request.body);
    const result = await submitMarketplaceProposal(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.requestId),
      input,
      moduleDeps(),
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.get(`${root}/marketplace/proposals/mine`, async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceListQuerySchema, request.query ?? {});
    return listMyMarketplaceProposals(deps.db, account, org(request.params as Params), {
      limit: query.limit,
      offset: query.offset,
    });
  });

  app.post(`${root}/marketplace/proposals/:proposalId/accept`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(acceptMarketplaceProposalSchema, request.body ?? {});
    return acceptMarketplaceProposal(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.proposalId),
      input,
      meta(request),
    );
  });

  app.get(`${root}/marketplace/engagements`, async (request) => {
    const account = await requireAccount(deps, request);
    const query = parseInput(marketplaceListQuerySchema, request.query ?? {});
    return listMarketplaceEngagements(deps.db, account, org(request.params as Params), {
      limit: query.limit,
      offset: query.offset,
    });
  });

  app.get(`${root}/marketplace/engagements/:engagementId`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return getMarketplaceEngagement(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
    );
  });

  app.post(`${root}/marketplace/engagements/:engagementId/deliveries`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(createMarketplaceDeliverySchema, request.body);
    const result = await submitMarketplaceDelivery(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      input,
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.post(
    `${root}/marketplace/engagements/:engagementId/deliveries/:deliveryId/review`,
    async (request) => {
      const account = await requireAccount(deps, request);
      const params = request.params as Params;
      const input = parseInput(reviewMarketplaceDeliverySchema, request.body);
      return reviewMarketplaceDelivery(
        deps.db,
        account,
        org(params),
        parseInput(uuidSchema, params.engagementId),
        parseInput(uuidSchema, params.deliveryId),
        input,
        meta(request),
      );
    },
  );

  app.post(`${root}/marketplace/engagements/:engagementId/cancel`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(cancelMarketplaceEngagementSchema, request.body);
    return cancelMarketplaceEngagement(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      input,
      meta(request),
    );
  });

  app.post(`${root}/marketplace/engagements/:engagementId/refunds`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(requestMarketplaceRefundSchema, request.body);
    const result = await requestMarketplaceRefund(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      input,
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.post(`${root}/marketplace/engagements/:engagementId/complete`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return completeMarketplaceEngagement(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      meta(request),
    );
  });

  app.post(`${root}/marketplace/engagements/:engagementId/disputes`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(openMarketplaceDisputeSchema, request.body);
    const result = await openMarketplaceDispute(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      input,
      moduleDeps(),
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.get(`${root}/marketplace/disputes/:disputeId`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    return getMarketplaceDispute(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.disputeId),
    );
  });

  app.post(`${root}/marketplace/disputes/:disputeId/resolve`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(resolveMarketplaceDisputeSchema, request.body ?? {});
    return resolveMarketplaceDispute(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.disputeId),
      input,
      meta(request),
    );
  });

  app.post(`${root}/marketplace/engagements/:engagementId/reviews`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(createMarketplaceReviewSchema, request.body);
    const result = await createMarketplaceReview(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      input,
      moduleDeps(),
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.get(`${root}/marketplace/cart`, async (request) => {
    const account = await requireAccount(deps, request);
    return getMarketplaceCart(deps.db, account, org(request.params as Params));
  });

  app.post(`${root}/marketplace/cart/items`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(addMarketplaceCartItemSchema, request.body);
    const result = await addMarketplaceCartItem(
      deps.db,
      account,
      org(request.params as Params),
      input,
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.patch(`${root}/marketplace/cart/items/:itemId`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params & { itemId?: string };
    const input = parseInput(updateMarketplaceCartItemSchema, request.body);
    return updateMarketplaceCartItem(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.itemId),
      input,
      meta(request),
    );
  });

  app.delete(`${root}/marketplace/cart/items/:itemId`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params & { itemId?: string };
    return removeMarketplaceCartItem(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.itemId),
      meta(request),
    );
  });

  app.post(`${root}/marketplace/cart/checkout`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(checkoutMarketplaceCartSchema, request.body);
    return checkoutMarketplaceCart(
      deps.db,
      account,
      org(request.params as Params),
      input,
      moduleDeps(),
      meta(request),
    );
  });

  app.get(`${root}/marketplace/checkouts/:checkoutId`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params & { checkoutId?: string };
    return getMarketplaceCheckoutAttempt(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.checkoutId),
    );
  });

  app.post(`${root}/marketplace/engagements/:engagementId/payment/provider`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(providerMarketplacePaymentSchema, request.body ?? {});
    return initiateMarketplaceProviderPayment(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      { paymentMethod: input.paymentMethod },
      moduleDeps(),
      meta(request),
    );
  });

  app.post(`${root}/marketplace/engagements/:engagementId/payment/manual`, async (request) => {
    const account = await requireAccount(deps, request);
    const params = request.params as Params;
    const input = parseInput(manualMarketplacePaymentSchema, request.body);
    return recordManualMarketplacePayment(
      deps.db,
      account,
      org(params),
      parseInput(uuidSchema, params.engagementId),
      input,
      meta(request),
    );
  });
}
