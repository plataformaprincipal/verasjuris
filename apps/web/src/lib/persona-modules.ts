import { SESSION_COOKIE } from "@verasjuris/security/constants";
import {
  HIDDEN_BY_PERSONA,
  type OnboardingPersona,
  type PersonaModules,
} from "@verasjuris/validation";
import { cookies } from "next/headers";
import { cache } from "react";
import { apiInternalUrl } from "./types";

/** Telas fora do menu deste tipo de ambiente. Se a API falhar, vale o padrão do código. */
export const hiddenModules = cache(async (persona: string): Promise<string[]> => {
  const key = persona as OnboardingPersona;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const response = await fetch(`${apiInternalUrl()}/v1/me/modules`, {
    headers: { cookie: `${SESSION_COOKIE}=${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(4_000),
  }).catch(() => null);
  const saved = response?.ok ? ((await response.json()) as PersonaModules).hidden : null;
  return (saved ?? HIDDEN_BY_PERSONA)[key] ?? [];
});
