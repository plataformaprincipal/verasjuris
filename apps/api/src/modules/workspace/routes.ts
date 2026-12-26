import { organizations } from "@verasjuris/database";
import {
  areaInputSchema,
  dashboardLayoutSchema,
  HIDDEN_BY_PERSONA,
  parseInput,
  personaModulesSchema,
  studyCardSchema,
  studyReviewSchema,
  uuidSchema,
  workspaceEnvironmentSchema,
  type PersonaModules,
} from "@verasjuris/validation";
import { AppError } from "@verasjuris/types";
import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { addSpace, seedSpaces, spaceMenu } from "../backoffice/spaces.js";
import { createOrganization } from "../organizations/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";
import { addCards, deleteCard, readCards, reviewCard } from "./cards.js";
import { readHome, saveHome } from "./home.js";
import { searchAll } from "./search.js";

const MODULES = "persona_modules";
/** Uma pessoa pode ter vários ambientes, mas não centenas. */
const MAX_ENVIRONMENTS = 10;

export async function registerWorkspaceRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { db } = deps;
  const root = "/organizations/:organizationId";
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const param = (request: FastifyRequest, key = "organizationId") =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const paced = { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } };

  app.get(`${root}/home`, async (request) => readHome(db, await who(request), param(request)));
  app.put(`${root}/home`, async (request) =>
    saveHome(
      db,
      await who(request),
      param(request),
      parseInput(dashboardLayoutSchema, request.body).widgets,
    ),
  );
  app.delete(`${root}/home`, async (request) =>
    saveHome(db, await who(request), param(request), null),
  );
  app.get(`${root}/search`, paced, async (request) => {
    const { q } = parseInput(z.object({ q: z.string().trim().min(2).max(120) }), request.query);
    return searchAll(db, await who(request), param(request), q);
  });

  app.get(`${root}/spaces`, async (request) => spaceMenu(db, await who(request), param(request)));
  app.post(`${root}/spaces`, async (request, reply) => {
    const input = parseInput(
      z.union([
        z.object({ template: z.string().max(60) }).strict(),
        areaInputSchema.pick({ name: true, description: true, icon: true }),
      ]),
      request.body,
    );
    return reply
      .status(201)
      .send(await addSpace(db, await who(request), param(request), input, meta(request)));
  });

  app.get("/study/cards", async (request) => readCards(db, await who(request)));
  app.post(`${root}/study/cards`, async (request, reply) => {
    const { cards } = parseInput(
      z.object({ cards: z.array(studyCardSchema).min(1).max(100) }),
      request.body,
    );
    return reply.status(201).send(await addCards(db, await who(request), param(request), cards));
  });
  app.post("/study/cards/:id/review", async (request) =>
    reviewCard(
      db,
      await who(request),
      param(request, "id"),
      parseInput(studyReviewSchema, request.body).grade,
    ),
  );
  app.delete("/study/cards/:id", async (request) =>
    deleteCard(db, await who(request), param(request, "id")),
  );

  /** Mesma conta, outro ambiente: nada de cadastro repetido. */
  app.post("/me/environments", async (request, reply) => {
    const account = await who(request);
    const input = parseInput(workspaceEnvironmentSchema, request.body);
    if (account.memberships.length >= MAX_ENVIRONMENTS) {
      throw new AppError("VALIDATION_ERROR", `Cada conta tem até ${MAX_ENVIRONMENTS} ambientes.`);
    }
    const organization = await createOrganization(
      db,
      account,
      input.name,
      meta(request),
      deps.events,
    );
    await db
      .update(organizations)
      .set({ persona: input.persona })
      .where(eq(organizations.id, organization.id));
    await seedSpaces(db, organization.id, input.persona);
    return reply.status(201).send({ organization });
  });

  const modules = async (): Promise<PersonaModules> => {
    const saved = personaModulesSchema.safeParse((await readSetting(db, MODULES))?.value);
    return saved.success ? saved.data : { hidden: HIDDEN_BY_PERSONA };
  };
  app.get("/me/modules", async (request) => {
    await who(request);
    return modules();
  });
  app.put("/platform/persona-modules", async (request) => {
    const account = await who(request);
    requirePlatformPermission(account, "platform.backoffice.manage");
    await writeSetting(
      db,
      MODULES,
      parseInput(personaModulesSchema, request.body),
      account.user.id,
    );
    return modules();
  });
}
