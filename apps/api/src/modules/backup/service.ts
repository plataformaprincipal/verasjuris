/**
 * Cópia de segurança diária do banco: cifrada antes de sair daqui e conferida depois de guardada.
 * Só conta como boa a cópia que foi baixada de volta, aberta e contada linha por linha.
 */
import { createHash, randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import type { AppDatabase, DatabaseExecutor } from "@verasjuris/database";
import { createAppKeyFieldEncryption } from "@verasjuris/security";
import type { StorageProvider } from "@verasjuris/storage";
import { AppError } from "@verasjuris/types";
import { sql } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { alertTeam, type TeamDeps } from "../corporate/team.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

/** Pasta fixa das cópias: o armazenamento só aceita nomes neste formato. */
const FOLDER = "7b1f0c0e-6d0a-4c57-9a55-5e0c0d8a4b11";
const KEY = "backups";
const KEEP = 14;
const DAY = 24 * 3_600_000;
/** Voltam sozinhas da fonte pública ou da IA; na cópia só ocupariam espaço. */
const REFETCHABLE = new Set([
  "ui_translations",
  "public_notices",
  "news_items",
  "public_decisions",
]);

export type BackupDeps = TeamDeps & {
  storage?: StorageProvider | null;
  appEncryptionKey?: string | null;
};
export type BackupRecord = {
  id: string;
  at: string;
  ok: boolean;
  detail: string;
  tables: number;
  rows: number;
  bytes: number;
  sha256: string;
};
/** Cada linha é o JSON em texto, como o banco escreveu: número grande não perde dígito. */
type Dump = { version: 1; at: string; tables: Record<string, string[]> };

const rowsOf = <T>(result: unknown): T[] =>
  Array.isArray(result) ? (result as T[]) : ((result as { rows?: T[] }).rows ?? []);

async function tableNames(db: DatabaseExecutor): Promise<string[]> {
  const rows = rowsOf<{ name: string }>(
    await db.execute(
      sql`select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`,
    ),
  );
  return rows.map((row) => row.name).filter((name) => !REFETCHABLE.has(name));
}

/** Tudo no mesmo instante: um pedido e o pagamento dele nunca saem pela metade. */
export async function dumpDatabase(db: AppDatabase): Promise<Dump> {
  return db.transaction(
    async (tx) => {
      const tables: Dump["tables"] = {};
      for (const name of await tableNames(tx)) {
        const rows = rowsOf<{ row: string }>(
          await tx.execute(sql`select to_jsonb(t)::text as row from ${sql.identifier(name)} t`),
        );
        if (rows.length) tables[name] = rows.map((item) => item.row);
      }
      return { version: 1 as const, at: new Date().toISOString(), tables };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

const codec = (key: string | null | undefined) => {
  if (!key?.trim()) throw new AppError("NOT_CONFIGURED", "Falta a chave de criptografia.");
  return createAppKeyFieldEncryption(key);
};

export async function sealDump(dump: Dump, key: string | null | undefined): Promise<Buffer> {
  const sealed = await codec(key).encrypt(gzipSync(Buffer.from(JSON.stringify(dump))));
  return Buffer.concat([Buffer.from(sealed.iv!), Buffer.from(sealed.ciphertext!)]);
}

export async function openDump(file: Buffer, key: string | null | undefined): Promise<Dump> {
  const plain = await codec(key).decrypt({
    iv: new Uint8Array(file.subarray(0, 12)),
    ciphertext: new Uint8Array(file.subarray(12)),
    keyId: "appenc:v1",
  });
  return JSON.parse(gunzipSync(Buffer.from(plain)).toString("utf8")) as Dump;
}

/** Só para um banco recém-criado e vazio. Nunca escreve por cima de dados. */
export async function restoreDump(db: AppDatabase, dump: Dump): Promise<number> {
  return db.transaction(async (tx) => {
    const [people] = rowsOf<{ n: number }>(
      await tx.execute(sql`select count(*)::int n from users`),
    );
    if (people?.n) {
      throw new AppError("CONFLICT", "Este banco já tem dados. Restaure em um banco vazio.");
    }
    // As ligações entre tabelas voltam prontas: a ordem não importa durante a carga.
    await tx.execute(sql`set local session_replication_role = replica`);
    let total = 0;
    for (const [name, rows] of Object.entries(dump.tables)) {
      await tx.execute(sql`delete from ${sql.identifier(name)}`);
      for (let i = 0; i < rows.length; i += 500) {
        await tx.execute(
          sql`insert into ${sql.identifier(name)} select * from jsonb_populate_recordset(null::${sql.identifier(name)}, ${`[${rows.slice(i, i + 500).join(",")}]`}::jsonb)`,
        );
      }
      total += rows.length;
    }
    return total;
  });
}

const count = (dump: Dump) =>
  Object.values(dump.tables).reduce((total, rows) => total + rows.length, 0);
const digest = (file: Buffer) => createHash("sha256").update(file).digest("hex");

async function download(storage: StorageProvider, id: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of (await storage.getObject(`${FOLDER}/${id}`)).stream) {
    chunks.push(Buffer.from(chunk as Buffer));
  }
  return Buffer.concat(chunks);
}

export async function listBackups(db: AppDatabase): Promise<BackupRecord[]> {
  return ((await readSetting(db, KEY))?.value.items as BackupRecord[] | undefined) ?? [];
}

export async function runBackup(
  deps: BackupDeps,
  userId: string | null = null,
): Promise<BackupRecord> {
  const id = randomUUID();
  const record: BackupRecord = {
    id,
    at: new Date().toISOString(),
    ok: false,
    detail: "",
    tables: 0,
    rows: 0,
    bytes: 0,
    sha256: "",
  };
  try {
    if (!deps.storage) throw new AppError("NOT_CONFIGURED", "Falta configurar o armazenamento.");
    const dump = await dumpDatabase(deps.db);
    const file = await sealDump(dump, deps.appEncryptionKey);
    Object.assign(record, {
      tables: Object.keys(dump.tables).length,
      rows: count(dump),
      bytes: file.byteLength,
      sha256: digest(file),
    });
    await deps.storage.putObject({
      key: `${FOLDER}/${id}`,
      body: file,
      contentType: "application/octet-stream",
      contentLength: file.byteLength,
    });
    const back = await download(deps.storage, id);
    if (
      digest(back) !== record.sha256 ||
      count(await openDump(back, deps.appEncryptionKey)) !== record.rows
    ) {
      throw new AppError("INTERNAL_ERROR", "A cópia guardada não confere com o banco.");
    }
    record.ok = true;
    record.detail = "Guardada, baixada de volta e conferida.";
  } catch (error) {
    record.detail = error instanceof AppError ? error.message : "A cópia falhou por um erro nosso.";
  }
  const old = await listBackups(deps.db);
  const good = old.filter((item) => item.ok);
  // Uma falha não ocupa o lugar de uma cópia boa.
  const kept = record.ok ? [record, ...good].slice(0, KEEP) : [record, ...good].slice(0, KEEP + 1);
  await writeSetting(deps.db, KEY, { items: kept }, userId);
  for (const item of good.filter((row) => !kept.includes(row))) {
    await deps.storage?.deleteObject(`${FOLDER}/${item.id}`).catch(() => undefined);
  }
  if (!record.ok) {
    await alertTeam(deps, {
      title: "A cópia de segurança falhou",
      message: record.detail,
      path: "/admin/seguranca",
      key: `backup:${record.at.slice(0, 10)}`,
      email: true,
    });
  }
  return record;
}

/** A rotina chama de meia em meia hora; a cópia sai uma vez por dia, com nova tentativa se falhar. */
export async function dailyBackup(deps: BackupDeps): Promise<string> {
  const [last] = await listBackups(deps.db);
  if (last) {
    const age = Date.now() - Date.parse(last.at);
    if (age < (last.ok ? DAY - 20 * 60_000 : 4 * 3_600_000)) return `última em ${last.at}`;
  }
  const done = await runBackup(deps);
  return done.ok ? `${done.rows} linhas, ${done.bytes} bytes` : `falhou: ${done.detail}`;
}

export async function getBackups(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.security.admin");
  return { items: await listBackups(db) };
}

export async function backupNow(deps: BackupDeps, account: SessionAccount) {
  requirePlatformPermission(account, "platform.security.admin");
  await runBackup(deps, account.user.id);
  return { items: await listBackups(deps.db) };
}

/** O arquivo sai cifrado: sem a chave da plataforma, ninguém abre. */
export async function downloadBackup(
  deps: BackupDeps,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
): Promise<{ filename: string; body: Buffer }> {
  requirePlatformPermission(account, "platform.security.admin");
  const item = (await listBackups(deps.db)).find((row) => row.id === id && row.ok);
  if (!item || !deps.storage) throw new AppError("NOT_FOUND", "Cópia não encontrada.");
  await recordAudit(deps.db, {
    actorUserId: account.user.id,
    organizationId: null,
    action: "platform.backup_downloaded",
    resourceType: "backup",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return {
    filename: `verasjuris-${item.at.slice(0, 10)}.backup`,
    body: await download(deps.storage, id),
  };
}
