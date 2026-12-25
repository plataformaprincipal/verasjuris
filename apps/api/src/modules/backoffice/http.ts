/** Chamadas às plataformas ligadas pelo Admin, com o motivo da recusa em português. */
import { createSign } from "node:crypto";
import { HubTransportError, type HubHttpResponse } from "@verasjuris/ai";
import { AppError } from "@verasjuris/types";
import { z } from "zod";
import type { HubContext } from "../integration-hub/context.js";

export type Call = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
};
// biome-ignore lint/suspicious/noExplicitAny: resposta de terceiros, conferida no uso.
export type Json = any;

const refuse = (message: string) => new AppError("VALIDATION_ERROR", message);

/** A resposta de erro pode repetir a chave enviada: ela nunca sai daqui. */
const clean = (text: string, secrets: string[]) =>
  secrets
    .filter((secret) => secret.length >= 6)
    .reduce((out, secret) => out.replaceAll(secret, "***"), text)
    .replace(/\s+/g, " ")
    .slice(0, 240);

function explain(response: HubHttpResponse, name: string, secrets: string[]): AppError {
  let detail = "";
  try {
    const body: Json = JSON.parse(response.body);
    const first = Array.isArray(body) ? body[0] : body;
    const found =
      first?.error?.details?.[0]?.errors?.[0]?.message ??
      first?.error?.message ??
      first?.message ??
      first?.error_description ??
      (typeof first?.error === "string" ? first.error : "");
    detail = clean(String(found ?? ""), secrets);
  } catch {
    detail = "";
  }
  const why =
    response.status === 401 || response.status === 403
      ? `${name} recusou o acesso. Confira a chave e as permissões.`
      : response.status === 404
        ? `${name} não encontrou essa conta ou endereço.`
        : response.status === 429
          ? `${name} pediu para esperar. Tentaremos de novo mais tarde.`
          : `${name} respondeu com erro ${response.status}.`;
  return refuse(detail ? `${why} Resposta: ${detail}` : why);
}

export async function send(
  ctx: HubContext,
  name: string,
  url: string,
  call: Call = {},
  secrets: string[] = [],
): Promise<HubHttpResponse> {
  if (!ctx.liveCalls) {
    throw new AppError("NOT_CONFIGURED", "As chamadas externas estão desligadas neste ambiente.");
  }
  let target = url;
  let headers = { "user-agent": "VerasJuris", ...call.headers };
  for (let hop = 0; ; hop += 1) {
    let response: HubHttpResponse;
    try {
      response = await ctx.transport({
        method: call.method ?? "GET",
        url: target,
        headers,
        body: call.body,
        timeoutMs: call.timeoutMs ?? 30_000,
      });
    } catch (error) {
      if (!(error instanceof HubTransportError)) throw error;
      throw refuse(
        error.reason === "too_large"
          ? `${name} devolveu dados demais de uma vez.`
          : error.reason === "blocked_address"
            ? "Este endereço não é público."
            : `Não foi possível falar com ${name}. Confira o endereço.`,
      );
    }
    const next = response.headers.location;
    if (next && response.status >= 300 && response.status < 400 && hop < 3) {
      if (call.body !== undefined) throw refuse(`${name} mudou de endereço. Atualize o link.`);
      const moved = new URL(next, target);
      // A chave só vai para o servidor que a pessoa indicou.
      if (moved.origin !== new URL(target).origin) headers = { "user-agent": "VerasJuris" };
      target = moved.toString();
      continue;
    }
    if (response.status < 200 || response.status >= 300) throw explain(response, name, secrets);
    return response;
  }
}

export async function sendJson(
  ctx: HubContext,
  name: string,
  url: string,
  call: Call = {},
  secrets: string[] = [],
): Promise<Json> {
  const response = await send(
    ctx,
    name,
    url,
    {
      ...call,
      headers: {
        accept: "application/json",
        ...(call.body ? { "content-type": "application/json" } : {}),
        ...call.headers,
      },
    },
    secrets,
  );
  try {
    return JSON.parse(response.body);
  } catch {
    throw refuse(`${name} não respondeu em JSON. Confira o endereço.`);
  }
}

const accountSchema = z.object({
  client_email: z.email(),
  private_key: z.string().includes("PRIVATE KEY"),
});

/** Troca a conta de serviço do Google por um acesso de uma hora. */
export async function googleToken(ctx: HubContext, raw: string, scope: string): Promise<string> {
  let account: z.infer<typeof accountSchema>;
  try {
    account = accountSchema.parse(JSON.parse(raw));
  } catch {
    throw refuse("O JSON da conta de serviço está incompleto. Cole o arquivo inteiro.");
  }
  const now = Math.floor(Date.now() / 1_000);
  const audience = "https://oauth2.googleapis.com/token";
  const head = [
    { alg: "RS256", typ: "JWT" },
    { iss: account.client_email, scope, aud: audience, iat: now, exp: now + 3_600 },
  ]
    .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
    .join(".");
  let signature: string;
  try {
    signature = createSign("RSA-SHA256").update(head).sign(account.private_key, "base64url");
  } catch {
    throw refuse("A chave da conta de serviço é inválida. Gere outra no Google Cloud.");
  }
  const answer = await sendJson(ctx, "Google", audience, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${head}.${signature}`,
    }).toString(),
  });
  if (typeof answer.access_token !== "string") throw refuse("O Google não liberou o acesso.");
  return answer.access_token;
}
