import { CSRF_HEADER } from "@verasjuris/security/constants";

/** Encerra a sessão e esquece o espaço de trabalho escolhido neste aparelho. */
export async function logout(): Promise<void> {
  const headers = { [CSRF_HEADER]: "1" };
  await fetch("/api/v1/auth/logout", { method: "POST", headers });
  await fetch("/session/organizacao", { method: "DELETE", headers });
  window.location.assign("/");
}
