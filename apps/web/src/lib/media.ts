import { CSRF_HEADER } from "@verasjuris/security/constants";
import type { ApiFailure } from "./types";
import { isApiFailure } from "./integration-hub";

export type Media = { id: string; name: string; mimeType: string; sizeBytes: number };
export const mediaUrl = (id: string) => `/api/v1/media/${id}`;
const PART = 4 * 1024 * 1024;

const send = async (path: string, init: RequestInit) => {
  const response = await fetch(`/api/v1/media${path}`, {
    method: "POST",
    credentials: "include",
    ...init,
    headers: { [CSRF_HEADER]: "1", ...init.headers },
  });
  return (await response.json()) as { media: Media } | ApiFailure;
};

/** Fotos grandes de celular são reduzidas antes de enviar; vídeo e documento vão como estão. */
async function lighter(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1_500_000) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  return blob && blob.size < file.size
    ? new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" })
    : file;
}

export async function uploadMedia(original: File): Promise<{ media: Media } | ApiFailure> {
  try {
    const file = await lighter(original);
    if (file.size > 25 * 1024 * 1024) {
      return { error: { code: "VALIDATION_ERROR", message: `${file.name} passa de 25 MB.` } };
    }
    if (file.size <= PART) {
      const form = new FormData();
      form.append("file", file, file.name);
      return await send("", { body: form });
    }
    const uploadId = crypto.randomUUID();
    const parts = Math.ceil(file.size / PART);
    for (let i = 0; i < parts; i += 1) {
      const form = new FormData();
      form.append("file", file.slice(i * PART, (i + 1) * PART), "parte");
      const res = await send(`/parts/${uploadId}/${i}`, { body: form });
      if (isApiFailure(res)) return res;
    }
    return await send("", {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ uploadId, parts, filename: file.name }),
    });
  } catch {
    return { error: { code: "NETWORK_ERROR", message: "Não foi possível enviar o arquivo." } };
  }
}
