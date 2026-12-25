/** Ambientes dedicados: instalações separadas. Aqui só se acompanha se estão no ar. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import { dedicatedEnvironments, organizations } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, asc, eq } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import type { HubContext } from "../integration-hub/context.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { requireFeature } from "./shared.js";
import { alertTeam } from "./team.js";

type Row = typeof dedicatedEnvironments.$inferSelect;
const view = (row: Row) => ({
  id: row.id,
  url: row.url,
  region: row.region,
  status: row.status,
  lastCheckAt: row.lastCheckAt?.toISOString() ?? null,
  lastOnlineAt: row.lastOnlineAt?.toISOString() ?? null,
});

/** Lê a página de situação da instalação. Não acessa nenhum dado de lá. */
async function probe(ctx: HubContext, row: Row): Promise<void> {
  const { ok, error } = await ctx
    .transport({
      method: "GET",
      url: `${row.url}/api/v1/public/status`,
      headers: { accept: "application/json" },
      timeoutMs: 15_000,
    })
    .then((response) => ({
      ok: response.status === 200 && response.body.trimStart().startsWith("{"),
      error: `Respondeu HTTP ${response.status}`,
    }))
    .catch((failure: Error) => ({ ok: false, error: `Sem resposta (${failure.message})` }));
  const now = new Date();
  await ctx.db
    .update(dedicatedEnvironments)
    .set({
      status: ok ? "online" : "offline",
      lastCheckAt: now,
      lastError: ok ? null : error,
      ...(ok ? { lastOnlineAt: now } : {}),
      updatedAt: now,
    })
    .where(eq(dedicatedEnvironments.id, row.id));
  if (row.status === "online" && !ok) {
    await alertTeam(ctx.deps, {
      title: "Ambiente dedicado fora do ar",
      message: `${row.url}: ${error}.`,
      path: "/admin/empresas",
      key: `environment_down:${row.id}:${now.getTime()}`,
      email: true,
    });
  }
}

export async function checkEnvironments(ctx: HubContext): Promise<number> {
  const rows = await ctx.db.query.dedicatedEnvironments.findMany({
    where: eq(dedicatedEnvironments.active, true),
  });
  await Promise.all(rows.map((row) => probe(ctx, row)));
  return rows.length;
}

export async function organizationEnvironments(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "enterprise.read");
  const rows = await ctx.db.query.dedicatedEnvironments.findMany({
    where: and(
      eq(dedicatedEnvironments.organizationId, organizationId),
      eq(dedicatedEnvironments.active, true),
    ),
    orderBy: asc(dedicatedEnvironments.createdAt),
  });
  return { items: rows.map(view) };
}

export async function adminEnvironments(ctx: HubContext, account: SessionAccount) {
  requirePlatformPermission(account, "platform.support.read");
  const rows = await ctx.db
    .select({ row: dedicatedEnvironments, organization: organizations.name })
    .from(dedicatedEnvironments)
    .innerJoin(organizations, eq(organizations.id, dedicatedEnvironments.organizationId))
    .where(eq(dedicatedEnvironments.active, true))
    .orderBy(asc(organizations.name));
  return {
    items: rows.map(({ row, organization }) => ({
      ...view(row),
      organization,
      lastError: row.lastError,
    })),
  };
}

export async function addEnvironment(
  ctx: HubContext,
  account: SessionAccount,
  input: { organizationId: string; url: string; region: string },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.support.write");
  await requireFeature(
    ctx.db,
    input.organizationId,
    "environment.dedicated",
    "O ambiente dedicado desta organização",
  );
  const values = { region: input.region || null, active: true, updatedAt: new Date() };
  const [row] = await ctx.db
    .insert(dedicatedEnvironments)
    .values({ organizationId: input.organizationId, url: new URL(input.url).origin, ...values })
    .onConflictDoUpdate({
      target: [dedicatedEnvironments.organizationId, dedicatedEnvironments.url],
      set: values,
    })
    .returning();
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId: input.organizationId,
    action: "environment.registered",
    resourceType: "dedicated_environment",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { url: row!.url },
  });
  await probe(ctx, row!);
  return adminEnvironments(ctx, account);
}

export async function changeEnvironment(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  action: "check" | "stop",
) {
  requirePlatformPermission(account, "platform.support.write");
  const row = await ctx.db.query.dedicatedEnvironments.findFirst({
    where: eq(dedicatedEnvironments.id, id),
  });
  if (!row) throw new AppError("NOT_FOUND", "Ambiente não encontrado.");
  if (action === "check") await probe(ctx, row);
  else {
    // Só para de acompanhar aqui: nada é apagado na instalação do cliente.
    await ctx.db
      .update(dedicatedEnvironments)
      .set({ active: false, updatedAt: new Date() })
      .where(eq(dedicatedEnvironments.id, id));
  }
  return adminEnvironments(ctx, account);
}
