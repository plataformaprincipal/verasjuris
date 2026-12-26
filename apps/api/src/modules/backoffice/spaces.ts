/** Espaços da organização: o mesmo motor de listas do sistema interno, isolado por cliente. */
import { randomBytes } from "node:crypto";
import type { SessionAccount } from "@verasjuris/auth";
import { backofficeAreas, backofficeLists, type AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { canOpen, type Area } from "./access.js";
import { areaView, audit } from "./service.js";
import { SPACE_TEMPLATES } from "./space-templates.js";
import { plain } from "./values.js";

const MAX_AREAS = 60;

function member(account: SessionAccount, organizationId: string) {
  const found = account.memberships.find(
    (item) =>
      item.organizationId === organizationId &&
      item.membershipStatus === "active" &&
      item.organizationStatus === "active",
  );
  if (!found) throw new AppError("NOT_FOUND", "Organização não encontrada.");
  return {
    persona: found.persona,
    manage: found.roles.some((role) => role === "owner" || role === "administrator"),
  };
}

const ownAreas = (db: AppDatabase, organizationId: string) =>
  db.query.backofficeAreas.findMany({
    where: eq(backofficeAreas.organizationId, organizationId),
    orderBy: [asc(backofficeAreas.position), asc(backofficeAreas.name)],
  });

export async function spaceMenu(db: AppDatabase, account: SessionAccount, organizationId: string) {
  const me = member(account, organizationId);
  const areas = (await ownAreas(db, organizationId)).filter((area) => canOpen(account, area));
  const names = new Set(areas.map((area) => plain(area.name)));
  return {
    areas: areas.map(areaView),
    canWrite: true,
    canManage: me.manage,
    templates: SPACE_TEMPLATES.map((item) => ({
      key: item.key,
      name: item.name,
      description: item.description,
      icon: item.icon,
      lists: item.lists.map(([name]) => name),
      recommended: me.persona ? item.personas.includes(me.persona) : false,
      added: names.has(plain(item.name)),
    })),
  };
}

async function insertArea(
  db: AppDatabase,
  organizationId: string,
  area: Pick<Area, "name" | "description" | "icon">,
  lists: (typeof SPACE_TEMPLATES)[number]["lists"],
) {
  const [size] = await db
    .select({
      n: count(),
      last: sql<number>`coalesce(max(${backofficeAreas.position}), -1)::int`,
    })
    .from(backofficeAreas)
    .where(eq(backofficeAreas.organizationId, organizationId));
  if ((size?.n ?? 0) >= MAX_AREAS) {
    throw new AppError("VALIDATION_ERROR", `Cada organização tem até ${MAX_AREAS} espaços.`);
  }
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(backofficeAreas)
      .values({
        key: `o-${randomBytes(9).toString("hex")}`,
        organizationId,
        section: "espacos",
        ...area,
        position: (size?.last ?? -1) + 1,
      })
      .returning();
    if (lists.length) {
      await tx.insert(backofficeLists).values(
        lists.map(([name, fields, statusField], position) => ({
          areaKey: created!.key,
          name,
          fields,
          statusField: statusField ?? null,
          position,
        })),
      );
    }
    return created!;
  });
}

export async function addSpace(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  input: { template: string } | { name: string; description: string; icon: string },
  meta: RequestMeta,
) {
  if (!member(account, organizationId).manage) {
    throw new AppError("AUTHORIZATION_ERROR", "Só quem administra a organização cria espaços.");
  }
  const template =
    "template" in input ? SPACE_TEMPLATES.find((item) => item.key === input.template) : null;
  if ("template" in input && !template) throw new AppError("NOT_FOUND", "Modelo não encontrado.");
  const base = (template ?? input) as { name: string; description: string; icon: string };
  const area = await insertArea(
    db,
    organizationId,
    { name: base.name, description: base.description, icon: base.icon },
    template?.lists ?? [],
  );
  await audit(db, account, meta, "area_created", area.key, null, areaView(area), organizationId);
  return { key: area.key, ...(await spaceMenu(db, account, organizationId)) };
}

/** Ambiente novo começa com os espaços do seu tipo, vazios e prontos para usar. */
export async function seedSpaces(
  db: AppDatabase,
  organizationId: string,
  persona: string | null,
): Promise<void> {
  if (!persona) return;
  const existing = await ownAreas(db, organizationId);
  if (existing.length) return;
  for (const item of SPACE_TEMPLATES.filter((one) => one.personas.includes(persona))) {
    await insertArea(
      db,
      organizationId,
      { name: item.name, description: item.description, icon: item.icon },
      item.lists,
    );
  }
}

/** Listas de um espaço com a contagem de registros, para o painel. */
export async function spaceTotals(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
) {
  member(account, organizationId);
  const areas = (await ownAreas(db, organizationId)).filter(
    (area) => !area.hidden && canOpen(account, area),
  );
  const totals = await db
    .select({
      key: backofficeLists.areaKey,
      n: sql<number>`count(r.id)::int`,
    })
    .from(backofficeLists)
    .innerJoin(backofficeAreas, eq(backofficeAreas.key, backofficeLists.areaKey))
    .leftJoin(
      sql`backoffice_records r`,
      sql`r.list_id = ${backofficeLists.id} and r.archived_at is null`,
    )
    .where(
      and(eq(backofficeAreas.organizationId, organizationId), isNull(backofficeLists.archivedAt)),
    )
    .groupBy(backofficeLists.areaKey);
  return areas.map((area) => ({
    key: area.key,
    name: area.name,
    total: totals.find((row) => row.key === area.key)?.n ?? 0,
  }));
}
