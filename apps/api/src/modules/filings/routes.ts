import {
  acceptFilingSchema,
  answerShareSchema,
  auctioneerLotSchema,
  auctioneerSchema,
  filingDocumentSchema,
  filingNoteSchema,
  filingServiceSchema,
  filingShareSchema,
  filingStepSchema,
  newFilingSchema,
  noticeAlertSchema,
  noticeQuerySchema,
  parseInput,
  quoteFilingSchema,
  uuidSchema,
} from "@verasjuris/validation";
import { AppError } from "@verasjuris/types";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { storeReceipt } from "../assisted/partner-service.js";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { readUploadForm } from "../documents/upload.js";
import type { HubContext } from "../integration-hub/context.js";
import * as notices from "./notices.js";
import * as filings from "./service.js";

type File = { mime: string; name: string; data: Uint8Array };
const download = (reply: FastifyReply, file: File) =>
  reply
    .header("content-type", file.mime)
    .header("content-disposition", `attachment; filename="${file.name}"`)
    .header("x-content-type-options", "nosniff")
    .header("cache-control", "private, no-store")
    .send(Buffer.from(file.data));

export async function registerFilingRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  hub: HubContext,
): Promise<void> {
  const ctx: filings.FilingDeps = {
    hub,
    studio: deps.studio ?? null,
    team: { db: deps.db, email: deps.email, webOrigin: deps.webOrigin },
  };
  const { db } = deps;
  const id = (request: FastifyRequest, key = "id") =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const org = (request: FastifyRequest) => id(request, "organizationId");
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const paced = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
  const storage = () => {
    if (!deps.storage) throw new AppError("NOT_CONFIGURED", "Armazenamento não configurado.");
    return deps.storage;
  };
  const sendStream = (reply: FastifyReply, file: Awaited<ReturnType<typeof filings.filingFile>>) =>
    reply
      .header("content-type", file.contentType)
      .header("content-disposition", `attachment; filename="${encodeURIComponent(file.filename)}"`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(file.stream);

  /* ─── Público ─── */
  app.get("/filings/catalog", async (_request, reply) => {
    void reply.header("cache-control", "public, max-age=60");
    return filings.filingCatalog(db);
  });

  /* ─── Cliente ─── */
  const base = "/organizations/:organizationId/filings";
  app.get(base, async (request) => filings.listFilings(ctx, await who(request), org(request)));
  app.post(base, paced, async (request, reply) =>
    reply
      .status(201)
      .send(
        await filings.createFiling(
          ctx,
          await who(request),
          org(request),
          parseInput(newFilingSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get(`${base}/:id`, async (request) =>
    filings.getFiling(ctx, await who(request), org(request), id(request)),
  );
  app.post(`${base}/:id/accept`, paced, async (request) =>
    filings.acceptFiling(
      ctx,
      await who(request),
      org(request),
      id(request),
      parseInput(acceptFilingSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${base}/:id/cancel`, async (request) =>
    filings.cancelFiling(ctx, await who(request), org(request), id(request), meta(request)),
  );
  app.post(`${base}/:id/payment`, paced, async (request) =>
    filings.payFiling(ctx, await who(request), org(request), id(request)),
  );
  app.post(`${base}/:id/documents`, async (request) =>
    filings.attachFile(
      ctx,
      await who(request),
      org(request),
      id(request),
      parseInput(filingDocumentSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${base}/:id/documents/send`, async (request) =>
    filings.sendDocuments(ctx, await who(request), org(request), id(request)),
  );
  app.get(`${base}/:id/documents/:documentId`, async (request, reply) =>
    sendStream(
      reply,
      await filings.filingFile(
        ctx,
        await who(request),
        { organizationId: org(request) },
        id(request),
        id(request, "documentId"),
        storage(),
        meta(request),
      ),
    ),
  );
  app.post(`${base}/:id/notes`, paced, async (request) =>
    filings.clientNote(
      ctx,
      await who(request),
      org(request),
      id(request),
      parseInput(filingNoteSchema, request.body).text,
    ),
  );
  app.get(`${base}/:id/mandate`, async (request, reply) =>
    download(reply, await filings.mandateFile(ctx, await who(request), org(request), id(request))),
  );
  app.post(`${base}/:id/shares/:shareId/answer`, async (request) =>
    filings.answerShare(
      ctx,
      await who(request),
      org(request),
      id(request),
      id(request, "shareId"),
      parseInput(answerShareSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${base}/:id/shares/:shareId/payment`, paced, async (request) =>
    filings.payShare(ctx, await who(request), org(request), id(request), id(request, "shareId")),
  );

  /* ─── Equipe ─── */
  const desk = "/platform/filings";
  app.get(desk, async (request) => filings.desk(ctx, await who(request)));
  app.get(`${desk}/catalog`, async (request) => filings.adminCatalog(db, await who(request)));
  app.post(`${desk}/catalog`, async (request) =>
    filings.saveService(
      db,
      await who(request),
      null,
      parseInput(filingServiceSchema, request.body),
      meta(request),
    ),
  );
  app.put(`${desk}/catalog/:key`, async (request) =>
    filings.saveService(
      db,
      await who(request),
      parseInput(z.string().max(60), (request.params as Record<string, string>).key),
      parseInput(filingServiceSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${desk}/:id/assign`, async (request) =>
    filings.assign(
      ctx,
      await who(request),
      id(request),
      parseInput(z.object({ userId: uuidSchema }), request.body).userId,
      meta(request),
    ),
  );
  app.get(`${desk}/:id`, async (request) =>
    filings.openFiling(ctx, await who(request), id(request), meta(request)),
  );
  app.post(`${desk}/:id/quote`, async (request) =>
    filings.quoteFiling(
      ctx,
      await who(request),
      id(request),
      parseInput(quoteFilingSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${desk}/:id/notes`, async (request) =>
    filings.staffNote(
      ctx,
      await who(request),
      id(request),
      parseInput(filingNoteSchema, request.body).text,
    ),
  );
  app.post(`${desk}/:id/step`, async (request) =>
    filings.step(
      ctx,
      await who(request),
      id(request),
      parseInput(filingStepSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${desk}/:id/shares`, async (request) =>
    filings.proposeShare(
      ctx,
      await who(request),
      id(request),
      parseInput(filingShareSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${desk}/:id/shares/:shareId/waive`, async (request) =>
    filings.waiveShare(ctx, await who(request), id(request), id(request, "shareId"), meta(request)),
  );
  app.post(`${desk}/:id/draft`, paced, async (request) =>
    filings.writeDraft(ctx, await who(request), id(request)),
  );
  app.put(`${desk}/:id/draft`, async (request) =>
    filings.saveDraft(
      ctx,
      await who(request),
      id(request),
      parseInput(z.object({ text: z.string().trim().min(10).max(40_000) }), request.body).text,
    ),
  );
  app.get(`${desk}/:id/draft`, async (request, reply) =>
    download(reply, await filings.draftFile(ctx, await who(request), id(request))),
  );
  /** Comprovante ou resultado: entra nos documentos do cliente. */
  app.post(`${desk}/:id/files`, async (request) => {
    const account = await who(request);
    const { organizationId, title } = await filings.filingOrganization(ctx, account, id(request));
    if (!deps.malwareScanner) throw new AppError("NOT_CONFIGURED", "Antivírus não configurado.");
    const maxUploadBytes = deps.documentMaxUploadBytes ?? 10 * 1024 * 1024;
    const { file } = await readUploadForm(request, maxUploadBytes);
    if (!file) throw new AppError("VALIDATION_ERROR", "Escolha um arquivo.");
    return {
      documentId: await storeReceipt(db, organizationId, `${title}: arquivo da equipe`, file, {
        storage: storage(),
        malwareScanner: deps.malwareScanner,
        maxUploadBytes,
      }),
    };
  });
  app.get(`${desk}/:id/documents/:documentId`, async (request, reply) =>
    sendStream(
      reply,
      await filings.filingFile(
        ctx,
        await who(request),
        "desk",
        id(request),
        id(request, "documentId"),
        storage(),
        meta(request),
      ),
    ),
  );

  /* ─── Leilões e licitações ─── */
  const board = "/organizations/:organizationId/notices";
  app.get(board, paced, async (request) =>
    notices.searchNotices(
      db,
      await who(request),
      org(request),
      parseInput(noticeQuerySchema, request.query ?? {}),
    ),
  );
  app.post(`${board}/alerts`, async (request, reply) => {
    await notices.createNoticeAlert(
      db,
      await who(request),
      org(request),
      parseInput(noticeAlertSchema, request.body),
    );
    return reply.status(201).send({ created: true });
  });
  app.delete(`${board}/alerts/:id`, async (request) => {
    await notices.deleteNoticeAlert(db, await who(request), org(request), id(request));
    return { deleted: true };
  });
  const auctioneer = "/organizations/:organizationId/auctioneer";
  app.get(auctioneer, async (request) =>
    notices.auctioneerPanel(db, await who(request), org(request)),
  );
  app.put(auctioneer, async (request) =>
    notices.saveAuctioneer(
      db,
      await who(request),
      org(request),
      parseInput(auctioneerSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${auctioneer}/lots`, async (request) =>
    notices.publishLot(
      db,
      await who(request),
      org(request),
      parseInput(auctioneerLotSchema, request.body),
    ),
  );
  app.delete(`${auctioneer}/lots/:id`, async (request) =>
    notices.removeLot(db, await who(request), org(request), id(request)),
  );
  app.get("/platform/auctioneers", async (request) =>
    notices.listAuctioneers(db, await who(request)),
  );
  app.post("/platform/auctioneers/:id/decide", async (request) =>
    notices.decideAuctioneer(
      db,
      await who(request),
      id(request),
      parseInput(z.object({ approve: z.boolean() }), request.body).approve,
      meta(request),
    ),
  );
}
