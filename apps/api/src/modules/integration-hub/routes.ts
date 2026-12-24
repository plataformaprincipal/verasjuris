import { Readable } from "node:stream";
import {
  addCourtSchema,
  createFilingSchema,
  createIntegrationConnectorSchema,
  createIntegrationRequestSchema,
  createIntegrationWebhookSchema,
  duplicateIntegrationConnectorSchema,
  executeIntegrationSchema,
  importDocumentSchema,
  integrationRequestListQuerySchema,
  integrationTransitionSchema,
  parseInput,
  replyIntegrationRequestSchema,
  resolveFilingSchema,
  reviewIntegrationRequestSchema,
  saveIntegrationConnectionSchema,
  sendFilingSchema,
  testIntegrationSchema,
  trackFilingSchema,
  updateIntegrationConnectorSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import * as admin from "./admin-service.js";
import { createHubContext, type HubOptions } from "./context.js";
import { executeForOrganization, testOperation } from "./execution.js";
import * as filings from "./filing-service.js";
import * as imports from "./import-service.js";
import { homologateNativeConnectors } from "./native-homologation.js";
import * as org from "./org-service.js";
import { homologatePublicConnectors } from "./public-homologation.js";
import * as requests from "./requests-service.js";

const keySchema = z.string().trim().min(2).max(80);
type Params = { organizationId?: string; key?: string; operation?: string; id?: string };

const p = (request: { params: unknown }) => request.params as Params;
const orgId = (request: { params: unknown }) => parseInput(uuidSchema, p(request).organizationId);
const key = (request: { params: unknown }) => parseInput(keySchema, p(request).key);
const operation = (request: { params: unknown }) => parseInput(keySchema, p(request).operation);
const id = (request: { params: unknown }) => parseInput(uuidSchema, p(request).id);

export async function registerIntegrationHubRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  options: HubOptions = {},
): Promise<void> {
  const ctx = createHubContext(deps, options);
  const base = "/organizations/:organizationId/integration-hub";

  app.get(`${base}/connectors`, async (request) =>
    org.listConnectors(ctx, await requireAccount(deps, request), orgId(request)),
  );
  app.put(`${base}/connectors/:key/credentials`, async (request) => {
    const account = await requireAccount(deps, request);
    const { credentials } = parseInput(saveIntegrationConnectionSchema, request.body);
    return org.saveOrganizationCredentials(
      ctx,
      account,
      orgId(request),
      key(request),
      credentials,
      meta(request),
    );
  });
  app.delete(`${base}/connectors/:key/credentials`, async (request) =>
    org.removeOrganizationCredentials(
      ctx,
      await requireAccount(deps, request),
      orgId(request),
      key(request),
      meta(request),
    ),
  );
  app.post(`${base}/connectors/:key/operations/:operation/execute`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(executeIntegrationSchema, request.body ?? {});
    return executeForOrganization(
      ctx,
      account,
      orgId(request),
      key(request),
      operation(request),
      input,
      meta(request),
    );
  });
  app.get(`${base}/executions`, async (request) =>
    org.listExecutions(ctx, await requireAccount(deps, request), orgId(request)),
  );

  app.get(`${base}/connectors/:key/imports`, async (request) =>
    imports.listImports(ctx, await requireAccount(deps, request), orgId(request), key(request)),
  );
  app.post(`${base}/connectors/:key/imports`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const { documentId } = parseInput(importDocumentSchema, request.body);
    const result = await imports.importDocument(
      ctx,
      account,
      orgId(request),
      key(request),
      documentId,
      meta(request),
    );
    return reply.status(201).send(result);
  });

  app.get(`${base}/filings`, async (request) =>
    filings.listFilings(ctx, await requireAccount(deps, request), orgId(request)),
  );
  app.post(`${base}/filings`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(createFilingSchema, request.body);
    const result = await filings.createFiling(ctx, account, orgId(request), input, meta(request));
    return reply.status(201).send(result);
  });
  app.delete(`${base}/filings/:id`, async (request) =>
    filings.deleteDraft(
      ctx,
      await requireAccount(deps, request),
      orgId(request),
      id(request),
      meta(request),
    ),
  );
  app.post(`${base}/filings/:id/send`, { bodyLimit: 128 * 1024 }, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(sendFilingSchema, request.body);
    return filings.sendFiling(ctx, account, orgId(request), id(request), input, meta(request));
  });
  app.post(`${base}/filings/:id/resolve`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(resolveFilingSchema, request.body);
    return filings.resolveFiling(ctx, account, orgId(request), id(request), input, meta(request));
  });
  app.get(`${base}/filings/:id/history`, async (request) =>
    filings.getFilingHistory(ctx, await requireAccount(deps, request), orgId(request), id(request)),
  );
  app.post(`${base}/filings/:id/track`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(trackFilingSchema, request.body ?? {});
    return filings.trackFiling(ctx, account, orgId(request), id(request), input, meta(request));
  });
  app.get(`${base}/filings/:id/receipt`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const pdf = await filings.getReceipt(ctx, account, orgId(request), id(request));
    return reply
      .header("content-type", "application/pdf")
      .header("cache-control", "no-store")
      .send(pdf);
  });

  app.get(`${base}/requests`, async (request) =>
    requests.listRequests(ctx, await requireAccount(deps, request), orgId(request)),
  );
  app.post(`${base}/requests`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(createIntegrationRequestSchema, request.body);
    const result = await requests.createRequest(ctx, account, orgId(request), input, meta(request));
    return reply.status(201).send(result);
  });
  app.post(`${base}/requests/:id/reply`, async (request) => {
    const account = await requireAccount(deps, request);
    const { message } = parseInput(replyIntegrationRequestSchema, request.body);
    return requests.replyRequest(ctx, account, orgId(request), id(request), message);
  });
  app.post(`${base}/requests/:id/cancel`, async (request) =>
    requests.cancelRequest(ctx, await requireAccount(deps, request), orgId(request), id(request)),
  );

  app.get(`${base}/webhooks`, async (request) =>
    org.listWebhooks(ctx, await requireAccount(deps, request), orgId(request)),
  );
  app.post(`${base}/connectors/:key/webhooks`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(createIntegrationWebhookSchema, request.body ?? {});
    const result = await org.createWebhook(
      ctx,
      account,
      orgId(request),
      key(request),
      input,
      meta(request),
    );
    return reply.status(201).send(result);
  });
  app.post(`${base}/webhooks/:id/deactivate`, async (request) =>
    org.deactivateWebhook(ctx, await requireAccount(deps, request), orgId(request), id(request)),
  );
  app.get(`${base}/webhooks/:id/events`, async (request) =>
    org.listWebhookEvents(ctx, await requireAccount(deps, request), orgId(request), id(request)),
  );

  // Recebimento externo: o corpo bruto é preservado para conferir a assinatura.
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) =>
      done(null, body),
    );
    scope.post("/webhooks/integrations/:token", async (request) => {
      const { token } = request.params as { token: string };
      const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      return org.receiveWebhook(ctx, token, body, request.headers);
    });
  });

  const root = "/platform/integration-hub";
  app.get(`${root}/connectors`, async (request) =>
    admin.listConnectorsAdmin(ctx, await requireAccount(deps, request)),
  );
  app.post(`${root}/connectors`, { bodyLimit: 512 * 1024 }, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(createIntegrationConnectorSchema, request.body);
    return reply.status(201).send(await admin.createConnector(ctx, account, input, meta(request)));
  });
  app.patch(`${root}/connectors/:key`, { bodyLimit: 512 * 1024 }, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(updateIntegrationConnectorSchema, request.body);
    return admin.updateConnector(ctx, account, key(request), input, meta(request));
  });
  app.post(`${root}/connectors/:key/duplicate`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(duplicateIntegrationConnectorSchema, request.body);
    const result = await admin.duplicateConnector(ctx, account, key(request), input, meta(request));
    return reply.status(201).send(result);
  });
  app.post(`${root}/connectors/:key/restore-definition`, async (request) =>
    admin.restoreCatalogDefinition(
      ctx,
      await requireAccount(deps, request),
      key(request),
      meta(request),
    ),
  );
  app.post(`${root}/connectors/:key/transition`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(integrationTransitionSchema, request.body);
    return admin.transitionConnector(ctx, account, key(request), input, meta(request));
  });
  app.put(`${root}/connectors/:key/credentials`, async (request) => {
    const account = await requireAccount(deps, request);
    const { credentials } = parseInput(saveIntegrationConnectionSchema, request.body);
    return admin.savePlatformCredentials(ctx, account, key(request), credentials, meta(request));
  });
  app.delete(`${root}/connectors/:key/credentials`, async (request) =>
    admin.removePlatformCredentials(
      ctx,
      await requireAccount(deps, request),
      key(request),
      meta(request),
    ),
  );
  app.post(
    `${root}/connectors/:key/operations/:operation/test`,
    { bodyLimit: 12 * 1024 * 1024 },
    async (request) => {
      const account = await requireAccount(deps, request);
      const input = parseInput(testIntegrationSchema, request.body ?? {});
      return testOperation(ctx, account, key(request), operation(request), input, meta(request));
    },
  );
  app.get(`${root}/courts`, async (request) =>
    admin.listCourts(ctx, await requireAccount(deps, request)),
  );
  app.post(`${root}/courts`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const { court } = parseInput(addCourtSchema, request.body);
    return reply.status(201).send(await admin.addCourt(ctx, account, court, meta(request)));
  });
  app.post(`${root}/homologate-public`, async (request) =>
    homologatePublicConnectors(ctx, await requireAccount(deps, request), meta(request)),
  );
  app.post(`${root}/homologate-native`, async (request) =>
    homologateNativeConnectors(ctx, await requireAccount(deps, request), meta(request)),
  );
  app.get(`${root}/usage`, async (request) =>
    admin.getHubUsage(ctx, await requireAccount(deps, request)),
  );
  app.get(`${root}/requests`, async (request) => {
    const account = await requireAccount(deps, request);
    const { status } = parseInput(integrationRequestListQuerySchema, request.query ?? {});
    return admin.listRequestsAdmin(ctx, account, status);
  });
  app.post(`${root}/requests/:id/review`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(reviewIntegrationRequestSchema, request.body);
    return admin.reviewRequest(ctx, account, id(request), input, meta(request));
  });
}
