import type { SiteSettings } from "@verasjuris/validation";
import { cache } from "react";
import { COMPANY } from "./legal/company";
import { apiInternalUrl } from "./types";

/** Textos e dados editados no Admin. Fora do ar, o site segue com os textos de fábrica. */
export const getSite = cache(async (): Promise<SiteSettings | null> => {
  try {
    const response = await fetch(`${apiInternalUrl()}/v1/public/site`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3_000),
    });
    return response.ok ? ((await response.json()) as SiteSettings) : null;
  } catch {
    return null;
  }
});

/** Dados da empresa: o que foi preenchido no Admin vale mais que o de fábrica. */
export async function getCompany() {
  const saved = (await getSite())?.company;
  const pick = (key: keyof typeof COMPANY) => saved?.[key] || COMPANY[key];
  const supportEmail = pick("supportEmail");
  return {
    legalName: pick("legalName"),
    cnpj: pick("cnpj"),
    dpoName: pick("dpoName"),
    forum: pick("forum"),
    phone: saved?.phone ?? "",
    supportEmail,
    privacyEmail: pick("privacyEmail") || supportEmail,
  };
}
