import { createHash } from "node:crypto";
import type { AppDatabase } from "@verasjuris/database";
import { sql } from "drizzle-orm";

export const VAULT_SECRET_NAME = "verasjuris_app_encryption_key";

/**
 * Chave de cifra em duas partes: a variável de ambiente e um segredo do cofre do
 * banco (Supabase Vault). Uma sem a outra não decifra nada.
 *
 * Com APP_ENCRYPTION_KEY_SOURCE=env+vault, falhar ao ler o cofre deixa a chave
 * ausente: nada é gravado com uma chave mais fraca.
 */
export async function resolveAppEncryptionKey(
  db: AppDatabase,
  env: NodeJS.ProcessEnv,
  onError: (message: string) => void = () => {},
): Promise<string | null> {
  const fromEnv = env.APP_ENCRYPTION_KEY?.trim() || null;
  if (env.APP_ENCRYPTION_KEY_SOURCE?.trim() !== "env+vault") return fromEnv;
  if (!fromEnv) return null;
  try {
    const result = await db.execute(
      sql`select decrypted_secret from vault.decrypted_secrets where name = ${VAULT_SECRET_NAME} limit 1`,
    );
    const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as Array<{
      decrypted_secret?: string | null;
    }>;
    const secret = rows[0]?.decrypted_secret?.trim();
    if (!secret || secret.length < 32) throw new Error("ausente");
    return createHash("sha256").update(`${fromEnv}:${secret}`, "utf8").digest("hex");
  } catch {
    onError("Segredo de cifra do cofre indisponível: credenciais não serão gravadas nem lidas.");
    return null;
  }
}
