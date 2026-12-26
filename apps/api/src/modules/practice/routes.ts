import { AppError } from "@verasjuris/types";
import {
  customPieceSchema,
  listenNoteSchema,
  newFlowSchema,
  newListenSchema,
  parseInput,
  profileSearchSchema,
  radarSchema,
  saveFlowSchema,
  savePromptSchema,
  uuidSchema,
  writePieceSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import type { HubContext } from "../integration-hub/context.js";
import { readMultipartFile } from "../documents/upload.js";
import * as listen from "./listen.js";
import * as profile from "../strategic/profile.js";
import * as office from "./office.js";
import type { SourceDeps } from "../strategic/sources.js";
import { removeRecord, type RecordKind, type Who } from "./records.js";

const AUDIO = new Set(["audio/webm", "audio/mp4", "audio/mpeg", "audio/wav"]);

export async function registerPracticeRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  hub: HubContext,
  source: SourceDeps,
): Promise<void> {
  const ctx: profile.ProfileDeps = { hub, studio: deps.studio ?? null, source };
  const { db } = deps;
  const param = (request: FastifyRequest, key: string) =>
    (request.params as Record<string, string>)[key];
  const id = (request: FastifyRequest) => parseInput(uuidSchema, param(request, "id"));
  const who = async (request: FastifyRequest): Promise<Who> => ({
    account: await requireAccount(deps, request),
    organizationId: parseInput(uuidSchema, param(request, "organizationId")),
  });
  const format = (request: FastifyRequest) =>
    parseInput(z.enum(["pdf", "docx"]), param(request, "format"));
  const file = (
    reply: FastifyReply,
    { data, mime, name }: { data: Uint8Array; mime: string; name: string },
  ) =>
    reply
      .header("content-type", mime)
      .header("content-disposition", `attachment; filename="${name}"`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(Buffer.from(data));
  const paced = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const base = "/organizations/:organizationId/practice";
  const remove = (path: string, kind: RecordKind) =>
    app.delete(`${base}/${path}/:id`, async (request) =>
      removeRecord(ctx, await who(request), kind, id(request), meta(request)),
    );

  app.get(base, async (request) => office.practicePanel(ctx, await who(request)));

  /* ─── Jurimetria por pessoa ─── */
  app.get(`${base}/judges`, async (request) => profile.profileDesk(ctx, await who(request)));
  app.post(`${base}/judges`, paced(5), async (request, reply) =>
    reply
      .status(201)
      .send(
        await profile.searchProfile(
          ctx,
          await who(request),
          parseInput(profileSearchSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get(`${base}/judges/:id`, async (request) =>
    profile.getProfile(ctx, await who(request), id(request)),
  );
  app.post(`${base}/judges/:id/report`, paced(5), async (request) =>
    profile.writeProfile(ctx, await who(request), id(request), meta(request)),
  );
  app.post(`${base}/judges/:id/petition`, paced(5), async (request) =>
    profile.writePetition(
      ctx,
      await who(request),
      id(request),
      parseInput(
        z.object({ caseText: z.string().trim().max(12_000).optional() }),
        request.body ?? {},
      ),
      meta(request),
    ),
  );
  app.get(`${base}/judges/:id/:part/:format`, async (request, reply) =>
    file(
      reply,
      await profile.profileFile(
        ctx,
        await who(request),
        id(request),
        parseInput(z.enum(["report", "petition"]), param(request, "part")),
        format(request),
      ),
    ),
  );
  remove("judges", "judge");

  /* ─── Fixador de casos ─── */
  app.get(`${base}/listen`, async (request) => listen.listenPanel(ctx, await who(request)));
  app.post(`${base}/listen`, paced(10), async (request, reply) =>
    reply
      .status(201)
      .send(
        await listen.startListen(
          ctx,
          await who(request),
          parseInput(newListenSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get(`${base}/listen/:id`, async (request) =>
    listen.getListen(ctx, await who(request), id(request)),
  );
  app.post(`${base}/listen/:id/audio`, paced(12), async (request) => {
    const caller = await who(request);
    const { seconds } = parseInput(
      z.object({ seconds: z.coerce.number().min(0).max(180) }),
      request.query,
    );
    const audio = await readMultipartFile(request, 4 * 1024 * 1024);
    const mimeType = audio.mimetype.split(";")[0]!.trim();
    if (!AUDIO.has(mimeType)) {
      throw new AppError("VALIDATION_ERROR", "Formato de áudio não aceito.");
    }
    return listen.hear(ctx, caller, id(request), { data: audio.data, mimeType, seconds });
  });
  app.post(`${base}/listen/:id/notes`, async (request) =>
    listen.noteListen(
      ctx,
      await who(request),
      id(request),
      parseInput(listenNoteSchema, request.body).text,
    ),
  );
  app.post(`${base}/listen/:id/finish`, paced(5), async (request) =>
    listen.finishListen(ctx, await who(request), id(request), meta(request)),
  );
  app.get(`${base}/listen/:id/:format`, async (request, reply) =>
    file(reply, await listen.listenFile(ctx, await who(request), id(request), format(request))),
  );
  remove("listen", "listen");

  /* ─── Fluxogramas e radar ─── */
  app.post(`${base}/flows`, paced(10), async (request, reply) =>
    reply
      .status(201)
      .send(
        await office.createFlow(
          ctx,
          await who(request),
          parseInput(newFlowSchema, request.body),
          meta(request),
        ),
      ),
  );
  app.get(`${base}/flows/:id`, async (request) =>
    office.getFlow(ctx, await who(request), id(request)),
  );
  app.put(`${base}/flows/:id`, async (request) =>
    office.saveFlow(ctx, await who(request), id(request), parseInput(saveFlowSchema, request.body)),
  );
  remove("flows", "flow");
  app.post(`${base}/radar`, async (request) =>
    office.addRadar(ctx, await who(request), parseInput(radarSchema, request.body)),
  );
  app.delete(`${base}/radar/:id`, async (request) =>
    office.removeRadar(ctx, await who(request), id(request)),
  );

  /* ─── Criador de petições ─── */
  app.get(`${base}/prompts`, async (request) => office.myPrompts(db, await who(request)));
  app.put(`${base}/prompts/:key`, async (request) =>
    office.savePrompt(
      db,
      await who(request),
      parseInput(z.string().max(80), param(request, "key")),
      parseInput(savePromptSchema, request.body).prompt,
    ),
  );
  app.delete(`${base}/prompts/:key`, async (request) =>
    office.resetPrompt(
      db,
      await who(request),
      parseInput(z.string().max(80), param(request, "key")),
    ),
  );
  app.post(`${base}/my-pieces`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await office.saveCustomPiece(
          db,
          await who(request),
          null,
          parseInput(customPieceSchema, request.body),
        ),
      ),
  );
  app.put(`${base}/my-pieces/:id`, async (request) =>
    office.saveCustomPiece(
      db,
      await who(request),
      id(request),
      parseInput(customPieceSchema, request.body),
    ),
  );
  app.delete(`${base}/my-pieces/:id`, async (request) =>
    office.removeCustomPiece(db, await who(request), id(request)),
  );
  app.post(`${base}/pieces`, paced(6), async (request, reply) =>
    reply
      .status(201)
      .send(
        await office.writePiece(
          ctx,
          await who(request),
          parseInput(writePieceSchema, request.body),
          meta(request),
        ),
      ),
  );
}
