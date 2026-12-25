/** Marca própria: nome, cor, logo e endereço do cliente. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import { isUniqueViolation, organizations, whiteLabelConfigs } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { readableOnWhite, type BrandInput } from "@verasjuris/validation";
import { and, asc, eq, isNotNull, ne } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import type { HubContext } from "../integration-hub/context.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { forgetBrands } from "./brand-lookup.js";
import { domainToken, hasFeature, txtMatches, txtName } from "./shared.js";
import { alertTeam } from "./team.js";

type Row = typeof whiteLabelConfigs.$inferSelect;
export const CNAME_TARGET = "cname.vercel-dns.com";
export const BRAND_PROOF = "verasjuris-marca-propria";

const settingsView = (row: Row | undefined, setup: boolean, monthly: boolean) => ({
  /** Pode configurar com a implantação ou a mensalidade; só vai ao ar com a mensalidade. */
  allowed: setup || monthly,
  monthly,
  live: Boolean(row?.enabled) && monthly,
  name: row?.brandName ?? "",
  color: row?.primaryColor ?? "#06295B",
  logo: row?.logoData ?? null,
  supportEmail: row?.supportEmail ?? "",
  domain: row?.customDomain
    ? {
        name: row.customDomain,
        /** verification_pending (falta o DNS) | verified (falta ligar) | active */
        status: row.domainVerificationStatus ?? "verification_pending",
        records: [
          {
            type: "TXT",
            name: txtName(row.customDomain),
            value: row.domainVerificationTokenRef ?? "",
          },
          { type: "CNAME", name: row.customDomain, value: CNAME_TARGET },
        ],
      }
    : null,
});

const rowOf = (ctx: HubContext, organizationId: string) =>
  ctx.db.query.whiteLabelConfigs.findFirst({
    where: eq(whiteLabelConfigs.organizationId, organizationId),
  });

export async function brandSettings(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "enterprise.read");
  const [row, setup, monthly] = await Promise.all([
    rowOf(ctx, organizationId),
    hasFeature(ctx.db, organizationId, "white_label.setup"),
    hasFeature(ctx.db, organizationId, "white_label"),
  ]);
  return settingsView(row, setup, monthly);
}

export async function saveBrand(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  input: BrandInput,
  meta: RequestMeta,
) {
  const { db } = ctx;
  requireOrganizationPermission(account, organizationId, "enterprise.branding.manage");
  if (!(await brandSettings(ctx, account, organizationId)).allowed) {
    throw new AppError(
      "PLAN_LIMIT_REACHED",
      "A marca própria ainda não está contratada. Peça uma proposta em Assinatura.",
    );
  }
  if (!readableOnWhite(input.color)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Escolha uma cor mais escura: o texto branco dos botões precisa ficar legível.",
    );
  }
  if (/(^|\.)verasjuris\.com$|\.vercel\.app$/.test(input.domain)) {
    throw new AppError("VALIDATION_ERROR", "Use um domínio da sua empresa.");
  }
  const before = await rowOf(ctx, organizationId);
  const domain = input.domain || null;
  const values = {
    enabled: true,
    status: "active" as const,
    brandName: input.name,
    primaryColor: input.color.toUpperCase(),
    supportEmail: input.supportEmail || null,
    ...(input.logo === undefined ? {} : { logoData: input.logo || null }),
    ...(domain === (before?.customDomain ?? null)
      ? {}
      : {
          customDomain: domain,
          customDomainVerified: false,
          domainVerificationStatus: domain ? ("verification_pending" as const) : null,
          domainVerificationTokenRef: domain ? domainToken() : null,
        }),
    updatedAt: new Date(),
  };
  try {
    await db
      .insert(whiteLabelConfigs)
      .values({ organizationId, ...values })
      .onConflictDoUpdate({ target: whiteLabelConfigs.organizationId, set: values });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new AppError("CONFLICT", "Este domínio já está em uso em outra organização.");
  }
  forgetBrands(db);
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId,
    action: "brand.updated",
    resourceType: "white_label_config",
    resourceId: organizationId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { name: input.name, color: values.primaryColor, domain },
  });
  return brandSettings(ctx, account, organizationId);
}

/** DNS primeiro, endereço no ar depois. Cada etapa só avança com a prova. */
async function advanceDomain(ctx: HubContext, row: Row): Promise<Row["domainVerificationStatus"]> {
  const domain = row.customDomain!;
  const was = row.domainVerificationStatus ?? "verification_pending";
  let now = was;
  if (was === "verification_pending" || was === "failed") {
    if (!(await txtMatches(ctx, domain, row.domainVerificationTokenRef ?? ""))) return was;
    now = "verified";
  }
  if (now === "verified") {
    const response = await ctx
      .transport({
        method: "GET",
        url: `https://${domain}/api/v1/public/brand/proof`,
        headers: { accept: "application/json" },
        timeoutMs: 10_000,
      })
      .catch(() => null);
    if (response?.status === 200 && response.body.includes(BRAND_PROOF)) now = "active";
  }
  if (now === was) return was;
  // Confere o domínio de novo: ele pode ter sido trocado durante a consulta.
  const [saved] = await ctx.db
    .update(whiteLabelConfigs)
    .set({ domainVerificationStatus: now, customDomainVerified: true })
    .where(and(eq(whiteLabelConfigs.id, row.id), eq(whiteLabelConfigs.customDomain, domain)))
    .returning();
  forgetBrands(ctx.db);
  if (saved && was !== "verified" && now === "verified") {
    await alertTeam(ctx.deps, {
      title: "Domínio de cliente para ligar",
      message: `O DNS de ${domain} já foi provado. Falta adicionar o domínio na hospedagem.`,
      path: "/admin/empresas",
      key: `brand_domain:${row.id}:${domain}`,
      email: true,
    });
  }
  return now;
}

export async function checkBrandDomain(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "enterprise.domain.manage");
  const row = await rowOf(ctx, organizationId);
  if (!row?.customDomain) throw new AppError("CONFLICT", "Informe e salve o domínio antes.");
  await advanceDomain(ctx, row);
  return brandSettings(ctx, account, organizationId);
}

/** Rotina: conclui sozinha os domínios que o cliente ou a equipe acabaram de ligar. */
export async function advancePendingDomains(ctx: HubContext): Promise<number> {
  const rows = await ctx.db.query.whiteLabelConfigs.findMany({
    where: and(
      isNotNull(whiteLabelConfigs.customDomain),
      ne(whiteLabelConfigs.domainVerificationStatus, "active"),
    ),
    limit: 50,
  });
  const results = await Promise.all(rows.map((row) => advanceDomain(ctx, row)));
  return results.filter((status) => status === "active").length;
}

export async function adminBrands(ctx: HubContext, account: SessionAccount) {
  requirePlatformPermission(account, "platform.support.read");
  const rows = await ctx.db
    .select({ brand: whiteLabelConfigs, organization: organizations.name })
    .from(whiteLabelConfigs)
    .innerJoin(organizations, eq(organizations.id, whiteLabelConfigs.organizationId))
    .orderBy(asc(organizations.name));
  return {
    items: await Promise.all(
      rows.map(async ({ brand, organization }) => ({
        organizationId: brand.organizationId,
        organization,
        name: brand.brandName,
        domain: brand.customDomain,
        status: brand.domainVerificationStatus,
        monthly: await hasFeature(ctx.db, brand.organizationId, "white_label"),
      })),
    ),
  };
}

export async function adminCheckBrand(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requirePlatformPermission(account, "platform.support.write");
  const row = await rowOf(ctx, organizationId);
  if (!row?.customDomain) throw new AppError("NOT_FOUND", "Domínio não encontrado.");
  await advanceDomain(ctx, row);
  return adminBrands(ctx, account);
}
