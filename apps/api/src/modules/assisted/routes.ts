import {
  assistedRequirementSchema,
  callLawyerSchema,
  closeAssistedRequestSchema,
  closePartnerCaseSchema,
  createAssistedRequestSchema,
  fileAssistedRequestSchema,
  parseInput,
  partnerApplicationSchema,
  partnerProgramSchema,
  reviewPartnerSchema,
  saveLookupSchema,
  updateAssistedRequestSchema,
  uuidSchema,
} from "@verasjuris/validation";
import { AppError } from "@verasjuris/types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { readUploadForm } from "../documents/upload.js";
import type { HubContext } from "../integration-hub/context.js";
import * as partners from "./partner-service.js";
import * as assisted from "./service.js";

const keySchema = z.string().trim().min(2).max(80);
const guideBody = z.object({ active: z.boolean(), guide: z.unknown().optional() });
type Params = Record<"organizationId" | "id" | "deadlineId" | "documentId" | "key", string>;

const p = (request: { params: unknown }) => request.params as Params;
const orgId = (request: { params: unknown }) => parseInput(uuidSchema, p(request).organizationId);
const id = (request: { params: unknown }) => parseInput(uuidSchema, p(request).id);
const key = (request: { params: unknown }) => parseInput(keySchema, p(request).key);

export async function registerAssistedRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  ctx: HubContext,
): Promise<void> {
  const base = "/organizations/:organizationId/assisted";

  app.get(`${base}/guides`, async (request) =>
    assisted.listGuides(deps.db, await requireAccount(deps, request), orgId(request)),
  );
  app.get(`${base}/requests`, async (request) =>
    assisted.listRequests(ctx, await requireAccount(deps, request), orgId(request)),
  );
  app.post(`${base}/requests`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(createAssistedRequestSchema, request.body);
    return reply
      .status(201)
      .send(await assisted.createRequest(ctx, account, orgId(request), input, meta(request)));
  });
  app.get(`${base}/requests/:id`, async (request) =>
    assisted.getRequest(ctx, await requireAccount(deps, request), orgId(request), id(request)),
  );
  app.patch(`${base}/requests/:id`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(updateAssistedRequestSchema, request.body);
    return assisted.updateRequest(ctx, account, orgId(request), id(request), input);
  });
  app.delete(`${base}/requests/:id`, async (request) =>
    assisted.deleteRequest(
      ctx,
      await requireAccount(deps, request),
      orgId(request),
      id(request),
      meta(request),
    ),
  );
  app.post(`${base}/requests/:id/protocol`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(fileAssistedRequestSchema, request.body);
    return assisted.fileRequest(ctx, account, orgId(request), id(request), input, meta(request));
  });
  app.post(`${base}/requests/:id/requirements`, async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(assistedRequirementSchema, request.body);
    return assisted.addRequirement(ctx, account, orgId(request), id(request), input, meta(request));
  });
  app.post(`${base}/requests/:id/deadlines/:deadlineId/done`, async (request) => {
    const account = await requireAccount(deps, request);
    return assisted.completeDeadline(
      ctx,
      account,
      orgId(request),
      id(request),
      parseInput(uuidSchema, p(request).deadlineId),
      meta(request),
    );
  });
  app.post(`${base}/requests/:id/close`, async (request) => {
    const account = await requireAccount(deps, request);
    const { outcome } = parseInput(closeAssistedRequestSchema, request.body);
    return assisted.closeRequest(ctx, account, orgId(request), id(request), outcome, meta(request));
  });
  app.post(`${base}/requests/:id/lawyer`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(callLawyerSchema, request.body);
    return reply
      .status(201)
      .send(
        await partners.callLawyer(ctx, account, orgId(request), id(request), input, meta(request)),
      );
  });
  app.post(`${base}/lawyer-cases/:id/cancel`, async (request) =>
    partners.cancelCall(
      ctx,
      await requireAccount(deps, request),
      orgId(request),
      id(request),
      meta(request),
    ),
  );
  app.get(`${base}/lookups`, async (request) =>
    assisted.listLookups(deps.db, await requireAccount(deps, request), orgId(request)),
  );
  app.post(`${base}/lookups`, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(saveLookupSchema, request.body);
    return reply
      .status(201)
      .send(await assisted.saveLookup(deps.db, account, orgId(request), input, meta(request)));
  });
  app.delete(`${base}/lookups/:id`, async (request) =>
    assisted.deleteLookup(
      deps.db,
      await requireAccount(deps, request),
      orgId(request),
      id(request),
    ),
  );

  app.get("/partner", async (request) =>
    partners.getPartnerPanel(ctx, await requireAccount(deps, request)),
  );
  app.put("/partner", async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(partnerApplicationSchema, request.body);
    return partners.applyAsPartner(ctx, account, input, meta(request));
  });
  app.get("/partner/cases/:id", async (request) =>
    partners.getCase(ctx, await requireAccount(deps, request), id(request)),
  );
  app.post("/partner/cases/:id/accept", async (request) =>
    partners.acceptCase(ctx, await requireAccount(deps, request), id(request), meta(request)),
  );
  app.post("/partner/cases/:id/decline", async (request) =>
    partners.declineCase(ctx, await requireAccount(deps, request), id(request), meta(request)),
  );
  app.post("/partner/cases/:id/protocol", async (request) => {
    const account = await requireAccount(deps, request);
    if (!deps.storage || !deps.malwareScanner) {
      throw new AppError("NOT_CONFIGURED", "Armazenamento não configurado.");
    }
    const maxUploadBytes = deps.documentMaxUploadBytes ?? 10 * 1024 * 1024;
    const { file, fields } = await readUploadForm(request, maxUploadBytes);
    return partners.fileCase(
      ctx,
      account,
      id(request),
      parseInput(fileAssistedRequestSchema, {
        protocolNumber: fields.protocolNumber,
        protocolDate: fields.protocolDate,
      }),
      file,
      { storage: deps.storage, malwareScanner: deps.malwareScanner, maxUploadBytes },
      meta(request),
    );
  });
  app.post("/partner/cases/:id/close", async (request) => {
    const account = await requireAccount(deps, request);
    const { feeCents } = parseInput(closePartnerCaseSchema, request.body ?? {});
    return partners.closeCase(ctx, account, id(request), feeCents, meta(request));
  });
  app.get("/partner/cases/:id/documents/:documentId", async (request, reply) => {
    const account = await requireAccount(deps, request);
    if (!deps.storage) throw new AppError("NOT_CONFIGURED", "Armazenamento não configurado.");
    const file = await partners.openCaseDocument(
      ctx,
      account,
      id(request),
      parseInput(uuidSchema, p(request).documentId),
      deps.storage,
      meta(request),
    );
    return reply
      .header("content-type", file.contentType)
      .header("content-disposition", `attachment; filename="${encodeURIComponent(file.filename)}"`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(file.stream);
  });

  app.get("/platform/assisted/guides", async (request) =>
    assisted.listGuidesAdmin(deps.db, await requireAccount(deps, request)),
  );
  app.put("/platform/assisted/guides/:key", async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(guideBody, request.body);
    return assisted.saveGuide(deps.db, account, key(request), input, meta(request));
  });
  app.delete("/platform/assisted/guides/:key", async (request) =>
    assisted.restoreGuide(
      deps.db,
      await requireAccount(deps, request),
      key(request),
      meta(request),
    ),
  );
  app.get("/platform/partners", async (request) =>
    partners.getPartnersAdmin(ctx, await requireAccount(deps, request)),
  );
  app.post("/platform/partners/:id/review", async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(reviewPartnerSchema, request.body);
    return partners.reviewPartner(ctx, account, id(request), input, meta(request));
  });
  app.put("/platform/partners/program", async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(partnerProgramSchema, request.body);
    return partners.saveProgram(ctx, account, input, meta(request));
  });
}
