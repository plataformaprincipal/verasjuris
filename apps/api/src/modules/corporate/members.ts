/** Entrada de pessoas pelo provedor da empresa: primeiro acesso ou sincronização. */
import {
  externalIdentities,
  membershipRoles,
  organizationMembers,
  platformStaff,
  professionalProfiles,
  profiles,
  roles,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { generateOpaqueToken, hashPassword } from "@verasjuris/security";
import { AppError } from "@verasjuris/types";
import { and, eq, isNull } from "drizzle-orm";
import { assertQuota } from "../store/quota.js";

/** Conta de equipe só entra com senha e código: a empresa do cliente não pode abrir o Admin. */
export async function refuseStaff(db: AppDatabase, userId: string): Promise<void> {
  const staff = await db.query.platformStaff.findFirst({
    where: and(eq(platformStaff.userId, userId), eq(platformStaff.status, "active")),
  });
  if (staff) {
    throw new AppError("AUTHORIZATION_ERROR", "Esta conta entra só com senha e código.");
  }
}

/** Acha ou cria a conta e garante o acesso à organização, como membro comum. */
export async function admitMember(
  db: AppDatabase,
  organizationId: string,
  person: { email: string; name: string },
): Promise<string> {
  const existing = await db.query.users.findFirst({ where: eq(users.email, person.email) });
  if (existing) await refuseStaff(db, existing.id);
  const member = existing
    ? await db.query.organizationMembers.findFirst({
        where: and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.userId, existing.id),
        ),
      })
    : undefined;
  if (member?.status === "active") return existing!.id;
  await assertQuota(db, organizationId, "seats");
  const role = await db.query.roles.findFirst({
    where: and(eq(roles.key, "member"), eq(roles.isSystem, true), isNull(roles.organizationId)),
  });
  if (!role) throw new AppError("INTERNAL_ERROR", "O papel de membro não está disponível.");
  // Senha que ninguém conhece: quem quiser uma usa "Esqueci a senha".
  const passwordHash = existing ? "" : await hashPassword(`${generateOpaqueToken().token}aA1@`);
  return db.transaction(async (tx) => {
    let userId = existing?.id;
    if (!userId) {
      const now = new Date();
      const [created] = await tx
        .insert(users)
        .values({ email: person.email, passwordHash, status: "active", emailVerifiedAt: now })
        .returning({ id: users.id });
      userId = created!.id;
      await tx.insert(profiles).values({ userId, displayName: person.name.slice(0, 120) });
      await tx.insert(professionalProfiles).values({ userId });
    }
    if (member) {
      await tx
        .update(organizationMembers)
        .set({ status: "active", updatedAt: new Date() })
        .where(eq(organizationMembers.id, member.id));
      return userId;
    }
    const [added] = await tx
      .insert(organizationMembers)
      .values({ organizationId, userId, status: "active" })
      .returning({ id: organizationMembers.id });
    await tx.insert(membershipRoles).values({ membershipId: added!.id, roleId: role.id });
    return userId;
  });
}

export async function linkIdentity(
  db: Pick<AppDatabase, "insert">,
  row: { organizationId: string; userId: string; source: "oidc" | "scim"; subject: string },
): Promise<void> {
  await db
    .insert(externalIdentities)
    .values(row)
    .onConflictDoUpdate({
      target: [
        externalIdentities.organizationId,
        externalIdentities.source,
        externalIdentities.subject,
      ],
      set: { userId: row.userId, updatedAt: new Date() },
    });
}
