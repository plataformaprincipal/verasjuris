import {
  brandSchema,
  emailDomainSchema,
  environmentSchema,
  parseInput,
  ssoConfigSchema,
  ssoFinishSchema,
  ssoStartSchema,
  uuidSchema,
} from "@verasjuris/validation";
import { whiteLabelConfigs } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  meta,
  requestOrigin,
  requireAccount,
  setSessionCookie,
  type ApiDeps,
} from "../auth/routes.js";
import type { HubContext } from "../integration-hub/context.js";
import {
  adminBrands,
  adminCheckBrand,
  BRAND_PROOF,
  brandSettings,
  checkBrandDomain,
  saveBrand,
} from "./brand.js";
import { brandAt, brandOf, type LiveBrand } from "./brand-lookup.js";
import {
  addEnvironment,
  adminEnvironments,
  changeEnvironment,
  organizationEnvironments,
} from "./environments.js";
import { registerScimRoutes } from "./scim.js";
import {
  addDomain,
  finishSso,
  removeDomain,
  rotateScimToken,
  saveSso,
  ssoSettings,
  startSso,
  verifyDomain,
} from "./sso.js";

const SSO_COOKIE = "vj_sso";

const publicBrand = (brand: LiveBrand | null) => ({
  brand: brand && {
    name: brand.name,
    color: brand.color,
    supportEmail: brand.supportEmail,
    logoUrl: brand.hasLogo
      ? `/api/v1/public/brand/${brand.organizationId}/logo?v=${brand.version}`
      : null,
  },
});

export async function registerCorporateRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  hub: HubContext,
): Promise<void> {
  const { db } = deps;
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const id = (request: FastifyRequest, key = "id") =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const org = (request: FastifyRequest) => id(request, "organizationId");
  const root = "/organizations/:organizationId";

  /* Marca própria */
  app.get("/public/brand", async (request, reply) => {
    const { host } = parseInput(z.object({ host: z.string().max(253) }), request.query);
    reply.header("cache-control", "public, max-age=60");
    return publicBrand(await brandAt(db, host.toLowerCase().replace(/:\d+$/, "")));
  });
  app.get("/public/brand/proof", async () => ({ proof: BRAND_PROOF }));
  app.get("/public/brand/:organizationId/logo", async (request, reply) => {
    const organizationId = org(request);
    const row = (await brandOf(db, organizationId))
      ? await db.query.whiteLabelConfigs.findFirst({
          where: eq(whiteLabelConfigs.organizationId, organizationId),
        })
      : undefined;
    const image = row?.logoData?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (!image) throw new AppError("NOT_FOUND", "Logo não encontrada.");
    return reply
      .type(image[1]!)
      .header("cache-control", "public, max-age=86400")
      .send(Buffer.from(image[2]!, "base64"));
  });
  app.get(`${root}/brand`, async (request) => {
    const account = await who(request);
    const organizationId = org(request);
    const member = account.memberships.some((item) => item.organizationId === organizationId);
    return publicBrand(member ? await brandOf(db, organizationId) : null);
  });
  app.get(`${root}/enterprise/branding`, async (request) =>
    brandSettings(hub, await who(request), org(request)),
  );
  app.put(`${root}/enterprise/branding`, async (request) =>
    saveBrand(
      hub,
      await who(request),
      org(request),
      parseInput(brandSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${root}/enterprise/branding/check`, async (request) =>
    checkBrandDomain(hub, await who(request), org(request)),
  );
  app.get("/platform/brands", async (request) => adminBrands(hub, await who(request)));
  app.post("/platform/brands/:organizationId/check", async (request) =>
    adminCheckBrand(hub, await who(request), org(request)),
  );

  /* Login corporativo */
  const sso = `${root}/enterprise/sso`;
  app.get(sso, async (request) => ssoSettings(hub, await who(request), org(request)));
  app.put(sso, async (request) =>
    saveSso(
      hub,
      await who(request),
      org(request),
      parseInput(ssoConfigSchema, request.body),
      meta(request),
    ),
  );
  app.post(`${sso}/domains`, async (request) =>
    addDomain(
      hub,
      await who(request),
      org(request),
      parseInput(emailDomainSchema, request.body).domain,
    ),
  );
  app.post(`${sso}/domains/:id/verify`, async (request) =>
    verifyDomain(hub, await who(request), org(request), id(request), meta(request)),
  );
  app.delete(`${sso}/domains/:id`, async (request) =>
    removeDomain(hub, await who(request), org(request), id(request), meta(request)),
  );
  app.post(`${root}/enterprise/scim/key`, async (request) =>
    rotateScimToken(hub, await who(request), org(request), true, meta(request)),
  );
  app.delete(`${root}/enterprise/scim/key`, async (request) =>
    rotateScimToken(hub, await who(request), org(request), false, meta(request)),
  );

  const cookie = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: deps.secureCookies,
    path: "/",
  };
  app.post(
    "/auth/sso/start",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { email } = parseInput(ssoStartSchema, request.body);
      if (!deps.rateLimiter.consume(`sso:${email}`, 20, 15 * 60_000).allowed) {
        throw new AppError("RATE_LIMIT", "Muitas tentativas. Aguarde alguns minutos.");
      }
      const { url, browser } = await startSso(hub, email, await requestOrigin(deps, request));
      if (browser) reply.setCookie(SSO_COOKIE, browser, { ...cookie, maxAge: 600 });
      return { url };
    },
  );
  app.post("/auth/sso/finish", async (request, reply) => {
    const result = await finishSso(
      hub,
      parseInput(ssoFinishSchema, request.body),
      request.cookies[SSO_COOKIE],
      meta(request),
    );
    reply.clearCookie(SSO_COOKIE, cookie);
    setSessionCookie(reply, result.token, deps.secureCookies);
    return { account: result.account };
  });
  await app.register(async (scim) => registerScimRoutes(scim, hub), { prefix: "/scim/v2" });

  /* Ambiente dedicado */
  app.get(`${root}/enterprise/environments`, async (request) =>
    organizationEnvironments(hub, await who(request), org(request)),
  );
  app.get("/platform/environments", async (request) => adminEnvironments(hub, await who(request)));
  app.post("/platform/environments", async (request) =>
    addEnvironment(
      hub,
      await who(request),
      parseInput(environmentSchema, request.body),
      meta(request),
    ),
  );
  app.post("/platform/environments/:id/:action", async (request) =>
    changeEnvironment(
      hub,
      await who(request),
      id(request),
      parseInput(z.enum(["check", "stop"]), (request.params as { action: string }).action),
    ),
  );
}
