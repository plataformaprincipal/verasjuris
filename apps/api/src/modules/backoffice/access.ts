import type { SessionAccount } from "@verasjuris/auth";
import {
  backofficeAreas,
  backofficeLists,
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

export function canOpen(account: SessionAccount, area: Pick<Area, "roles">): boolean {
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
  requirePlatformPermission(account, `platform.backoffice.${mode}`);
  const area = await db.query.backofficeAreas.findFirst({ where: eq(backofficeAreas.key, key) });
  if (!area || !canOpen(account, area)) throw new AppError("NOT_FOUND", "Área não encontrada.");
  return area;
}

export async function openList(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  mode: Mode,
): Promise<{ area: Area; list: List }> {
  requirePlatformPermission(account, `platform.backoffice.${mode}`);
  const [row] = await db
    .select({ area: backofficeAreas, list: backofficeLists })
    .from(backofficeLists)
    .innerJoin(backofficeAreas, eq(backofficeAreas.key, backofficeLists.areaKey))
    .where(eq(backofficeLists.id, id));
  if (!row || !canOpen(account, row.area)) throw new AppError("NOT_FOUND", "Lista não encontrada.");
  return row;
}

/** Quem pode ser responsável por um registro. */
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
