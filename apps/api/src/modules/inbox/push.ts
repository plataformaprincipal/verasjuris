/** Avisos no aparelho (Web Push). Sem texto sigiloso: o aviso diz que há algo, não o conteúdo. */
import { notifications, pushSubscriptions, type AppDatabase } from "@verasjuris/database";
import type { SecretReferenceCodec } from "@verasjuris/security";
import { AppError } from "@verasjuris/types";
import { and, asc, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { readSetting, writeSetting } from "../platform-admin/settings.js";
import { noticeHref } from "./notices.js";

const KEY = "push_keys";
/** Só os serviços dos navegadores: o endereço vem do aparelho e não pode apontar para outro lugar. */
const HOSTS =
  /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const MAX_DEVICES = 10;

type Sender = (
  device: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  vapid: { subject: string; publicKey: string; privateKey: string },
) => Promise<void>;
type Config = { secrets: SecretReferenceCodec; subject: string; send?: Sender };
const configs = new WeakMap<AppDatabase, Config>();

/** Ligado uma vez, quando a API sobe. Sem isso, nada é enviado. */
export const configurePush = (db: AppDatabase, config: Config) => void configs.set(db, config);

const realSend: Sender = async (device, payload, vapid) => {
  await sendNotification(device, payload, {
    vapidDetails: vapid,
    TTL: 3_600,
    timeout: 4_000,
  });
};

async function keys(db: AppDatabase, config: Config) {
  const saved = (await readSetting(db, KEY))?.value as
    | { publicKey?: string; privateRef?: string }
    | undefined;
  if (saved?.publicKey && saved.privateRef) {
    return {
      publicKey: saved.publicKey,
      privateKey: await config.secrets.decryptFromReference(saved.privateRef),
    };
  }
  const pair = generateVAPIDKeys();
  await writeSetting(
    db,
    KEY,
    {
      publicKey: pair.publicKey,
      privateRef: await config.secrets.encryptToReference(pair.privateKey),
    },
    null,
  );
  return pair;
}

export async function publicKey(db: AppDatabase): Promise<{ key: string | null }> {
  const config = configs.get(db);
  return { key: config ? (await keys(db, config)).publicKey : null };
}

export async function subscribe(
  db: AppDatabase,
  userId: string,
  input: { endpoint: string; p256dh: string; auth: string },
) {
  const url = new URL(input.endpoint);
  if (url.protocol !== "https:" || !HOSTS.test(url.hostname)) {
    throw new AppError("VALIDATION_ERROR", "Este navegador não é aceito para avisos.");
  }
  // O aparelho é de quem está usando agora: trocar de conta troca o dono.
  await db
    .insert(pushSubscriptions)
    .values({ userId, ...input })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: input.p256dh, auth: input.auth },
    });
  const extra = await db.query.pushSubscriptions.findMany({
    where: eq(pushSubscriptions.userId, userId),
    orderBy: desc(pushSubscriptions.createdAt),
    offset: MAX_DEVICES,
    limit: 50,
  });
  if (extra.length) {
    await db.delete(pushSubscriptions).where(
      inArray(
        pushSubscriptions.id,
        extra.map((row) => row.id),
      ),
    );
  }
  return { on: true };
}

export async function unsubscribe(db: AppDatabase, userId: string, endpoint: string) {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
  return { on: false };
}

/** Nunca derruba quem chamou: aviso no aparelho é um extra do aviso na tela. */
export async function push(
  db: AppDatabase,
  userId: string,
  notice: { title: string; body: string; href: string; tag?: string },
): Promise<number> {
  const config = configs.get(db);
  if (!config) return 0;
  try {
    const devices = await db.query.pushSubscriptions.findMany({
      where: eq(pushSubscriptions.userId, userId),
    });
    if (devices.length === 0) return 0;
    const pair = await keys(db, config);
    const results = await Promise.allSettled(
      devices.map((device) =>
        (config.send ?? realSend)(
          {
            endpoint: device.endpoint,
            keys: { p256dh: device.p256dh, auth: device.auth },
          },
          JSON.stringify(notice),
          { subject: config.subject, ...pair },
        ),
      ),
    );
    const gone = devices.filter((_, i) => {
      const result = results[i]!;
      return (
        result.status === "rejected" &&
        [404, 410].includes((result.reason as { statusCode?: number }).statusCode ?? 0)
      );
    });
    if (gone.length) {
      await db.delete(pushSubscriptions).where(
        inArray(
          pushSubscriptions.id,
          gone.map((row) => row.id),
        ),
      );
    }
    return results.filter((result) => result.status === "fulfilled").length;
  } catch (error) {
    console.error("aviso no aparelho falhou", error);
    return 0;
  }
}

/** Rotina: leva ao aparelho os avisos criados por outras partes do sistema. */
export async function pushPending(db: AppDatabase): Promise<number> {
  const rows = await db.query.notifications.findMany({
    where: and(
      isNull(notifications.pushedAt),
      isNull(notifications.readAt),
      gt(notifications.createdAt, new Date(Date.now() - 2 * 3_600_000)),
    ),
    orderBy: asc(notifications.createdAt),
    limit: 200,
  });
  if (rows.length === 0) return 0;
  // Marca antes de enviar: melhor perder um aviso no aparelho do que repetir.
  await db
    .update(notifications)
    .set({ pushedAt: new Date() })
    .where(
      inArray(
        notifications.id,
        rows.map((row) => row.id),
      ),
    );
  let sent = 0;
  for (const row of rows) {
    sent += await push(db, row.userId, {
      title: row.title,
      body: row.message.slice(0, 180),
      href: noticeHref(row.resourceType, row.resourceId) ?? "/app/avisos",
      tag: row.id,
    });
  }
  return sent;
}
