import { IMPORT_KINDS, parseInput, uuidSchema, type ImportKind } from "@verasjuris/validation";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { readMultipartFile } from "../documents/upload.js";
import {
  commitImport,
  discardImport,
  listImports,
  memberScope,
  previewImport,
  staffScope,
  undoImport,
} from "./service.js";

/** As mesmas telas para o cliente e para a equipe: muda só quem está autorizado. */
export async function registerImportRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { db } = deps;
  const id = (request: FastifyRequest, key: string) =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const kinds = Object.keys(IMPORT_KINDS) as [ImportKind, ...ImportKind[]];

  for (const [base, scopeOf] of [
    [
      "/organizations/:organizationId/services/:job/imports",
      async (request: FastifyRequest) =>
        memberScope(
          db,
          await requireAccount(deps, request),
          id(request, "organizationId"),
          id(request, "job"),
        ),
    ],
    [
      "/platform/services/:job/imports",
      async (request: FastifyRequest) =>
        staffScope(db, await requireAccount(deps, request), id(request, "job")),
    ],
  ] as const) {
    app.get(base, async (request) => listImports(db, await scopeOf(request)));
    app.post(
      base,
      { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
      async (request, reply) => {
        const scope = await scopeOf(request);
        const { kind } = parseInput(z.object({ kind: z.enum(kinds) }), request.query);
        const file = await readMultipartFile(request, 4 * 1024 * 1024);
        return reply.status(201).send(await previewImport(db, scope, kind, file));
      },
    );
    app.post(`${base}/:id/confirm`, async (request) =>
      commitImport(db, await scopeOf(request), id(request, "id"), meta(request)),
    );
    app.post(`${base}/:id/undo`, async (request) =>
      undoImport(db, await scopeOf(request), id(request, "id"), meta(request)),
    );
    app.delete(`${base}/:id`, async (request) =>
      discardImport(db, await scopeOf(request), id(request, "id")),
    );
  }
}
