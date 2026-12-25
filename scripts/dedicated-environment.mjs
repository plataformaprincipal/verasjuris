#!/usr/bin/env node
/**
 * Prepara e confere uma instalação dedicada. Não contrata nada e não acessa o banco principal.
 *
 *   node scripts/dedicated-environment.mjs novo https://sistema.cliente.com.br https://api.cliente.com.br > cliente.env
 *   node scripts/dedicated-environment.mjs conferir https://sistema.cliente.com.br
 */
import { randomBytes } from "node:crypto";

const [action, web, api] = process.argv.slice(2);
const origin = (value) => {
  const url = URL.canParse(value ?? "") ? new URL(value) : null;
  if (url?.protocol !== "https:") {
    console.error(`Endereço https inválido: ${value ?? "(vazio)"}`);
    process.exit(1);
  }
  return url.origin;
};
const secret = () => randomBytes(32).toString("base64url");

if (action === "novo") {
  // Chaves só desta instalação: um vazamento não atravessa para outro cliente.
  console.log(`# API: projeto apps/api. Guarde este arquivo em um cofre de senhas.
NODE_ENV=production
WEB_ORIGIN=${origin(web)}
DATABASE_URL=
DIRECT_URL=
APP_ENCRYPTION_KEY=${secret()}
CRON_SECRET=${secret()}
DOCUMENT_DOWNLOAD_TOKEN_SECRET=${secret()}
STORAGE_PROVIDER=supabase
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_STORAGE_BUCKET=
EMAIL_PROVIDER=resend
RESEND_API_KEY=
RESEND_FROM_EMAIL=
FEATURE_AI=1
AI_PROVIDER=openai
OPENAI_API_KEY=
FEATURE_EXTERNAL_INTEGRATIONS=1
PAYMENT_PROVIDER=not_configured
BILLING_PROVIDER=not_configured

# Site: projeto apps/web.
# API_INTERNAL_URL=${origin(api)}
# NEXT_PUBLIC_APP_URL=${origin(web)}`);
} else if (action === "conferir") {
  const base = origin(web);
  let failed = false;
  for (const [label, path, valid] of [
    ["Site no ar", "/entrar", (text) => text.includes("<html")],
    ["Site fala com a API", "/api/v1/public/status", (text) => text.trimStart().startsWith("{")],
    ["Banco migrado e com catálogo", "/api/v1/store", (text) => text.includes('"products"')],
  ]) {
    const result = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(30_000) })
      .then(async (response) => response.ok && valid(await response.text()))
      .catch(() => false);
    failed ||= !result;
    console.log(`${result ? "ok   " : "FALHA"} ${label}`);
  }
  process.exit(failed ? 1 : 0);
} else {
  console.error("Use: novo <site> <api> | conferir <site>");
  process.exit(1);
}
