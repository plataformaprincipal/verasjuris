/**
 * Volta uma cópia de segurança para um banco NOVO e vazio, já com as migrações aplicadas.
 * Uso: RESTORE_DATABASE_URL=... APP_ENCRYPTION_KEY=... npx tsx scripts/restore-backup.ts arquivo.backup
 */
import { readFileSync } from "node:fs";
import { createDatabase } from "@verasjuris/database";
import { openDump, restoreDump } from "../src/modules/backup/service.js";

const [file] = process.argv.slice(2);
const url = process.env.RESTORE_DATABASE_URL;
if (!file || !url) throw new Error("Informe o arquivo e RESTORE_DATABASE_URL.");
const { db, close } = createDatabase(url, 1);
const dump = await openDump(readFileSync(file), process.env.APP_ENCRYPTION_KEY);
console.log(`Cópia de ${dump.at}: ${await restoreDump(db, dump)} registros restaurados.`);
await close();
