/** Fotos, vídeos e documentos de conversas, anúncios e rede social. Nada tem endereço público fixo. */
import type { SessionAccount } from "@verasjuris/auth";
import {
  chatParticipants,
  chatThreads,
  marketplaceCheckoutAttemptItems,
  marketplaceEngagements,
  marketplaceRequests,
  mediaFiles,
  partnerPayouts,
  socialConnections,
  socialFollows,
  socialPosts,
  socialProfiles,
  socialStories,
  type AppDatabase,
  type MediaRef,
} from "@verasjuris/database";
import { AppError, type PlatformPermissionKey } from "@verasjuris/types";
import {
  detectMimeFromMagicBytes,
  sanitizeOriginalFilename,
  type MalwareScannerProvider,
  type StorageProvider,
} from "@verasjuris/storage";
import { and, eq, gt, gte, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { UploadedFilePayload } from "../documents/upload.js";

export type MediaDeps = {
  db: AppDatabase;
  storage: StorageProvider;
  scanner: MalwareScannerProvider;
};
export type MediaScope = "social" | "thread" | "service" | "product" | "receipt";

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const PER_DAY_BYTES = 300 * 1024 * 1024;

const ascii = (data: Uint8Array, from: number, to: number) =>
  Buffer.from(data.subarray(from, to)).toString("latin1");

/** O tipo vem do conteúdo, nunca do nome: um HTML disfarçado de foto é recusado. */
function realType(data: Uint8Array): string | null {
  if (ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 12) === "WEBP") return "image/webp";
  if (/^GIF8[79]a/.test(ascii(data, 0, 6))) return "image/gif";
  if (ascii(data, 4, 8) === "ftyp") {
    const brand = ascii(data, 8, 12);
    if (/^(M4A |M4B )/.test(brand)) return "audio/mp4";
    if (/^(heic|heix|mif1)/.test(brand)) return null;
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  if (ascii(data, 0, 4) === "OggS") return "audio/ogg";
  if (ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 12) === "WAVE") return "audio/wav";
  if (ascii(data, 0, 3) === "ID3" || (data[0] === 0xff && (data[1]! & 0xe6) === 0xe2)) {
    return "audio/mpeg";
  }
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) {
    return "video/webm";
  }
  const type = detectMimeFromMagicBytes(data);
  return type === "application/zip" ? null : type;
}

export const mediaRef = (row: typeof mediaFiles.$inferSelect): MediaRef => ({
  id: row.id,
  name: row.name,
  mimeType: row.mimeType,
  sizeBytes: row.sizeBytes,
});

export async function saveMedia(
  deps: MediaDeps,
  userId: string,
  file: UploadedFilePayload,
): Promise<MediaRef> {
  const found = realType(file.data);
  // Gravação de voz usa a mesma embalagem do vídeo; o nome do arquivo diz que é só som.
  const mimeType =
    found && /^video\/(webm|mp4)$/.test(found) && /^voz-[\w-]+\.(webm|m4a|mp4)$/.test(file.filename)
      ? found.replace("video", "audio")
      : found;
  if (!mimeType || file.data.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Tipo não aceito. Use foto (JPG, PNG, WEBP), vídeo (MP4, MOV), PDF, Word, Excel ou texto.",
    );
  }
  if (file.data.length > MAX_MEDIA_BYTES) {
    throw new AppError("VALIDATION_ERROR", "O arquivo passa de 25 MB.");
  }
  const [day] = await deps.db
    .select({ total: sql<string>`coalesce(sum(${mediaFiles.sizeBytes}), 0)` })
    .from(mediaFiles)
    .where(
      and(
        eq(mediaFiles.ownerUserId, userId),
        gte(mediaFiles.createdAt, new Date(Date.now() - 86_400_000)),
      ),
    );
  if (Number(day?.total ?? 0) + file.data.length > PER_DAY_BYTES) {
    throw new AppError("RATE_LIMIT", "Você atingiu o limite de envio de hoje.");
  }
  const id = randomUUID();
  const storageKey = `${userId}/${id}`;
  const name = sanitizeOriginalFilename(file.filename).slice(0, 160) || "arquivo";
  const scan = await deps.scanner.scan({ body: file.data, contentType: mimeType, filename: name });
  if (scan.status === "INFECTED") {
    throw new AppError("VALIDATION_ERROR", "O arquivo foi recusado pela verificação de segurança.");
  }
  await deps.storage.putObject({ key: storageKey, body: file.data, contentType: mimeType });
  const [row] = await deps.db
    .insert(mediaFiles)
    .values({
      id,
      ownerUserId: userId,
      scope: "draft",
      storageKey,
      name,
      mimeType,
      sizeBytes: file.data.length,
    })
    .returning();
  return mediaRef(row!);
}

/** Liga os arquivos enviados ao lugar onde serão usados. Só o dono liga, e uma vez só. */
export async function attachMedia(
  db: AppDatabase,
  userId: string,
  ids: string[],
  scope: MediaScope,
  scopeId: string | null,
  kinds?: RegExp,
): Promise<MediaRef[]> {
  if (!ids.length) return [];
  const rows = await db.query.mediaFiles.findMany({
    where: and(inArray(mediaFiles.id, ids), eq(mediaFiles.ownerUserId, userId)),
  });
  const ordered = ids.map((id) => rows.find((row) => row.id === id));
  if (ordered.some((row) => !row || (row.scope !== "draft" && row.scopeId !== scopeId))) {
    throw new AppError("VALIDATION_ERROR", "Um dos arquivos não está disponível. Envie de novo.");
  }
  if (kinds && ordered.some((row) => !kinds.test(row!.mimeType))) {
    throw new AppError("VALIDATION_ERROR", "Este tipo de arquivo não é aceito aqui.");
  }
  await db.update(mediaFiles).set({ scope, scopeId }).where(inArray(mediaFiles.id, ids));
  return ordered.map((row) => mediaRef(row!));
}

export async function deleteMedia(deps: MediaDeps, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const rows = await deps.db.delete(mediaFiles).where(inArray(mediaFiles.id, ids)).returning();
  await Promise.allSettled(rows.map((row) => deps.storage.deleteObject(row.storageKey)));
}

const staffCan = (account: SessionAccount, permission: PlatformPermissionKey) =>
  account.platform?.permissions.includes(permission) === true &&
  (!account.platform.mfaRequired || account.platform.mfaEnabled);

/** A foto segue a regra de quem publicou: perfil, publicação ou story que a pessoa pode ver. */
async function socialVisible(db: AppDatabase, me: string | null, id: string): Promise<boolean> {
  const url = `/api/v1/media/${id}`;
  const friend = (author: SQL) =>
    me
      ? sql`(${author} = ${me} or exists (select 1 from ${socialConnections} c where c.status = 'accepted' and ((c.requester_user_id = ${me} and c.addressee_user_id = ${author}) or (c.addressee_user_id = ${me} and c.requester_user_id = ${author}))))`
      : sql`false`;
  const profile = db
    .select({ one: sql`1` })
    .from(socialProfiles)
    .where(
      and(
        or(eq(socialProfiles.avatarUrl, url), eq(socialProfiles.coverImageUrl, url)),
        or(
          eq(socialProfiles.profileVisibility, "public"),
          and(
            eq(socialProfiles.profileVisibility, "connections"),
            friend(sql`${socialProfiles.userId}`),
          ),
        ),
      ),
    );
  const post = db
    .select({ one: sql`1` })
    .from(socialPosts)
    .where(
      and(
        sql`${socialPosts.attachments} @> ${JSON.stringify([{ id }])}::jsonb`,
        eq(socialPosts.status, "published"),
        isNull(socialPosts.deletedAt),
        or(
          and(
            isNull(socialPosts.groupId),
            or(
              eq(socialPosts.visibility, "public"),
              and(
                eq(socialPosts.visibility, "connections"),
                friend(sql`${socialPosts.authorUserId}`),
              ),
            ),
          ),
          sql`exists (select 1 from social_groups g left join social_group_members m on m.group_id = g.id and m.user_id = ${me} where g.id = ${socialPosts.groupId} and g.removed_at is null and (m.status = 'active' or (g.privacy = 'public' and m.status is distinct from 'banned')))`,
        ),
      ),
    );
  const story = db
    .select({ one: sql`1` })
    .from(socialStories)
    .where(
      and(
        eq(socialStories.mediaId, id),
        gt(socialStories.expiresAt, new Date()),
        or(
          friend(sql`${socialStories.authorUserId}`),
          me
            ? sql`exists (select 1 from ${socialFollows} f where f.follower_user_id = ${me} and f.following_user_id = ${socialStories.authorUserId})`
            : sql`false`,
        ),
      ),
    );
  const found = await Promise.all([profile.limit(1), post.limit(1), story.limit(1)]);
  return found.some((rows) => rows.length > 0);
}

async function mayRead(
  db: AppDatabase,
  account: SessionAccount | null,
  file: typeof mediaFiles.$inferSelect,
): Promise<boolean> {
  // Foto do anúncio aparece na vitrine, inclusive para visitante.
  if (file.scope === "service") return true;
  if (file.scope === "social" && (await socialVisible(db, account?.user.id ?? null, file.id))) {
    return true;
  }
  if (!account) return false;
  if (file.ownerUserId === account.user.id) return true;
  switch (file.scope) {
    case "social":
      return staffCan(account, "platform.social.moderate");
    case "thread": {
      const thread = await db.query.chatThreads.findFirst({
        where: eq(chatThreads.id, file.scopeId!),
      });
      if (thread?.kind === "support" && staffCan(account, "platform.support.read")) return true;
      return Boolean(
        await db.query.chatParticipants.findFirst({
          where: and(
            eq(chatParticipants.threadId, file.scopeId!),
            eq(chatParticipants.userId, account.user.id),
          ),
        }),
      );
    }
    case "product": {
      const [bought] = await db
        .select({ id: marketplaceEngagements.id })
        .from(marketplaceEngagements)
        .innerJoin(
          marketplaceCheckoutAttemptItems,
          eq(marketplaceCheckoutAttemptItems.engagementId, marketplaceEngagements.id),
        )
        .innerJoin(
          marketplaceRequests,
          eq(marketplaceRequests.id, marketplaceEngagements.requestId),
        )
        .where(
          and(
            eq(marketplaceCheckoutAttemptItems.professionalServiceId, file.scopeId!),
            eq(marketplaceRequests.requesterUserId, account.user.id),
            inArray(marketplaceEngagements.status, [
              "active",
              "waiting_client",
              "waiting_provider",
              "delivered",
              "completed",
            ]),
          ),
        )
        .limit(1);
      return Boolean(bought);
    }
    case "receipt": {
      if (staffCan(account, "platform.finance.read")) return true;
      const payout = await db.query.partnerPayouts.findFirst({
        where: eq(partnerPayouts.receiptMediaId, file.id),
      });
      return payout?.partnerUserId === account.user.id;
    }
    default:
      return false;
  }
}

export async function readMedia(deps: MediaDeps, account: SessionAccount | null, id: string) {
  const file = await deps.db.query.mediaFiles.findFirst({ where: eq(mediaFiles.id, id) });
  if (!file || !(await mayRead(deps.db, account, file))) {
    throw new AppError("NOT_FOUND", "Arquivo não encontrado.");
  }
  const { stream } = await deps.storage.getObject(file.storageKey);
  return { file, stream };
}
