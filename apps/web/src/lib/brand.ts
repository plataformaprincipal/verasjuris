import { headers } from "next/headers";
import { cache } from "react";
import type { Brand } from "../components/brand";
import { apiInternalUrl } from "./types";

const OFFICIAL = /(^|\.)verasjuris\.com$|\.vercel\.app$|^localhost$|^[\d.]+$|^$/;

const read = async (path: string, init: RequestInit): Promise<Brand | null> => {
  try {
    const response = await fetch(`${apiInternalUrl()}/v1${path}`, {
      ...init,
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return null;
    const { brand } = (await response.json()) as { brand: Brand | null };
    // A cor entra em CSS: só passa no formato exato.
    return brand && /^#[0-9a-f]{6}$/i.test(brand.color) ? brand : null;
  } catch {
    return null;
  }
};

/** Marca do endereço em que a pessoa está. No site oficial não consulta nada. */
export const hostBrand = cache(async (): Promise<Brand | null> => {
  const list = await headers();
  const host = (list.get("x-forwarded-host") ?? list.get("host") ?? "").replace(/:\d+$/, "");
  if (OFFICIAL.test(host)) return null;
  return read(`/public/brand?host=${encodeURIComponent(host)}`, { next: { revalidate: 60 } });
});

/** Marca da organização ativa, para quem entra pelo endereço oficial. */
export async function organizationBrand(organizationId: string): Promise<Brand | null> {
  const cookie = (await headers()).get("cookie") ?? "";
  return read(`/organizations/${organizationId}/brand`, { headers: { cookie }, cache: "no-store" });
}
