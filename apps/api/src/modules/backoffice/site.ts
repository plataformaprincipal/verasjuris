/** Dados da empresa, textos da página inicial, redes e códigos de medição. */
import type { SessionAccount } from "@verasjuris/auth";
import type { AppDatabase } from "@verasjuris/database";
import { siteSettingsSchema, type SiteSettings } from "@verasjuris/validation";
import type { RequestMeta } from "../auth/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";
import { audit } from "./service.js";

export async function publicSite(db: AppDatabase): Promise<SiteSettings> {
  const saved = await readSetting(db, "site");
  const parsed = siteSettingsSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : siteSettingsSchema.parse({});
}

export async function getSite(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.backoffice.manage");
  return { site: await publicSite(db) };
}

export async function saveSite(
  db: AppDatabase,
  account: SessionAccount,
  input: SiteSettings,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.backoffice.manage");
  const before = await publicSite(db);
  await writeSetting(db, "site", input, account.user.id);
  await audit(db, account, meta, "site_updated", "site", before, input);
  return { site: input };
}
