/** OpenID Connect com código e PKCE. A assinatura do provedor é conferida aqui, sem atalho. */
import { createHash, createPublicKey, verify, type JsonWebKeyInput } from "node:crypto";
import type { HubTransport } from "@verasjuris/ai";
import { AppError } from "@verasjuris/types";
import { z } from "zod";

const discoverySchema = z.object({
  issuer: z.string(),
  authorization_endpoint: z.url({ protocol: /^https$/ }),
  token_endpoint: z.url({ protocol: /^https$/ }),
  jwks_uri: z.url({ protocol: /^https$/ }),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});
export type Discovery = z.infer<typeof discoverySchema>;
const claimsSchema = z.object({
  iss: z.string(),
  sub: z.string().min(1).max(255),
  aud: z.union([z.string(), z.array(z.string())]),
  azp: z.string().optional(),
  exp: z.number(),
  nbf: z.number().optional(),
  nonce: z.string(),
  email: z.string().optional(),
  email_verified: z.union([z.boolean(), z.string()]).optional(),
  preferred_username: z.string().optional(),
  name: z.string().optional(),
});
export type IdentityClaims = { subject: string; email: string; name: string };

const refuse = (message: string) => new AppError("AUTHENTICATION_ERROR", message);
const trim = (value: string) => value.replace(/\/+$/, "");
const DISCOVERY_TTL_MS = 600_000;
const known = new WeakMap<HubTransport, Map<string, { at: number; value: Discovery }>>();

async function getJson(transport: HubTransport, url: string): Promise<unknown> {
  const response = await transport({
    method: "GET",
    url,
    headers: { accept: "application/json" },
    timeoutMs: 10_000,
  }).catch(() => null);
  if (response?.status !== 200) {
    throw new AppError("EXTERNAL_SERVICE_ERROR", "O provedor de login da empresa não respondeu.");
  }
  try {
    return JSON.parse(response.body);
  } catch {
    throw new AppError("EXTERNAL_SERVICE_ERROR", "O provedor de login respondeu algo inesperado.");
  }
}

export async function discover(transport: HubTransport, issuer: string): Promise<Discovery> {
  const cache = known.get(transport) ?? new Map();
  known.set(transport, cache);
  const hit = cache.get(issuer);
  if (hit && Date.now() - hit.at < DISCOVERY_TTL_MS) return hit.value;
  const parsed = discoverySchema.safeParse(
    await getJson(transport, `${trim(issuer)}/.well-known/openid-configuration`),
  );
  if (!parsed.success || trim(parsed.data.issuer) !== trim(issuer)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Este endereço não é de um provedor OpenID Connect válido. Copie o emissor (issuer) exato.",
    );
  }
  cache.set(issuer, { at: Date.now(), value: parsed.data });
  return parsed.data;
}

export const challengeOf = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");

export function authorizationUrl(
  discovery: Discovery,
  input: {
    clientId: string;
    redirectUri: string;
    state: string;
    nonce: string;
    verifier: string;
    email: string;
  },
): string {
  const url = new URL(discovery.authorization_endpoint);
  for (const [key, value] of Object.entries({
    response_type: "code",
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: "openid email profile",
    state: input.state,
    nonce: input.nonce,
    code_challenge: challengeOf(input.verifier),
    code_challenge_method: "S256",
    login_hint: input.email,
  })) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw refuse("A resposta do provedor de login não é válida.");
  }
};
const part = (value = "") => parse(Buffer.from(value, "base64url").toString("utf8"));

async function verifiedClaims(
  transport: HubTransport,
  discovery: Discovery,
  token: string,
  clientId: string,
  nonce: string,
) {
  const [head, payload, signature] = token.split(".");
  const { alg, kid } = z
    .object({ alg: z.enum(["RS256", "ES256"]), kid: z.string().optional() })
    .catch(() => {
      throw refuse("O provedor de login usa uma assinatura que não aceitamos. Use RS256 ou ES256.");
    })
    .parse(part(head));
  const { keys } = z
    .object({ keys: z.array(z.record(z.string(), z.unknown())) })
    .parse(await getJson(transport, discovery.jwks_uri));
  const type = alg === "RS256" ? "RSA" : "EC";
  const valid = keys
    .filter((key) => key.kty === type && key.use !== "enc" && (!kid || key.kid === kid))
    .some((key) => {
      try {
        return verify(
          "sha256",
          Buffer.from(`${head}.${payload}`),
          {
            key: createPublicKey({ key: key as JsonWebKeyInput["key"], format: "jwk" }),
            dsaEncoding: "ieee-p1363",
          },
          Buffer.from(signature ?? "", "base64url"),
        );
      } catch {
        return false;
      }
    });
  if (!valid) throw refuse("Não foi possível confirmar a assinatura do provedor de login.");
  const claims = claimsSchema.safeParse(part(payload));
  if (!claims.success) throw refuse("O provedor de login não enviou os dados necessários.");
  const { data } = claims;
  const now = Date.now() / 1_000;
  const audiences = [data.aud].flat();
  if (
    data.iss !== discovery.issuer ||
    !audiences.includes(clientId) ||
    (audiences.length > 1 && data.azp !== clientId) ||
    data.exp < now - 60 ||
    (data.nbf ?? 0) > now + 60 ||
    data.nonce !== nonce
  ) {
    throw refuse("A resposta do provedor de login venceu ou não é deste acesso. Tente de novo.");
  }
  return data;
}

/** Troca o código por identidade. Nada do que o navegador trouxe é usado sem prova. */
export async function exchangeCode(
  transport: HubTransport,
  discovery: Discovery,
  input: {
    clientId: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
    verifier: string;
    nonce: string;
  },
): Promise<IdentityClaims> {
  const methods = discovery.token_endpoint_auth_methods_supported ?? ["client_secret_basic"];
  const post = methods.includes("client_secret_post");
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier,
    ...(post ? { client_id: input.clientId, client_secret: input.clientSecret } : {}),
  });
  const encode = (value: string) => encodeURIComponent(value).replace(/%20/g, "+");
  const response = await transport({
    method: "POST",
    url: discovery.token_endpoint,
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
      ...(post
        ? {}
        : {
            authorization: `Basic ${Buffer.from(`${encode(input.clientId)}:${encode(input.clientSecret)}`).toString("base64")}`,
          }),
    },
    body: form.toString(),
    timeoutMs: 15_000,
  }).catch(() => null);
  if (!response) {
    throw new AppError("EXTERNAL_SERVICE_ERROR", "O provedor de login da empresa não respondeu.");
  }
  const token =
    response.status === 200
      ? z.object({ id_token: z.string() }).safeParse(parse(response.body))
      : null;
  if (!token?.success) {
    throw refuse(
      "O provedor de login recusou este acesso. Confira o ID e o segredo do aplicativo.",
    );
  }
  const claims = await verifiedClaims(
    transport,
    discovery,
    token.data.id_token,
    input.clientId,
    input.nonce,
  );
  const email = (claims.email ?? claims.preferred_username ?? "").trim().toLowerCase();
  if (!z.email().safeParse(email).success) {
    throw refuse("O provedor de login não informou o e-mail. Libere o e-mail no aplicativo.");
  }
  if (claims.email_verified === false || claims.email_verified === "false") {
    throw refuse("O provedor de login diz que este e-mail ainda não foi confirmado.");
  }
  return { subject: claims.sub, email, name: claims.name?.trim() || email.split("@")[0]! };
}
