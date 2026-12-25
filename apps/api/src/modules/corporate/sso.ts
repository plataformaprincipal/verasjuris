/** Login com a conta da empresa: configuração, prova do domínio e entrada. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  enterpriseSsoConfigs,
  externalIdentities,
  isUniqueViolation,
  organizationDomains,
  organizationMembers,
  scimTokens,
  ssoLoginStates,
  users,
} from "@verasjuris/database";
import { generateOpaqueToken, hashOpaqueToken, opaqueTokensEqual } from "@verasjuris/security";
import { AppError, type PermissionKey } from "@verasjuris/types";
import type { SsoConfigInput } from "@verasjuris/validation";
import { and, asc, eq, gt, isNull, lt } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import { openSession, type LoginResult, type RequestMeta } from "../auth/service.js";
import { openSecret, sealSecret, type HubContext } from "../integration-hub/context.js";
import { corporateLoginFor, domainOf, type SsoMetadata } from "./login-policy.js";
import { admitMember, linkIdentity, refuseStaff } from "./members.js";
import { authorizationUrl, discover, exchangeCode } from "./oidc.js";
import { domainToken, hasFeature, requireFeature, txtMatches, txtName } from "./shared.js";

const STATE_TTL_MS = 10 * 60_000;
export const SSO_PATH = "/entrar/sso";
const NAME = "O login corporativo";

const configOf = (ctx: HubContext, organizationId: string) =>
  ctx.db.query.enterpriseSsoConfigs.findFirst({
    where: and(
      eq(enterpriseSsoConfigs.organizationId, organizationId),
      eq(enterpriseSsoConfigs.protocol, "oidc"),
    ),
  });
const domainsOf = (ctx: HubContext, organizationId: string) =>
  ctx.db.query.organizationDomains.findMany({
    where: eq(organizationDomains.organizationId, organizationId),
    orderBy: asc(organizationDomains.createdAt),
  });

export async function verifiedDomains(ctx: HubContext, organizationId: string): Promise<string[]> {
  return (await domainsOf(ctx, organizationId))
    .filter((row) => row.verifiedAt)
    .map((row) => row.domain);
}

export async function ssoSettings(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "enterprise.read");
  const [allowed, config, domains, token] = await Promise.all([
    hasFeature(ctx.db, organizationId, "enterprise.sso"),
    configOf(ctx, organizationId),
    domainsOf(ctx, organizationId),
    ctx.db.query.scimTokens.findFirst({
      where: and(eq(scimTokens.organizationId, organizationId), isNull(scimTokens.revokedAt)),
    }),
  ]);
  const saved = config?.metadata as SsoMetadata | undefined;
  return {
    allowed,
    enabled: config?.status === "active",
    issuer: saved?.issuer ?? "",
    clientId: saved?.clientId ?? "",
    hasSecret: Boolean(config?.secretReference),
    autoProvision: saved?.autoProvision ?? true,
    required: saved?.required ?? false,
    lastSuccessAt: saved?.lastSuccessAt ?? null,
    redirectUri: `${ctx.deps.webOrigin}${SSO_PATH}`,
    domains: domains.map((row) => ({
      id: row.id,
      domain: row.domain,
      verified: row.verifiedAt !== null,
      record: { type: "TXT", name: txtName(row.domain), value: row.token },
    })),
    scim: {
      url: `${ctx.deps.webOrigin}/api/v1/scim/v2`,
      active: Boolean(token),
      lastUsedAt: token?.lastUsedAt?.toISOString() ?? null,
    },
  };
}

async function manage(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  permission: PermissionKey,
) {
  requireOrganizationPermission(account, organizationId, permission);
  await requireFeature(ctx.db, organizationId, "enterprise.sso", NAME);
}

const audit = (
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  action: string,
  meta: RequestMeta,
  after: Record<string, unknown> = {},
) =>
  recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId,
    action,
    resourceType: "corporate_login",
    resourceId: organizationId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after,
  });

export async function saveSso(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  input: SsoConfigInput,
  meta: RequestMeta,
) {
  await manage(ctx, account, organizationId, "enterprise.sso.manage");
  const before = await configOf(ctx, organizationId);
  const saved = before?.metadata as SsoMetadata | undefined;
  // Consulta o provedor já aqui: endereço errado aparece ao salvar, não no primeiro acesso.
  await discover(ctx.transport, input.issuer);
  const sameApp = saved?.issuer === input.issuer && saved.clientId === input.clientId;
  if (!input.clientSecret && !(sameApp && before?.secretReference)) {
    throw new AppError("VALIDATION_ERROR", "Informe o segredo do aplicativo.");
  }
  const lastSuccessAt = sameApp ? (saved?.lastSuccessAt ?? null) : null;
  if (input.enabled && (await verifiedDomains(ctx, organizationId)).length === 0) {
    throw new AppError("CONFLICT", "Confirme antes o domínio de e-mail da empresa.");
  }
  if (input.required && !(input.enabled && lastSuccessAt)) {
    throw new AppError(
      "CONFLICT",
      "Entre uma vez pelo login da empresa antes de torná-lo obrigatório. Assim ninguém fica de fora.",
    );
  }
  const metadata: SsoMetadata = {
    issuer: input.issuer,
    clientId: input.clientId,
    autoProvision: input.autoProvision,
    required: input.required,
    lastSuccessAt,
  };
  const values = {
    metadata,
    status: input.enabled ? ("active" as const) : ("configured" as const),
    ...(input.clientSecret ? { secretReference: await sealSecret(ctx, input.clientSecret) } : {}),
    updatedAt: new Date(),
  };
  await ctx.db
    .insert(enterpriseSsoConfigs)
    .values({ organizationId, protocol: "oidc", ...values })
    .onConflictDoUpdate({
      target: [enterpriseSsoConfigs.organizationId, enterpriseSsoConfigs.protocol],
      set: values,
    });
  await audit(ctx, account, organizationId, "corporate_login.saved", meta, {
    issuer: input.issuer,
    enabled: input.enabled,
    required: input.required,
    autoProvision: input.autoProvision,
  });
  return ssoSettings(ctx, account, organizationId);
}

/* ─── Domínio de e-mail ─── */

/** Provedores abertos: ninguém é dono do e-mail de todo mundo. */
const PUBLIC_MAIL =
  /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|proton|protonmail|aol|uol|bol|terra|ig|globo|globomail|r7|zipmail)\.(com|com\.br|me|net|org|pt)$/;

export async function addDomain(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  domain: string,
) {
  await manage(ctx, account, organizationId, "enterprise.domain.manage");
  if (PUBLIC_MAIL.test(domain)) {
    throw new AppError("VALIDATION_ERROR", "Use o domínio de e-mail da própria empresa.");
  }
  if ((await domainsOf(ctx, organizationId)).length >= 10) {
    throw new AppError("CONFLICT", "Você pode cadastrar até 10 domínios.");
  }
  await ctx.db
    .insert(organizationDomains)
    .values({ organizationId, domain, token: domainToken() })
    .onConflictDoNothing();
  return ssoSettings(ctx, account, organizationId);
}

const ownDomain = (organizationId: string, id: string) =>
  and(eq(organizationDomains.id, id), eq(organizationDomains.organizationId, organizationId));

export async function verifyDomain(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  await manage(ctx, account, organizationId, "enterprise.domain.manage");
  const row = await ctx.db.query.organizationDomains.findFirst({
    where: ownDomain(organizationId, id),
  });
  if (!row) throw new AppError("NOT_FOUND", "Domínio não encontrado.");
  if (!row.verifiedAt) {
    if (!(await txtMatches(ctx, row.domain, row.token))) {
      throw new AppError(
        "CONFLICT",
        "Ainda não achamos o registro TXT. O DNS pode levar algumas horas para atualizar.",
      );
    }
    try {
      await ctx.db
        .update(organizationDomains)
        .set({ verifiedAt: new Date(), updatedAt: new Date() })
        .where(eq(organizationDomains.id, id));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw new AppError("CONFLICT", "Este domínio já foi confirmado por outra organização.");
    }
    await audit(ctx, account, organizationId, "corporate_login.domain_verified", meta, {
      domain: row.domain,
    });
  }
  return ssoSettings(ctx, account, organizationId);
}

export async function removeDomain(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "enterprise.domain.manage");
  const [row] = await ctx.db
    .delete(organizationDomains)
    .where(ownDomain(organizationId, id))
    .returning();
  if (row) {
    await audit(ctx, account, organizationId, "corporate_login.domain_removed", meta, {
      domain: row.domain,
    });
  }
  return ssoSettings(ctx, account, organizationId);
}

/* ─── Chave de sincronização ─── */

export async function rotateScimToken(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  create: boolean,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "enterprise.scim.manage");
  if (create) await requireFeature(ctx.db, organizationId, "enterprise.sso", NAME);
  const token = `vjscim_${generateOpaqueToken().token}`;
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(scimTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(scimTokens.organizationId, organizationId), isNull(scimTokens.revokedAt)));
    if (create) {
      await tx.insert(scimTokens).values({ organizationId, tokenHash: hashOpaqueToken(token) });
    }
  });
  await audit(
    ctx,
    account,
    organizationId,
    create ? "corporate_login.sync_key_created" : "corporate_login.sync_key_revoked",
    meta,
  );
  return {
    ...(create ? { token } : {}),
    ...(await ssoSettings(ctx, account, organizationId)),
  };
}

/* ─── Entrada ─── */

/** Devolve para onde ir. Sem login corporativo, `url` vem vazio e a pessoa usa a senha. */
export async function startSso(ctx: HubContext, email: string, origin: string) {
  const config = await corporateLoginFor(ctx.db, email);
  if (!config) return { url: null, browser: null };
  const saved = config.metadata as SsoMetadata;
  const discovery = await discover(ctx.transport, saved.issuer);
  const state = generateOpaqueToken();
  const browser = generateOpaqueToken();
  const nonce = generateOpaqueToken().token;
  const verifier = generateOpaqueToken().token;
  const redirectUri = `${origin}${SSO_PATH}`;
  const now = Date.now();
  await ctx.db.delete(ssoLoginStates).where(lt(ssoLoginStates.expiresAt, new Date(now)));
  await ctx.db.insert(ssoLoginStates).values({
    organizationId: config.organizationId,
    stateHash: state.hash,
    browserHash: browser.hash,
    nonce,
    codeVerifier: verifier,
    redirectUri,
    expiresAt: new Date(now + STATE_TTL_MS),
  });
  return {
    browser: browser.token,
    url: authorizationUrl(discovery, {
      clientId: saved.clientId,
      redirectUri,
      state: state.token,
      nonce,
      verifier,
      email,
    }),
  };
}

export async function finishSso(
  ctx: HubContext,
  input: { state: string; code: string },
  browser: string | undefined,
  meta: RequestMeta,
): Promise<Extract<LoginResult, { status: "signed_in" }>> {
  const { db } = ctx;
  // Usa uma vez só, e só no navegador que começou.
  const [state] = await db
    .update(ssoLoginStates)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(ssoLoginStates.stateHash, hashOpaqueToken(input.state)),
        isNull(ssoLoginStates.usedAt),
        gt(ssoLoginStates.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!state || !browser || !opaqueTokensEqual(browser, state.browserHash)) {
    throw new AppError("AUTHENTICATION_ERROR", "Este acesso venceu. Comece de novo pela entrada.");
  }
  const { organizationId } = state;
  const config = await configOf(ctx, organizationId);
  if (
    config?.status !== "active" ||
    !config.secretReference ||
    !(await hasFeature(db, organizationId, "enterprise.sso"))
  ) {
    throw new AppError("AUTHENTICATION_ERROR", "O login corporativo desta empresa está desligado.");
  }
  const saved = config.metadata as SsoMetadata;
  const person = await exchangeCode(ctx.transport, await discover(ctx.transport, saved.issuer), {
    clientId: saved.clientId,
    clientSecret: await openSecret<string>(ctx, config.secretReference),
    code: input.code,
    redirectUri: state.redirectUri,
    verifier: state.codeVerifier,
    nonce: state.nonce,
  });
  const domains = await verifiedDomains(ctx, organizationId);
  // A empresa só responde pelos e-mails dela.
  if (!domains.includes(domainOf(person.email))) {
    throw new AppError("AUTHORIZATION_ERROR", "Este e-mail não é do domínio da empresa.");
  }
  const linked = await db.query.externalIdentities.findFirst({
    where: and(
      eq(externalIdentities.organizationId, organizationId),
      eq(externalIdentities.source, "oidc"),
      eq(externalIdentities.subject, person.subject),
    ),
  });
  let user = await db.query.users.findFirst({
    where: linked ? eq(users.id, linked.userId) : eq(users.email, person.email),
  });
  // E-mail trocado dentro do VerasJuris para fora da empresa: o vínculo antigo não abre a conta.
  if (user && !domains.includes(domainOf(user.email))) {
    throw new AppError("AUTHORIZATION_ERROR", "Esta conta não usa mais o e-mail da empresa.");
  }
  if (user) {
    await refuseStaff(db, user.id);
    if (user.status !== "active") {
      throw new AppError("AUTHORIZATION_ERROR", "Esta conta está desativada.");
    }
  }
  const member = user
    ? await db.query.organizationMembers.findFirst({
        where: and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.userId, user.id),
        ),
      })
    : undefined;
  if (member && member.status !== "active") {
    throw new AppError("AUTHORIZATION_ERROR", "Seu acesso a esta empresa foi encerrado.");
  }
  if (!member) {
    if (!saved.autoProvision) {
      throw new AppError(
        "AUTHORIZATION_ERROR",
        "Peça um convite a quem administra o VerasJuris na sua empresa.",
      );
    }
    const userId = await admitMember(db, organizationId, person);
    user = await db.query.users.findFirst({ where: eq(users.id, userId) });
    await recordAudit(db, {
      actorUserId: userId,
      organizationId,
      action: "corporate_login.member_added",
      resourceType: "user",
      resourceId: userId,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
    });
  }
  await linkIdentity(db, {
    organizationId,
    userId: user!.id,
    source: "oidc",
    subject: person.subject,
  });
  if (!saved.lastSuccessAt) {
    await db
      .update(enterpriseSsoConfigs)
      .set({ metadata: { ...saved, lastSuccessAt: new Date().toISOString() } })
      .where(eq(enterpriseSsoConfigs.id, config.id));
  }
  await db
    .update(users)
    .set({ emailVerifiedAt: new Date() })
    .where(and(eq(users.id, user!.id), isNull(users.emailVerifiedAt)));
  return openSession(db, user!.id, meta, ctx.deps.events, false, "corporate_login");
}
