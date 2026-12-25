/** Marca no ar de cada organização. Usada em toda página e todo e-mail, por isso fica em memória. */
import { whiteLabelConfigs, type AppDatabase } from "@verasjuris/database";
import { eq } from "drizzle-orm";
import { EntitlementService } from "../finance/entitlement-service.js";

export type LiveBrand = {
  organizationId: string;
  name: string;
  color: string;
  hasLogo: boolean;
  /** Muda junto com a logo, para o navegador não mostrar a antiga. */
  version: number;
  supportEmail: string | null;
  origin: string | null;
};
type Entry = { at: number; value: unknown };

const TTL_MS = 60_000;
const caches = new WeakMap<AppDatabase, Map<string, Entry>>();

export const forgetBrands = (db: AppDatabase) => caches.delete(db);

async function cached<T>(db: AppDatabase, key: string, load: () => Promise<T>): Promise<T> {
  const cache = caches.get(db) ?? new Map<string, Entry>();
  caches.set(db, cache);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const value = await load();
  // O host vem de fora: sem teto, nomes inventados encheriam a memória.
  if (cache.size > 1_000) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function live(
  db: AppDatabase,
  row: typeof whiteLabelConfigs.$inferSelect | undefined,
): Promise<LiveBrand | null> {
  if (!row?.enabled || !row.brandName || !row.primaryColor) return null;
  const check = await new EntitlementService(db).checkFeature({
    organizationId: row.organizationId,
    featureKey: "white_label",
  });
  if (!check.allowed) return null;
  return {
    organizationId: row.organizationId,
    name: row.brandName,
    color: row.primaryColor,
    hasLogo: Boolean(row.logoData),
    version: row.updatedAt.getTime(),
    supportEmail: row.supportEmail,
    origin: row.domainVerificationStatus === "active" ? `https://${row.customDomain}` : null,
  };
}

export const brandOf = (db: AppDatabase, organizationId: string): Promise<LiveBrand | null> =>
  cached(db, `org:${organizationId}`, async () =>
    live(
      db,
      await db.query.whiteLabelConfigs.findFirst({
        where: eq(whiteLabelConfigs.organizationId, organizationId),
      }),
    ),
  );

const domainRow = (db: AppDatabase, host: string) =>
  db.query.whiteLabelConfigs.findFirst({ where: eq(whiteLabelConfigs.customDomain, host) });

export const brandAt = (db: AppDatabase, host: string): Promise<LiveBrand | null> =>
  cached(db, `host:${host}`, async () => {
    const row = await domainRow(db, host);
    return row?.domainVerificationStatus === "active" ? live(db, row) : null;
  });

/**
 * Endereço de cliente já provado e no ar. Vale mesmo com a mensalidade vencida: a pessoa
 * perde a marca, não o acesso ao trabalho dela.
 */
export async function isCustomerOrigin(db: AppDatabase, origin: string): Promise<boolean> {
  if (!URL.canParse(origin)) return false;
  const { protocol, host } = new URL(origin);
  if (protocol !== "https:") return false;
  return cached(
    db,
    `origin:${host}`,
    async () => (await domainRow(db, host))?.domainVerificationStatus === "active",
  );
}

export async function emailBrand(
  db: AppDatabase,
  organizationId: string | null | undefined,
  link: string | undefined,
): Promise<LiveBrand | null> {
  if (organizationId) return brandOf(db, organizationId);
  if (!link || !URL.canParse(link)) return null;
  const host = new URL(link).host;
  return host.includes(".") ? brandAt(db, host) : null;
}
