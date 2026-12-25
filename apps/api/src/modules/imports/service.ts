/** Migração de dados: lê a planilha, mostra o que vai entrar, grava depois do sim e sabe desfazer. */
import { datajudAliasFromCnj } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  courts,
  crmClients,
  dataImports,
  deadlines,
  judicialProcesses,
  legalMatters,
  legalMatterSequences,
  serviceJobs,
  tasks,
  type AppDatabase,
  type ImportRow,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  IMPORT_KINDS,
  normalizeCnpj,
  normalizeCpf,
  SERVICE_TEMPLATES,
  validateCnjNumber,
  type ImportKind,
} from "@verasjuris/validation";
import { and, desc, eq, inArray, sql, sum } from "drizzle-orm";
import { membershipOf } from "../ai/shared.js";
import type { RequestMeta } from "../auth/service.js";
import { ensureJudicialReferenceCatalog } from "../judicial/catalog.js";
import { staffJob } from "../services/service.js";
import { assertQuota } from "../store/quota.js";
import { readDate, readImport } from "./parse.js";

type Tx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
type Row = typeof dataImports.$inferSelect;
type Problem = { line: number; message: string };
/** Quem importa: alguém da organização ou a equipe, a partir de um serviço contratado. */
type Scope = { organizationId: string; jobId: string; userId: string };

const KINDS_BY_SKU: Record<string, ImportKind[]> = {
  SRV_MIG_BASICA: ["clients", "matters"],
};
const ALL = Object.keys(IMPORT_KINDS) as ImportKind[];
const UNDO_DAYS = 30;
const CHUNK = 500;
const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/* ─── Quem pode ─── */

export async function memberScope(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  jobId: string,
): Promise<Scope> {
  const membership = membershipOf(account, organizationId);
  if (
    membership?.membershipStatus !== "active" ||
    !["crm.create", "matter.create"].every((key) => membership.permissions.includes(key))
  ) {
    throw new AppError("AUTHORIZATION_ERROR", "Seu acesso não permite importar dados.");
  }
  const job = await db.query.serviceJobs.findFirst({
    where: and(eq(serviceJobs.id, jobId), eq(serviceJobs.organizationId, organizationId)),
  });
  if (!job) throw new AppError("NOT_FOUND", "Serviço não encontrado.");
  return { organizationId, jobId, userId: account.user.id };
}

export async function staffScope(
  db: AppDatabase,
  account: SessionAccount,
  jobId: string,
): Promise<Scope> {
  const job = await staffJob(db, account, jobId);
  return { organizationId: job.organizationId, jobId, userId: account.user.id };
}

const view = (row: Row) => ({
  id: row.id,
  kind: row.kind as ImportKind,
  fileName: row.fileName,
  status: row.status,
  total: row.total,
  ready: row.status === "preview" ? row.total - row.problems.length : row.createdIds.length,
  problems: row.problems.slice(0, 200),
  problemCount: row.problems.length,
  sample: row.rows.slice(0, 10),
  createdAt: row.createdAt.toISOString(),
  canUndo:
    row.status === "done" &&
    row.finishedAt !== null &&
    Date.now() - row.finishedAt.getTime() < UNDO_DAYS * 86_400_000,
});

export async function listImports(db: AppDatabase, scope: Scope) {
  const rows = await db.query.dataImports.findMany({
    where: eq(dataImports.jobId, scope.jobId),
    orderBy: desc(dataImports.createdAt),
    limit: 50,
  });
  return { items: rows.map(view) };
}

async function requireOpenJob(db: AppDatabase, scope: Scope) {
  const job = await db.query.serviceJobs.findFirst({ where: eq(serviceJobs.id, scope.jobId) });
  const limit = job ? (SERVICE_TEMPLATES[job.skuCode]?.importRows ?? 0) : 0;
  if (!job || limit === 0) {
    throw new AppError("CONFLICT", "Este serviço não inclui importação de dados.");
  }
  if (job.status !== "open") throw new AppError("CONFLICT", "Este serviço já foi encerrado.");
  return { job, limit };
}

/* ─── O que já existe ─── */

type Known = {
  documents: Map<string, string>;
  names: Map<string, string[]>;
  matters: Map<string, string[]>;
  processes: Map<string, { id: string; matterId: string }>;
};

async function loadKnown(db: Tx | AppDatabase, organizationId: string): Promise<Known> {
  const [clients, matters, processes] = await Promise.all([
    db
      .select({
        id: crmClients.id,
        cpf: crmClients.cpfNormalized,
        cnpj: crmClients.cnpjNormalized,
        name: sql<string>`coalesce(${crmClients.fullName}, ${crmClients.legalName}, '')`,
      })
      .from(crmClients)
      .where(eq(crmClients.organizationId, organizationId)),
    db
      .select({ id: legalMatters.id, title: legalMatters.title, clientId: legalMatters.clientId })
      .from(legalMatters)
      .where(eq(legalMatters.organizationId, organizationId)),
    db
      .select({
        id: judicialProcesses.id,
        number: judicialProcesses.cnjNumberNormalized,
        matterId: judicialProcesses.legalMatterId,
      })
      .from(judicialProcesses)
      .where(eq(judicialProcesses.organizationId, organizationId)),
  ]);
  const known: Known = {
    documents: new Map(),
    names: new Map(),
    matters: new Map(),
    processes: new Map(processes.map((row) => [row.number, row])),
  };
  for (const row of clients) {
    const document = row.cpf ?? row.cnpj;
    if (document) known.documents.set(document, row.id);
    push(known.names, fold(row.name), row.id);
  }
  for (const row of matters) push(known.matters, `${row.clientId}|${fold(row.title)}`, row.id);
  return known;
}

const push = (map: Map<string, string[]>, key: string, id: string) =>
  map.set(key, [...(map.get(key) ?? []), id]);
const documentOf = (value: string) => normalizeCpf(value) ?? normalizeCnpj(value);

/** Acha o cliente pelo documento ou pelo nome. Nome repetido não é adivinhado. */
function findClient(known: Known, value: string): string {
  const document = documentOf(value);
  const byDocument = document ? known.documents.get(document) : undefined;
  if (byDocument) return byDocument;
  const found = known.names.get(fold(value)) ?? [];
  if (found.length === 1) return found[0]!;
  throw new Error(
    found.length > 1
      ? "Há mais de um cliente com este nome. Use o CPF ou CNPJ."
      : "Cliente não encontrado. Importe os clientes antes.",
  );
}

function findProcess(known: Known, value: string) {
  const number = validateCnjNumber(value);
  if (!number.ok) throw new Error(number.message);
  const process = known.processes.get(number.normalized);
  if (!process) throw new Error("Processo não encontrado. Importe os processos antes.");
  return process;
}

/** Confere uma linha. Devolve o que será gravado ou diz o problema. */
function check(kind: ImportKind, row: ImportRow, known: Known, seen: Set<string>) {
  const need = (key: string, label: string) => {
    if (!row[key]) throw new Error(`Falta ${label}.`);
    return row[key]!;
  };
  const once = (key: string, message: string) => {
    if (seen.has(key)) throw new Error(message);
    seen.add(key);
  };
  const due = (value: string | undefined) => {
    if (!value) return null;
    const date = readDate(value);
    if (!date) throw new Error("Data inválida. Use DD/MM/AAAA.");
    return date;
  };
  switch (kind) {
    case "clients": {
      const name = need("name", "o nome");
      if (name.length < 2) throw new Error("Nome curto demais.");
      const cpf = row.document ? normalizeCpf(row.document) : null;
      const cnpj = row.document && !cpf ? normalizeCnpj(row.document) : null;
      if (row.document && !cpf && !cnpj) throw new Error("CPF ou CNPJ inválido.");
      const document = cpf ?? cnpj;
      if (document && known.documents.has(document)) throw new Error("Cliente já cadastrado.");
      if (!document && known.names.has(fold(name))) {
        throw new Error("Já existe cliente com este nome. Informe o CPF ou CNPJ.");
      }
      if (row.email && !/^\S+@\S+\.\S+$/.test(row.email)) throw new Error("E-mail inválido.");
      once(document ?? fold(name), "Linha repetida na planilha.");
      return {
        personType: cnpj ? ("organization" as const) : ("person" as const),
        fullName: cnpj ? null : name,
        legalName: cnpj ? name : null,
        cpfNormalized: cpf,
        cnpjNormalized: cnpj,
        email: row.email?.toLowerCase() || null,
        phone: row.phone || null,
        notes: row.notes || null,
      };
    }
    case "matters": {
      const title = need("title", "o título");
      const clientId = findClient(known, need("client", "o cliente"));
      const key = `${clientId}|${fold(title)}`;
      if (known.matters.has(key)) throw new Error("Este cliente já tem um caso com este título.");
      once(key, "Linha repetida na planilha.");
      return { title: title.slice(0, 200), clientId, summary: row.summary || null };
    }
    case "processes": {
      const number = validateCnjNumber(need("number", "o número"));
      if (!number.ok) throw new Error(number.message);
      if (known.processes.has(number.normalized)) throw new Error("Processo já cadastrado.");
      const court = datajudAliasFromCnj(number.normalized)?.replace("-", "");
      if (!court) throw new Error("Tribunal não identificado pelo número.");
      const clientId = findClient(known, need("client", "o cliente"));
      const found = row.matter ? (known.matters.get(`${clientId}|${fold(row.matter)}`) ?? []) : [];
      if (found.length > 1) throw new Error("Há mais de um caso com este título.");
      once(number.normalized, "Linha repetida na planilha.");
      return {
        cnjNumber: number.formatted,
        cnjNumberNormalized: number.normalized,
        court,
        clientId,
        matterId: found[0] ?? null,
        matterTitle: (row.matter || `Processo ${number.formatted}`).slice(0, 200),
        courtUnitText: row.court?.slice(0, 200) || null,
      };
    }
    case "deadlines": {
      const title = need("title", "o nome do prazo");
      const dueAt = due(need("due", "o vencimento"))!;
      const process = row.process ? findProcess(known, row.process) : null;
      return { title: title.slice(0, 300), dueAt, process };
    }
    case "tasks": {
      const title = need("title", "a tarefa");
      const process = row.process ? findProcess(known, row.process) : null;
      return { title: title.slice(0, 300), dueAt: due(row.due), notes: row.notes || null, process };
    }
  }
}

function checkAll(kind: ImportKind, rows: ImportRow[], known: Known) {
  const seen = new Set<string>();
  const problems: Problem[] = [];
  const good: ReturnType<typeof check>[] = [];
  for (const [index, row] of rows.entries()) {
    try {
      good.push(check(kind, row, known, seen));
    } catch (error) {
      // A linha 1 é o cabeçalho.
      problems.push({ line: index + 2, message: (error as Error).message });
    }
  }
  return { good, problems };
}

/* ─── Conferir, gravar e desfazer ─── */

export async function previewImport(
  db: AppDatabase,
  scope: Scope,
  kind: ImportKind,
  file: { filename: string; data: Buffer },
) {
  const { job, limit } = await requireOpenJob(db, scope);
  if (!(KINDS_BY_SKU[job.skuCode] ?? ALL).includes(kind)) {
    throw new AppError(
      "PLAN_LIMIT_REACHED",
      "Este pacote traz clientes e casos. Processos, prazos e tarefas estão na Migração Estruturada.",
    );
  }
  const rows = readImport(kind, file);
  if (rows.length === 0) throw new AppError("VALIDATION_ERROR", "A planilha está vazia.");
  if (rows.length > 20_000) {
    throw new AppError("VALIDATION_ERROR", "Envie até 20.000 linhas por planilha.");
  }
  const [used] = await db
    .select({ value: sum(dataImports.total) })
    .from(dataImports)
    .where(and(eq(dataImports.jobId, scope.jobId), eq(dataImports.status, "done")));
  if (Number(used?.value ?? 0) + rows.length > limit) {
    throw new AppError(
      "PLAN_LIMIT_REACHED",
      `Este serviço inclui ${limit.toLocaleString("pt-BR")} linhas e já usou ${Number(used?.value ?? 0).toLocaleString("pt-BR")}.`,
    );
  }
  const { problems } = checkAll(kind, rows, await loadKnown(db, scope.organizationId));
  const [row] = await db
    .insert(dataImports)
    .values({
      organizationId: scope.organizationId,
      jobId: scope.jobId,
      createdByUserId: scope.userId,
      kind,
      fileName: file.filename.slice(0, 200),
      rows,
      problems,
      total: rows.length,
    })
    .returning();
  return view(row!);
}

async function ownImport(db: AppDatabase, scope: Scope, id: string) {
  const row = await db.query.dataImports.findFirst({
    where: and(eq(dataImports.id, id), eq(dataImports.jobId, scope.jobId)),
  });
  if (!row) throw new AppError("NOT_FOUND", "Importação não encontrada.");
  return row;
}

export async function discardImport(db: AppDatabase, scope: Scope, id: string) {
  await ownImport(db, scope, id);
  await db
    .delete(dataImports)
    .where(and(eq(dataImports.id, id), eq(dataImports.status, "preview")));
  return listImports(db, scope);
}

async function insertAll<T, R>(items: T[], insert: (chunk: T[]) => Promise<R[]>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    out.push(...(await insert(items.slice(i, i + CHUNK))));
  }
  return out;
}

/** Reserva uma faixa de números de caso, sem repetir com quem cadastra ao mesmo tempo. */
async function references(tx: Tx, organizationId: string, amount: number): Promise<string[]> {
  const year = new Date().getUTCFullYear();
  const [row] = await tx
    .insert(legalMatterSequences)
    .values({ organizationId, year, lastValue: amount })
    .onConflictDoUpdate({
      target: [legalMatterSequences.organizationId, legalMatterSequences.year],
      set: { lastValue: sql`${legalMatterSequences.lastValue} + ${amount}` },
    })
    .returning();
  const first = row!.lastValue - amount + 1;
  return Array.from(
    { length: amount },
    (_, i) => `VJ-${year}-${String(first + i).padStart(6, "0")}`,
  );
}

export async function commitImport(db: AppDatabase, scope: Scope, id: string, meta: RequestMeta) {
  await requireOpenJob(db, scope);
  const { organizationId } = scope;
  const draft = await ownImport(db, scope, id);
  const kind = draft.kind as ImportKind;
  const amount = draft.total - draft.problems.length;
  if (kind === "clients") await assertQuota(db, organizationId, "clients.active", amount);
  if (kind === "matters") await assertQuota(db, organizationId, "matters.active", amount);
  if (kind === "processes") {
    await assertQuota(db, organizationId, "processes.active", amount);
    await ensureJudicialReferenceCatalog(db);
  }
  const done = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(dataImports).where(eq(dataImports.id, id)).for("update");
    if (row?.status !== "preview")
      throw new AppError("CONFLICT", "Esta planilha já foi importada.");
    // Confere de novo: algo pode ter sido cadastrado entre a prévia e o sim.
    const { good, problems } = checkAll(kind, row.rows, await loadKnown(tx, organizationId));
    if (good.length === 0) throw new AppError("CONFLICT", "Nenhuma linha está pronta para entrar.");
    const created: Array<{ table: string; id: string }> = [];
    const note = (table: string, rows: Array<{ id: string }>) =>
      created.push(...rows.map((item) => ({ table, id: item.id })));

    if (kind === "clients") {
      type Client = Extract<ReturnType<typeof check>, { personType: string }>;
      note(
        "clients",
        await insertAll(good as Client[], (chunk) =>
          tx
            .insert(crmClients)
            .values(
              chunk.map((item) => ({ ...item, organizationId, createdByUserId: scope.userId })),
            )
            .returning({ id: crmClients.id }),
        ),
      );
    } else if (kind === "matters") {
      const items = good as Array<{ title: string; clientId: string; summary: string | null }>;
      const refs = await references(tx, organizationId, items.length);
      note(
        "matters",
        await insertAll(
          items.map((item, i) => ({ ...item, organizationId, internalReference: refs[i]! })),
          (chunk) => tx.insert(legalMatters).values(chunk).returning({ id: legalMatters.id }),
        ),
      );
    } else if (kind === "processes") {
      type Process = Extract<ReturnType<typeof check>, { cnjNumber: string }>;
      const items = good as Process[];
      const catalog = new Map(
        (await tx.query.courts.findMany({ columns: { id: true, code: true } })).map((c) => [
          c.code,
          c.id,
        ]),
      );
      // Um caso novo por cliente e título; vários processos podem dividir o mesmo caso.
      const fresh = new Map<string, { clientId: string; title: string }>();
      const keyOf = (item: Process) => `${item.clientId}|${fold(item.matterTitle)}`;
      for (const item of items) {
        if (!item.matterId)
          fresh.set(keyOf(item), { clientId: item.clientId, title: item.matterTitle });
      }
      const refs = await references(tx, organizationId, fresh.size);
      const opened = await insertAll([...fresh.entries()], (chunk) =>
        tx
          .insert(legalMatters)
          .values(
            chunk.map(([, item]) => ({
              ...item,
              organizationId,
              internalReference: refs.shift()!,
            })),
          )
          .returning({ id: legalMatters.id }),
      );
      note("matters", opened);
      const matterIds = new Map([...fresh.keys()].map((key, i) => [key, opened[i]!.id]));
      note(
        "processes",
        await insertAll(items, (chunk) =>
          tx
            .insert(judicialProcesses)
            .values(
              chunk.map((item) => ({
                organizationId,
                legalMatterId: item.matterId ?? matterIds.get(keyOf(item))!,
                cnjNumber: item.cnjNumber,
                cnjNumberNormalized: item.cnjNumberNormalized,
                tribunalId: catalog.get(item.court)!,
                courtUnitText: item.courtUnitText,
              })),
            )
            .returning({ id: judicialProcesses.id }),
        ),
      );
    } else {
      type Dated = {
        title: string;
        dueAt: Date | null;
        notes?: string | null;
        process: { id: string; matterId: string } | null;
      };
      const items = good as Dated[];
      const link = (item: Dated) => ({
        organizationId,
        title: item.title,
        judicialProcessId: item.process?.id ?? null,
        legalMatterId: item.process?.matterId ?? null,
      });
      note(
        kind,
        kind === "tasks"
          ? await insertAll(items, (chunk) =>
              tx
                .insert(tasks)
                .values(
                  chunk.map((item) => ({
                    ...link(item),
                    dueAt: item.dueAt,
                    description: item.notes,
                  })),
                )
                .returning({ id: tasks.id }),
            )
          : // Prazo importado nunca nasce confirmado: um responsável precisa conferir.
            await insertAll(items, (chunk) =>
              tx
                .insert(deadlines)
                .values(
                  chunk.map((item) => ({
                    ...link(item),
                    baseDate: new Date(),
                    baseDateLabel: "Importado de planilha",
                    calculatedDueAt: item.dueAt,
                    status: "pending_confirmation" as const,
                  })),
                )
                .returning({ id: deadlines.id }),
            ),
      );
    }
    const now = new Date();
    const [finished] = await tx
      .update(dataImports)
      // Os dados pessoais da planilha não ficam guardados em dobro.
      .set({
        status: "done",
        rows: [],
        problems,
        createdIds: created,
        finishedAt: now,
        updatedAt: now,
      })
      .where(eq(dataImports.id, id))
      .returning();
    await recordAudit(tx, {
      actorUserId: scope.userId,
      organizationId,
      action: "import.completed",
      resourceType: "data_import",
      resourceId: id,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
      after: { kind, created: created.length, problems: problems.length },
    });
    return finished!;
  });
  return view(done);
}

/** Apaga só o que esta planilha criou. Se algo já foi usado em outro lugar, nada é apagado. */
export async function undoImport(db: AppDatabase, scope: Scope, id: string, meta: RequestMeta) {
  const row = await ownImport(db, scope, id);
  if (!view(row).canUndo) {
    throw new AppError("CONFLICT", `Só dá para desfazer em até ${UNDO_DAYS} dias.`);
  }
  const tables = {
    tasks,
    deadlines,
    processes: judicialProcesses,
    matters: legalMatters,
    clients: crmClients,
  };
  const matterIds = row.createdIds
    .filter((item) => item.table === "matters")
    .map((item) => item.id);
  const own = new Set(row.createdIds.map((item) => item.id));
  try {
    await db.transaction(async (tx) => {
      // Apagar um caso leva junto os processos dele: só pode se todos vieram desta planilha.
      for (let i = 0; i < matterIds.length; i += CHUNK) {
        const attached = await tx
          .select({ id: judicialProcesses.id })
          .from(judicialProcesses)
          .where(inArray(judicialProcesses.legalMatterId, matterIds.slice(i, i + CHUNK)));
        if (attached.some((item) => !own.has(item.id))) throw new Error("em uso");
      }
      for (const [name, table] of Object.entries(tables)) {
        const ids = row.createdIds.filter((item) => item.table === name).map((item) => item.id);
        for (let i = 0; i < ids.length; i += CHUNK) {
          await tx
            .delete(table)
            .where(
              and(
                inArray(table.id, ids.slice(i, i + CHUNK)),
                eq(table.organizationId, scope.organizationId),
              ),
            );
        }
      }
      await tx
        .update(dataImports)
        .set({ status: "undone", createdIds: [], updatedAt: new Date() })
        .where(eq(dataImports.id, id));
      await recordAudit(tx, {
        actorUserId: scope.userId,
        organizationId: scope.organizationId,
        action: "import.undone",
        resourceType: "data_import",
        resourceId: id,
        source: "api",
        requestId: meta.requestId,
        ip: meta.ip,
        before: { kind: row.kind, created: row.createdIds.length },
      });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "CONFLICT",
      "Alguns itens já têm outros cadastros ligados a eles. Desfaça primeiro as planilhas mais novas. Nada foi apagado.",
    );
  }
  return listImports(db, scope);
}
