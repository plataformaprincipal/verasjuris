import { platformSettings, type AppDatabase } from "@verasjuris/database";
import { commercialSettingsSchema, type CommercialSettings } from "@verasjuris/validation";
import { eq } from "drizzle-orm";

export async function readSetting(db: AppDatabase, key: string) {
  const row = await db.query.platformSettings.findFirst({ where: eq(platformSettings.key, key) });
  return row ? { value: row.value, updatedAt: row.updatedAt } : null;
}

export async function writeSetting(
  db: AppDatabase,
  key: string,
  value: Record<string, unknown>,
  userId: string | null,
): Promise<void> {
  const row = { value, updatedByUserId: userId, updatedAt: new Date() };
  await db
    .insert(platformSettings)
    .values({ key, ...row })
    .onConflictDoUpdate({ target: platformSettings.key, set: row });
}

export async function commercialSettings(db: AppDatabase): Promise<CommercialSettings> {
  const saved = await readSetting(db, "commercial");
  const parsed = commercialSettingsSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : commercialSettingsSchema.parse({});
}
