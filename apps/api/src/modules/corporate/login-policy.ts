import {
  enterpriseSsoConfigs,
  membershipRoles,
  organizationDomains,
  organizationMembers,
  roles,
  type AppDatabase,
} from "@verasjuris/database";
import { and, eq, isNotNull } from "drizzle-orm";
import { hasFeature } from "./shared.js";

export type SsoMetadata = {
  issuer: string;
  clientId: string;
  autoProvision: boolean;
  required: boolean;
  /** Primeira entrada que deu certo: só depois dela dá para exigir o login da empresa. */
  lastSuccessAt: string | null;
};
export const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();

/** Configuração ligada e paga da empresa dona deste domínio de e-mail. */
export async function corporateLoginFor(db: AppDatabase, email: string) {
  const [row] = await db
    .select({ config: enterpriseSsoConfigs })
    .from(organizationDomains)
    .innerJoin(
      enterpriseSsoConfigs,
      and(
        eq(enterpriseSsoConfigs.organizationId, organizationDomains.organizationId),
        eq(enterpriseSsoConfigs.protocol, "oidc"),
        eq(enterpriseSsoConfigs.status, "active"),
      ),
    )
    .where(
      and(
        eq(organizationDomains.domain, domainOf(email)),
        isNotNull(organizationDomains.verifiedAt),
      ),
    );
  if (!row || !(await hasFeature(db, row.config.organizationId, "enterprise.sso"))) return null;
  return row.config;
}

export async function isOwner(
  db: Pick<AppDatabase, "select">,
  organizationId: string,
  userId: string,
) {
  const [row] = await db
    .select({ id: organizationMembers.id })
    .from(organizationMembers)
    .innerJoin(membershipRoles, eq(membershipRoles.membershipId, organizationMembers.id))
    .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId),
        eq(organizationMembers.status, "active"),
        eq(roles.key, "owner"),
      ),
    );
  return Boolean(row);
}

/** O dono sempre pode usar a senha: se o provedor da empresa cair, alguém precisa consertar. */
export async function corporateLoginRequired(
  db: AppDatabase,
  user: { id: string; email: string },
): Promise<boolean> {
  const config = await corporateLoginFor(db, user.email);
  if (!config || !(config.metadata as SsoMetadata).required) return false;
  const member = await db.query.organizationMembers.findFirst({
    where: and(
      eq(organizationMembers.organizationId, config.organizationId),
      eq(organizationMembers.userId, user.id),
      eq(organizationMembers.status, "active"),
    ),
  });
  return Boolean(member) && !(await isOwner(db, config.organizationId, user.id));
}
