import { AppError } from "@verasjuris/types";
import { parseInput, uuidSchema } from "@verasjuris/validation";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAccount, type ApiDeps } from "../auth/routes.js";
import {
  joinUploadParts,
  readMultipartFile,
  saveUploadPart,
  UPLOAD_PART_BYTES,
} from "../documents/upload.js";
import { MAX_MEDIA_BYTES, readMedia, saveMedia, type MediaDeps } from "./service.js";

const MAX_PARTS = 7;
const joinSchema = z.object({
  uploadId: uuidSchema,
  parts: z.number().int().min(1).max(MAX_PARTS),
  filename: z.string().trim().min(1).max(255),
});

export const mediaDeps = (deps: ApiDeps): MediaDeps => ({
  db: deps.db,
  storage: deps.storage!,
  scanner: deps.malwareScanner!,
});

export async function registerMediaRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const limited = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };
  // As partes ficam separadas por pessoa; o primeiro segmento só completa o caminho.
  const who = (userId: string) => ({ organizationId: userId, userId });

  app.post(
    "/media/parts/:uploadId/:index",
    { ...limited, bodyLimit: UPLOAD_PART_BYTES + 64 * 1024 },
    async (request, reply) => {
      const account = await requireAccount(deps, request);
      const params = request.params as { uploadId: string; index: string };
      const index = parseInput(
        z.coerce
          .number()
          .int()
          .min(0)
          .max(MAX_PARTS - 1),
        params.index,
      );
      const { data } = await readMultipartFile(request, UPLOAD_PART_BYTES);
      await saveUploadPart(
        deps.storage!,
        who(account.user.id),
        parseInput(uuidSchema, params.uploadId),
        index,
        data,
      );
      return reply.status(201).send({ received: index });
    },
  );

  app.post("/media", { ...limited, bodyLimit: MAX_MEDIA_BYTES }, async (request, reply) => {
    const account = await requireAccount(deps, request);
    const file = String(request.headers["content-type"]).startsWith("application/json")
      ? await joinUploadParts(
          deps.storage!,
          who(account.user.id),
          { ...parseInput(joinSchema, request.body), mimetype: "" },
          MAX_MEDIA_BYTES,
        )
      : await readMultipartFile(request, MAX_MEDIA_BYTES);
    return reply
      .status(201)
      .send({ media: await saveMedia(mediaDeps(deps), account.user.id, file) });
  });

  app.get("/media/:id", async (request, reply) => {
    const account = await requireAccount(deps, request).catch((error: unknown) => {
      if (error instanceof AppError && error.code === "AUTHENTICATION_ERROR") return null;
      throw error;
    });
    const { file, stream } = await readMedia(
      mediaDeps(deps),
      account,
      parseInput(uuidSchema, (request.params as { id: string }).id),
    );
    const inline = /^(image|video)\//.test(file.mimeType);
    reply
      .header("content-type", file.mimeType)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=3600")
      .header("accept-ranges", "bytes")
      .header(
        "content-disposition",
        `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      );
    // O Safari só toca vídeo quando o servidor responde por pedaços.
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
    if (!range || (!range[1] && !range[2])) return reply.send(stream);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    const data = Buffer.concat(chunks);
    const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    const end = Math.min(
      data.length - 1,
      range[1] && range[2] ? Number(range[2]) : data.length - 1,
    );
    if (start > end) {
      return reply.status(416).header("content-range", `bytes */${data.length}`).send();
    }
    return reply
      .status(206)
      .header("content-range", `bytes ${start}-${end}/${data.length}`)
      .send(data.subarray(start, end + 1));
  });
}
