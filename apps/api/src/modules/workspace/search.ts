/** Busca global: uma pergunta, todos os módulos que a pessoa pode ver. */
import type { SessionAccount } from "@verasjuris/auth";
import {
  backofficeAreas,
  backofficeLists,
  backofficeRecords,
  calendarEvents,
  contracts,
  crmClients,
  documents,
  legalMatters,
  tasks,
  type AppDatabase,
} from "@verasjuris/database";
import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { canOpen } from "../backoffice/access.js";
import { memberOf } from "./home.js";

type Hit = { kind: string; title: string; detail: string | null; href: string };
const LIMIT = 5;

export async function searchAll(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  q: string,
): Promise<{ items: Hit[] }> {
  const member = memberOf(account, organizationId);
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const digits = q.replace(/\D/g, "");
  const may = (permission: string) => member.permissions.includes(permission);
  const jobs: Array<Promise<Hit[]>> = [];
  if (may("matter.read")) {
    jobs.push(
      db.query.legalMatters
        .findMany({
          where: and(
            eq(legalMatters.organizationId, organizationId),
            eq(legalMatters.matterScope, "customer"),
            or(ilike(legalMatters.title, like), ilike(legalMatters.internalReference, like)),
          ),
          orderBy: desc(legalMatters.updatedAt),
          limit: LIMIT,
        })
        .then((rows) =>
          rows.map((row) => ({
            kind: "Caso",
            title: row.title,
            detail: row.internalReference,
            href: `/app/casos/${row.id}`,
          })),
        ),
    );
  }
  if (may("crm.read")) {
    jobs.push(
      db.query.crmClients
        .findMany({
          where: and(
            eq(crmClients.organizationId, organizationId),
            or(
              ilike(crmClients.fullName, like),
              ilike(crmClients.tradeName, like),
              ilike(crmClients.legalName, like),
              ilike(crmClients.email, like),
              digits.length >= 6 ? ilike(crmClients.cpfNormalized, `${digits}%`) : undefined,
              digits.length >= 6 ? ilike(crmClients.cnpjNormalized, `${digits}%`) : undefined,
            ),
          ),
          limit: LIMIT,
        })
        .then((rows) =>
          rows.map((row) => ({
            kind: "Cliente",
            title: row.fullName ?? row.tradeName ?? row.legalName ?? "Cliente",
            detail: row.email,
            href: `/app/crm/clientes/${row.id}`,
          })),
        ),
    );
  }
  if (may("document.read")) {
    jobs.push(
      db.query.documents
        .findMany({
          where: and(
            eq(documents.organizationId, organizationId),
            eq(documents.confidentialityLevel, "normal"),
            or(ilike(documents.title, like), ilike(documents.description, like)),
          ),
          orderBy: desc(documents.updatedAt),
          limit: LIMIT,
        })
        .then((rows) =>
          rows.map((row) => ({
            kind: "Documento",
            title: row.title,
            detail: null,
            href: `/app/documentos/${row.id}`,
          })),
        ),
    );
  }
  if (may("contract.read")) {
    jobs.push(
      db.query.contracts
        .findMany({
          where: and(eq(contracts.organizationId, organizationId), ilike(contracts.title, like)),
          orderBy: desc(contracts.updatedAt),
          limit: LIMIT,
        })
        .then((rows) =>
          rows.map((row) => ({
            kind: "Contrato",
            title: row.title,
            detail: null,
            href: `/app/contratos/${row.id}`,
          })),
        ),
    );
  }
  if (may("task.read")) {
    jobs.push(
      db.query.tasks
        .findMany({
          where: and(eq(tasks.organizationId, organizationId), ilike(tasks.title, like)),
          orderBy: desc(tasks.updatedAt),
          limit: LIMIT,
        })
        .then((rows) =>
          rows.map((row) => ({
            kind: "Tarefa",
            title: row.title,
            detail: null,
            href: `/app/tarefas/${row.id}`,
          })),
        ),
    );
  }
  if (may("calendar.read")) {
    jobs.push(
      db.query.calendarEvents
        .findMany({
          where: and(
            eq(calendarEvents.organizationId, organizationId),
            ilike(calendarEvents.title, like),
          ),
          orderBy: desc(calendarEvents.startsAt),
          limit: LIMIT,
        })
        .then((rows) =>
          rows.map((row) => ({
            kind: "Compromisso",
            title: row.title,
            detail: row.startsAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
            href: "/app/agenda",
          })),
        ),
    );
  }
  jobs.push(
    db
      .select({ area: backofficeAreas, list: backofficeLists, record: backofficeRecords })
      .from(backofficeRecords)
      .innerJoin(backofficeLists, eq(backofficeLists.id, backofficeRecords.listId))
      .innerJoin(backofficeAreas, eq(backofficeAreas.key, backofficeLists.areaKey))
      .where(
        and(
          eq(backofficeAreas.organizationId, organizationId),
          isNull(backofficeRecords.archivedAt),
          sql`exists (select 1 from jsonb_each_text(${backofficeRecords.values}) v where v.value ilike ${like})`,
        ),
      )
      .orderBy(desc(backofficeRecords.updatedAt))
      .limit(LIMIT * 3)
      .then((rows) =>
        rows
          .filter((row) => canOpen(account, row.area))
          .slice(0, LIMIT)
          .map((row) => ({
            kind: row.area.name,
            title: String(row.record.values[row.list.fields[0]?.key ?? ""] ?? row.list.name),
            detail: row.list.name,
            href: `/app/espacos/${row.area.key}?lista=${row.list.id}`,
          })),
      ),
  );
  return { items: (await Promise.all(jobs)).flat() };
}
