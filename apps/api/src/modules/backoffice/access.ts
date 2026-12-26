import type { SessionAccount } from "@verasjuris/auth";
import {
  backofficeAreas,
  backofficeLists,
  organizationMembers,
  platformStaff,
  profiles,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, asc, eq } from "drizzle-orm";
import { requirePlatformPermission } from "../platform-admin/authorize.js";

export type Area = typeof backofficeAreas.$inferSelect;
export type List = typeof backofficeLists.$inferSelect;
export type Mode = "read" | "write" | "manage";

const LEVEL = { read: 0, write: 1, manage: 2 } as const;

/** Espaço de organização: só entra quem participa dela. A equipe do VerasJuris não entra. */
function orgLevel(account: SessionAccount, area: Area): number {
  const member = account.memberships.find(
    (item) =>
      item.organizationId === area.organizationId &&
      item.membershipStatus === "active" &&
      item.organizationStatus === "active",
  );
  if (!member) return -1;
  if (member.roles.some((role) => role === "owner" || role === "administrator")) return 2;
  return area.roles.length === 0 || area.roles.some((role) => member.roles.includes(role)) ? 1 : -1;
}

/** Porta única das áreas: confere a organização ou a função na equipe interna. */
export function canOpen(account: SessionAccount, area: Area, mode: Mode = "read"): boolean {
  if (area.organizationId) return orgLevel(account, area) >= LEVEL[mode];
  const mine = account.platform?.roles ?? [];
  return mine.includes("SUPER_ADMIN") || area.roles.some((role) => mine.includes(role as never));
}

/** Área fechada para a função responde como inexistente. */
export async function openArea(
  db: AppDatabase,
  account: SessionAccount,
  key: string,
  mode: Mode,
): Promise<Area> {
  const area = await db.query.backofficeAreas.findFirst({ where: eq(backofficeAreas.key, key) });
  return allow(account, area, mode, "Área não encontrada.");
}

function allow(account: SessionAccount, area: Area | undefined, mode: Mode, missing: string): Area {
  if (!area?.organizationId) requirePlatformPermission(account, `platform.backoffice.${mode}`);
  if (!area || !canOpen(account, area)) throw new AppError("NOT_FOUND", missing);
  if (!canOpen(account, area, mode)) {
    throw new AppError("AUTHORIZATION_ERROR", "Sua função neste espaço não permite esta ação.");
  }
  return area;
}

export async function openList(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  mode: Mode,
): Promise<{ area: Area; list: List }> {
  const [row] = await db
    .select({ area: backofficeAreas, list: backofficeLists })
    .from(backofficeLists)
    .innerJoin(backofficeAreas, eq(backofficeAreas.key, backofficeLists.areaKey))
    .where(eq(backofficeLists.id, id));
  allow(account, row?.area, mode, "Lista não encontrada.");
  return row!;
}

/** Quem pode ser responsável por um registro: a equipe interna ou os participantes do espaço. */
export async function peopleOf(
  db: AppDatabase,
  area: Pick<Area, "organizationId">,
): Promise<Map<string, string>> {
  if (!area.organizationId) return teamNames(db);
  const rows = await db
    .select({ id: users.id, email: users.email, name: profiles.displayName })
    .from(organizationMembers)
    .innerJoin(users, eq(users.id, organizationMembers.userId))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(
      and(
        eq(organizationMembers.organizationId, area.organizationId),
        eq(organizationMembers.status, "active"),
        eq(users.status, "active"),
      ),
    )
    .orderBy(asc(users.email));
  return new Map(rows.map((row) => [row.id, row.name ?? row.email]));
}

export async function teamNames(db: AppDatabase): Promise<Map<string, string>> {
  const rows = await db
    .selectDistinct({ id: users.id, email: users.email, name: profiles.displayName })
    .from(platformStaff)
    .innerJoin(users, eq(users.id, platformStaff.userId))
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(platformStaff.status, "active"), eq(users.status, "active")))
    .orderBy(asc(users.email));
  return new Map(rows.map((row) => [row.id, row.name ?? row.email]));
}
