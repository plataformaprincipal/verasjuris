import {
  chooseAreasSchema,
  LEGAL_AREA_KEYS,
  parseInput,
  studySaleSchema,
  uuidSchema,
} from "@verasjuris/validation";
import type { SessionAccount } from "@verasjuris/auth";
import { AppError } from "@verasjuris/types";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { chooseInsightAreas, listInsights } from "./insights.js";
import { joinFromCampus, myStudy, saveStudySale, studyAdmin, studyShelf } from "./service.js";

const listQuery = z.object({
  area: z.enum(LEGAL_AREA_KEYS as [string, ...string[]]).optional(),
  q: z.string().trim().min(3).max(100).optional(),
  page: z.coerce.number().int().min(1).max(200).default(1),
});
/** Leitura dos produtos da conta: basta ser membro ativo. */
export function requireMember(account: SessionAccount, organizationId: string): void {
  if (!account.memberships.some((item) => item.organizationId === organizationId)) {
    throw new AppError("NOT_FOUND", "Organização não encontrada.");
  }
}

export async function registerStudyRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { db } = deps;
  const id = (request: FastifyRequest, key: string) =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const member = async (request: FastifyRequest) => {
    const account = await requireAccount(deps, request);
    const organizationId = id(request, "organizationId");
    requireMember(account, organizationId);
    return { account, organizationId };
  };

  app.get("/study/shelf", async (_request, reply) => {
    void reply.header("cache-control", "public, max-age=60");
    return studyShelf(db);
  });
  app.get("/organizations/:organizationId/study", async (request) => {
    const { account, organizationId } = await member(request);
    return myStudy(db, account, organizationId);
  });
  app.post("/organizations/:organizationId/study/courses/:courseId/join", async (request) => {
    const { account, organizationId } = await member(request);
    return joinFromCampus(db, account, organizationId, id(request, "courseId"));
  });
  app.get("/organizations/:organizationId/insights", async (request) => {
    const { organizationId } = await member(request);
    return listInsights(db, organizationId, parseInput(listQuery, request.query ?? {}));
  });
  app.put("/organizations/:organizationId/insights/areas", async (request) => {
    const { organizationId } = await member(request);
    const { areaKeys } = parseInput(chooseAreasSchema, request.body);
    return chooseInsightAreas(db, organizationId, areaKeys);
  });
  app.get("/platform/study", async (request) =>
    studyAdmin(db, await requireAccount(deps, request)),
  );
  app.put("/platform/study/courses/:courseId", async (request) => {
    const account = await requireAccount(deps, request);
    const input = parseInput(studySaleSchema, request.body);
    return saveStudySale(db, account, id(request, "courseId"), input, meta(request));
  });
}
