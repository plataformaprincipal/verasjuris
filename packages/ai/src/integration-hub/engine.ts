import { gunzipSync } from "node:zlib";
import {
  AppError,
  type FieldIssue,
  type IntegrationAuthConfig,
  type IntegrationOperation,
  type IntegrationOperationParam,
} from "@verasjuris/types";
import { createHash, randomUUID } from "node:crypto";
import { XMLParser } from "fast-xml-parser";
import { connectionBaseUrl } from "./connections.js";
import {
  assertSafeHubUrl,
  HubTransportError,
  secureHubTransport,
  type HubHttpRequest,
  type HubHttpResponse,
  type HubTransport,
} from "./transport.js";

/**
 * Motor declarativo da Central de Integrações: monta a requisição a partir da
 * definição do conector, executa uma vez e interpreta a resposta. Sem repetição
 * automática e sem execução em segundo plano.
 */

export type HubCredentials = Record<string, string>;
export type HubParams = Record<string, unknown>;

export type HubCall = {
  /** Assinatura XMLDSig, para sistemas que exigem mensagem assinada (eSocial). */
  signXml?: (xml: string, certificate: { pfxBase64: string; password: string }) => string;
  baseUrl: string;
  auth: IntegrationAuthConfig;
  operation: IntegrationOperation;
  /** Já validados por `validateHubParams`. */
  params: HubParams;
  credentials: HubCredentials;
  timeoutMs: number;
  /** Alguns provedores trocam o refresh token a cada uso; o novo precisa ser guardado. */
  onRefreshToken?: (token: string) => Promise<void>;
};

export type HubOutcome = {
  status: "succeeded" | "failed" | "uncertain";
  httpStatus: number | null;
  /** Mensagem segura para o usuário; nunca contém URL ou credencial. */
  message: string | null;
  errorCode: string | null;
  output: Record<string, unknown> | null;
  data: unknown;
};

const TOKEN = /\{\{\s*(param|cred)\.([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;
const ONLY_TOKEN = /^\{\{\s*(param|cred)\.([A-Za-z][A-Za-z0-9_]*)\s*\}\}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Scope = { param: HubParams; cred: HubCredentials };

function scalar(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const SECTION = /\{\{#param\.([A-Za-z][A-Za-z0-9_]*)\}\}([\s\S]*?)\{\{\/param\.\1\}\}/g;

const EACH = /\{\{#each param\.([A-Za-z][A-Za-z0-9_]*)\}\}([\s\S]*?)\{\{\/each\}\}/g;
const ITEM_SECTION = /\{\{#item\.([A-Za-z][A-Za-z0-9_]*)\}\}([\s\S]*?)\{\{\/item\.\1\}\}/g;
const ITEM = /\{\{\s*item\.([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

/** Repete o trecho para cada item da lista; `{{item.x}}` lê o campo do item. */
function expandLists(template: string, scope: Scope, encode: (value: string) => string): string {
  const parts: string[] = [];
  let last = 0;
  for (const match of template.matchAll(EACH)) {
    parts.push(fill(template.slice(last, match.index), scope, encode));
    const list = scope.param[match[1]!];
    // Trechos externos à lista (ex.: tipo do anexo) são resolvidos antes dos itens.
    const inner = match[2]!;
    for (const raw of Array.isArray(list) ? list : []) {
      const item = (raw ?? {}) as Record<string, unknown>;
      const visible = inner.replace(ITEM_SECTION, (_m, key: string, block: string) =>
        scalar(item[key]) === "" ? "" : block,
      );
      parts.push(
        visible
          .split(ITEM)
          .map((piece, index) =>
            index % 2 === 0 ? fill(piece, scope, encode) : encode(scalar(item[piece])),
          )
          .join(""),
      );
    }
    last = match.index + match[0].length;
  }
  parts.push(fill(template.slice(last), scope, encode));
  return parts.join("");
}

/** `{{#param.x}}…{{/param.x}}` só entra na mensagem quando x foi informado. */
function fill(template: string, scope: Scope, encode: (value: string) => string): string {
  const visible = template.replace(SECTION, (_match, key: string, inner: string) =>
    scalar(scope.param[key]) === "" ? "" : inner,
  );
  return visible.replace(TOKEN, (_match, kind: "param" | "cred", key: string) =>
    encode(scalar(scope[kind][key])),
  );
}

/** Modelo opcional cujo único conteúdo variável está vazio é omitido da requisição. */
function fillOrOmit(template: string, scope: Scope): string | undefined {
  const refs = [...template.matchAll(TOKEN)];
  const empty = refs.some((ref) => scalar(scope[ref[1] as "param" | "cred"][ref[2]!]) === "");
  return empty ? undefined : fill(template, scope, (v) => v);
}

function fillJson(node: unknown, scope: Scope): unknown {
  if (typeof node === "string") {
    const only = ONLY_TOKEN.exec(node);
    if (only) return scope[only[1] as "param" | "cred"][only[2]!];
    return fill(node, scope, (v) => v);
  }
  if (Array.isArray(node)) {
    return node.map((item) => fillJson(item, scope)).filter((item) => item !== undefined);
  }
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      const filled = fillJson(value, scope);
      if (filled !== undefined) out[key] = filled;
    }
    return out;
  }
  return node;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function assertHeader(name: string, value: string): void {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: bloqueia injeção de cabeçalho.
  if (!/^[A-Za-z0-9_-]+$/.test(name) || /[\u0000-\u0008\u000a-\u001f\u007f]/.test(value)) {
    throw new AppError("VALIDATION_ERROR", "A integração tem um cabeçalho inválido.");
  }
}

function checkParam(def: IntegrationOperationParam, raw: unknown): unknown {
  if (raw === undefined || raw === null || raw === "") return undefined;
  switch (def.type) {
    case "number": {
      const value = typeof raw === "number" ? raw : Number(scalar(raw).replace(",", "."));
      if (!Number.isFinite(value)) throw new Error("Informe um número.");
      return value;
    }
    case "boolean":
      if (raw === true || raw === "true") return true;
      if (raw === false || raw === "false") return false;
      throw new Error("Informe sim ou não.");
    case "documents":
      if (!Array.isArray(raw)) throw new Error("Informe uma lista de documentos.");
      return raw.length > 0 ? raw : undefined;
    case "json":
      if (typeof raw === "object") return raw;
      try {
        return JSON.parse(scalar(raw)) as unknown;
      } catch {
        throw new Error("Informe um JSON válido.");
      }
    default: {
      if (typeof raw === "object") throw new Error("Valor inválido.");
      const value = scalar(raw).trim();
      if (def.type === "date" && !DATE.test(value)) throw new Error("Informe a data (AAAA-MM-DD).");
      if (def.type === "string" && value.length > 20_000)
        throw new Error("O valor é longo demais.");
      if (def.options?.length && !def.options.includes(value)) throw new Error("Opção inválida.");
      if (def.pattern && !new RegExp(`^(?:${def.pattern})$`).test(value)) {
        throw new Error(def.help ?? "Formato inválido.");
      }
      return value;
    }
  }
}

export function validateHubParams(operation: IntegrationOperation, input: HubParams): HubParams {
  const issues: FieldIssue[] = [];
  const out: HubParams = {};
  const known = new Set(operation.params.map((p) => p.key));
  for (const key of Object.keys(input)) {
    if (!known.has(key)) issues.push({ path: key, message: "Campo desconhecido." });
  }
  for (const def of operation.params) {
    try {
      const value = checkParam(def, input[def.key] ?? def.default);
      if (value !== undefined) out[def.key] = value;
      else if (def.required) issues.push({ path: def.key, message: `Informe ${def.label}.` });
    } catch (error) {
      issues.push({ path: def.key, message: `${def.label}: ${(error as Error).message}` });
    }
  }
  if (issues.length > 0) {
    throw new AppError("VALIDATION_ERROR", issues[0]!.message, issues);
  }
  return out;
}

/** AAAAMMDDHHMMSS no horário de Brasília, formato de data-hora do MNI. */
function brasiliaTimestamp(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "medium",
  })
    .format(now)
    .replace(/\D/g, "");
}

/** Projudi/TJPR: a senha do dia é o MD5 do código seguido da data (AAAAMMDD, Brasília). */
function withDailyPassword(credentials: HubCredentials): HubCredentials {
  if (!credentials.senha) return credentials;
  const day = brasiliaTimestamp().slice(0, 8);
  return {
    ...credentials,
    senha_diaria: createHash("md5").update(`${credentials.senha}${day}`).digest("hex"),
  };
}

export function buildHubRequest(call: HubCall): HubHttpRequest {
  const scope: Scope = {
    param: { sys_timestamp: brasiliaTimestamp(), ...call.params },
    cred: withDailyPassword(call.credentials),
  };
  const base = assertSafeHubUrl(call.baseUrl);
  const path = fill(call.operation.path, scope, encodeURIComponent);
  if (path.split("/").some((part) => /^(?:\.|%2e){1,2}$/i.test(part))) {
    throw new AppError("VALIDATION_ERROR", "O valor informado não pode ser usado no endereço.");
  }
  const url = new URL(`${base.origin}${base.pathname.replace(/\/$/, "")}${path}`);
  if (url.origin !== base.origin) {
    throw new AppError("VALIDATION_ERROR", "A operação sai do endereço base da integração.");
  }
  // eproc identifica o serviço na query do próprio endereço (`?srv=intercomunicacao2.2`).
  for (const [key, value] of base.searchParams) {
    if (key.toLowerCase() !== "wsdl") url.searchParams.set(key, value);
  }
  for (const source of [call.operation.query, call.auth.query]) {
    for (const [key, template] of Object.entries(source ?? {})) {
      const value = fillOrOmit(template, scope);
      if (value !== undefined) url.searchParams.set(key, value);
    }
  }

  const headers: Record<string, string> = {
    accept: call.operation.response.format === "json" ? "application/json" : "*/*",
    "user-agent": "VerasJuris/1.0 (+https://verasjuris.com)",
  };
  for (const source of [call.operation.headers, call.auth.headers]) {
    for (const [key, template] of Object.entries(source ?? {})) {
      const value = fillOrOmit(template, scope);
      if (value === undefined) continue;
      assertHeader(key, value);
      headers[key.toLowerCase()] = value;
    }
  }
  if (call.auth.type === "basic") {
    const pair = `${call.credentials.username ?? ""}:${call.credentials.password ?? ""}`;
    headers.authorization = `Basic ${Buffer.from(pair).toString("base64")}`;
  }

  let body: string | Buffer | undefined;
  if (call.operation.bodyType === "json" || call.operation.bodyType === "graphql") {
    body = JSON.stringify(fillJson(call.operation.body ?? {}, scope));
    headers["content-type"] ??= "application/json";
  } else if (call.operation.bodyType === "form") {
    const form = new URLSearchParams();
    const filled = fillJson(call.operation.body ?? {}, scope) as Record<string, unknown>;
    for (const [key, value] of Object.entries(filled)) form.set(key, scalar(value));
    body = form.toString();
    headers["content-type"] ??= "application/x-www-form-urlencoded";
  } else if (call.operation.bodyType === "xml") {
    body = expandLists(String(call.operation.body ?? ""), scope, escapeXml);
    if (call.operation.signElement) {
      const name = call.operation.signElement;
      const { pfx_base64: pfxBase64 = "", pfx_password: password = "" } = call.credentials;
      const sign = call.signXml;
      if (!pfxBase64 || !sign) {
        throw new AppError("VALIDATION_ERROR", "Escolha o certificado digital.");
      }
      body = body.replace(new RegExp(`<${name}[ >][\\s\\S]*</${name}>`), (xml) =>
        sign(xml, { pfxBase64, password }),
      );
    }
    headers["content-type"] ??= "text/xml; charset=utf-8";
  } else if (call.operation.bodyType === "binary") {
    const key = String(call.operation.body ?? "");
    body = Buffer.from(scalar(call.params[key]), "base64");
    headers["content-type"] = scalar(call.params[`${key}_mime`]) || "application/octet-stream";
  } else if (call.operation.bodyType === "multipart") {
    const boundary = `verasjuris-${randomUUID()}`;
    body = multipart((call.operation.body ?? {}) as Record<string, unknown>, scope, boundary);
    headers["content-type"] = `multipart/form-data; boundary=${boundary}`;
  }

  return {
    method: call.operation.method,
    url: url.toString(),
    headers,
    ...(body === undefined ? {} : { body }),
    timeoutMs: call.timeoutMs,
    ...certificateOf(call.auth, call.credentials),
  };
}

function multipart(fields: Record<string, unknown>, scope: Scope, boundary: string): Buffer {
  const chunks: Buffer[] = [];
  const part = (headers: string, content: Buffer) =>
    chunks.push(Buffer.from(`--${boundary}\r\n${headers}\r\n\r\n`), content, Buffer.from("\r\n"));
  for (const [name, value] of Object.entries(fields)) {
    const file = (value as { file?: unknown } | null)?.file;
    if (typeof file === "string") {
      const filename = scalar(scope.param[`${file}_name`]).replace(/["\r\n\\]/g, "_") || "arquivo";
      const mime = scalar(scope.param[`${file}_mime`]).replace(/[^\w./+-]/g, "");
      part(
        `Content-Disposition: form-data; name="${name}"; filename="${filename}"\r\n` +
          `Content-Type: ${mime || "application/octet-stream"}`,
        Buffer.from(scalar(scope.param[file]), "base64"),
      );
      continue;
    }
    const json = typeof value === "object";
    const text = json ? JSON.stringify(fillJson(value, scope)) : scalar(fillJson(value, scope));
    part(
      `Content-Disposition: form-data; name="${name}"${json ? "\r\nContent-Type: application/json" : ""}`,
      Buffer.from(text),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(chunks);
}

function certificateOf(auth: IntegrationAuthConfig, credentials: HubCredentials) {
  if (!auth.clientCertificate || !credentials.pfx_base64) return {};
  return {
    clientCertificate: {
      pfx: Buffer.from(credentials.pfx_base64, "base64"),
      passphrase: credentials.pfx_password ?? "",
    },
  };
}

export function readPath(data: unknown, path: string): unknown {
  let node: unknown = data;
  for (const part of path.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/** Primeira ocorrência da tag pelo nome local, em largura. */
function findTag(data: unknown, tag: string): unknown {
  const queue: unknown[] = [data];
  while (queue.length > 0) {
    const node = queue.shift();
    if (!node || typeof node !== "object") continue;
    if (!Array.isArray(node) && Object.hasOwn(node, tag)) {
      return (node as Record<string, unknown>)[tag];
    }
    queue.push(...Object.values(node));
  }
  return undefined;
}

const xmlParser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
});

/** Respostas MTOM/XOP trazem o envelope dentro de um multipart. */
function extractXml(body: string): string {
  if (!body.startsWith("--")) return body;
  const start = body.search(/<(?:\?xml|[A-Za-z0-9_-]+:Envelope)/);
  const end = body.search(/<\/[A-Za-z0-9_-]+:Envelope>/);
  if (start < 0 || end < 0) return body;
  return body.slice(start, body.indexOf(">", end) + 1);
}

function failure(errorCode: string, message: string, httpStatus: number | null): HubOutcome {
  return { status: "failed", httpStatus, message, errorCode, output: null, data: null };
}

export function interpretHubResponse(
  operation: IntegrationOperation,
  response: HubHttpResponse,
): HubOutcome {
  const { status } = response;
  if (status >= 300 && status < 400) {
    return failure(
      "REDIRECT",
      "O sistema externo redirecionou a chamada. Revise o endereço.",
      status,
    );
  }
  if (status === 401 || status === 403) {
    return failure("AUTH_REJECTED", `O sistema externo recusou o acesso (HTTP ${status}).`, status);
  }
  if (status === 404)
    return failure("NOT_FOUND", "O sistema externo não encontrou o registro.", status);
  if (status === 402)
    return failure("PAYMENT_REQUIRED", "Sem saldo no fornecedor externo.", status);
  if (status === 429) {
    return failure(
      "RATE_LIMITED",
      "O sistema externo limitou as consultas. Tente mais tarde.",
      status,
    );
  }

  // Bloqueio contra robôs costuma vir com status 200 e uma página no lugar dos dados.
  const isPage = /^\s*(?:<!doctype html|<html)/i.test(response.body);
  if (status < 300 && isPage && operation.response.format !== "text") {
    if (operation.mutating) return uncertain("INVALID_RESPONSE", status);
    return failure("HTML_PAGE", "O site devolveu uma página no lugar dos dados.", status);
  }

  let data: unknown = response.body;
  try {
    if (operation.response.format === "json") {
      data = response.body.trim() === "" ? null : (JSON.parse(response.body) as unknown);
    } else if (operation.response.format === "xml") {
      data = xmlParser.parse(expandDocZip(extractXml(response.body))) as unknown;
    }
  } catch {
    data = undefined;
  }

  const xml = operation.response.format === "xml";
  const pick = (path: string) =>
    xml && !path.includes(".") ? findTag(data, path) : readPath(data, path);

  if (xml) {
    const fault = findTag(data, "Fault");
    if (fault) {
      const text = scalar(findTag(fault, "faultstring") ?? findTag(fault, "Text")).slice(0, 300);
      return failure("SOAP_FAULT", text || "O sistema externo recusou a operação.", status);
    }
  }
  if (status < 200 || status >= 300) {
    // 5xx em operação com efeito externo não prova que nada aconteceu.
    if (operation.mutating && status >= 500) return uncertain("HTTP_ERROR", status);
    return failure("HTTP_ERROR", `O sistema externo respondeu com erro (${status}).`, status);
  }
  if (data === undefined) {
    if (operation.mutating) return uncertain("INVALID_RESPONSE", status);
    return failure("INVALID_RESPONSE", "O sistema externo devolveu uma resposta ilegível.", status);
  }
  if (operation.bodyType === "graphql") {
    const message = readPath(data, "errors.0.message");
    if (message) return failure("GRAPHQL_ERROR", scalar(message).slice(0, 300), status);
  }

  const { success } = operation.response;
  if (success) {
    const actual = pick(success.path);
    if (!success.equals.split("|").includes(scalar(actual))) {
      if (actual === undefined && operation.mutating) return uncertain("UNCONFIRMED", status);
      const detail = success.messagePath ? scalar(pick(success.messagePath)).slice(0, 300) : "";
      return failure("REJECTED", detail || "O sistema externo não confirmou a operação.", status);
    }
  }

  const output = operation.response.map
    ? Object.fromEntries(
        Object.entries(operation.response.map).map(([key, path]) => [key, pick(path) ?? null]),
      )
    : null;
  const missing = (operation.response.requiredOutputs ?? []).some(
    (key) => scalar(output?.[key]) === "",
  );
  if (missing) {
    if (operation.mutating) return { ...uncertain("UNCONFIRMED", status), output, data };
    return failure("INVALID_RESPONSE", "A resposta não trouxe os campos esperados.", status);
  }
  return { status: "succeeded", httpStatus: status, message: null, errorCode: null, output, data };
}

/** NF-e: cada nota vem compactada (gzip em Base64) dentro de <docZip>. */
const DOC_ZIP = /(<(?:\w+:)?docZip\b[^>]*>)([A-Za-z0-9+/=\s]+)(<\/(?:\w+:)?docZip>)/g;
const MAX_UNZIPPED = 5 * 1024 * 1024;
function expandDocZip(xml: string): string {
  let total = 0;
  return xml.replace(DOC_ZIP, (all, open: string, content: string, close: string) => {
    if (total >= MAX_UNZIPPED) return all;
    try {
      const inner = gunzipSync(Buffer.from(content, "base64"), {
        maxOutputLength: MAX_UNZIPPED - total,
      });
      total += inner.length;
      return `${open}${inner.toString("utf8").replace(/^\s*<\?xml[^>]*\?>/, "")}${close}`;
    } catch {
      return all;
    }
  });
}

/** Prova só o login, para serviço que cobra por consulta. Não executa operação alguma. */
export async function verifyHubAccess(
  call: Pick<HubCall, "auth" | "credentials" | "timeoutMs">,
  transport: HubTransport = secureHubTransport,
): Promise<HubOutcome> {
  try {
    await resolveAccessToken(call as HubCall, transport);
  } catch (error) {
    if (error instanceof AppError) return failure("AUTH_REJECTED", error.message, null);
    if (error instanceof HubTransportError) {
      return failure("NETWORK", "Não foi possível autenticar no sistema externo.", null);
    }
    throw error;
  }
  return {
    status: "succeeded",
    httpStatus: 200,
    message: null,
    errorCode: null,
    output: null,
    data: null,
  };
}

function uncertain(errorCode: string, httpStatus: number | null): HubOutcome {
  return {
    status: "uncertain",
    httpStatus,
    errorCode,
    message:
      "Não foi possível confirmar se a operação foi concluída. Confira no sistema oficial antes de repetir.",
    output: null,
    data: null,
  };
}

async function resolveAccessToken(call: HubCall, transport: HubTransport): Promise<HubCredentials> {
  const { auth, credentials } = call;
  if (!auth.type.startsWith("oauth2")) return credentials;
  const refresh = auth.type === "oauth2_refresh_token";
  const form = new URLSearchParams({
    grant_type: refresh ? "refresh_token" : "client_credentials",
    ...(auth.tokenBasic
      ? {}
      : {
          client_id: credentials.client_id ?? "",
          client_secret: credentials.client_secret ?? "",
        }),
    ...(refresh ? { refresh_token: credentials.refresh_token ?? "" } : {}),
    ...(auth.scope ? { scope: auth.scope } : {}),
  });
  const response = await transport({
    method: "POST",
    url: assertSafeHubUrl(auth.tokenUrl ?? "").toString(),
    headers: {
      ...auth.tokenHeaders,
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
      ...(auth.tokenBasic
        ? {
            authorization: `Basic ${Buffer.from(
              `${credentials.client_id ?? ""}:${credentials.client_secret ?? ""}`,
            ).toString("base64")}`,
          }
        : {}),
    },
    body: form.toString(),
    timeoutMs: call.timeoutMs,
    ...certificateOf(auth, credentials),
  });
  let answer: Record<string, unknown> = {};
  try {
    answer = (JSON.parse(response.body) ?? {}) as Record<string, unknown>;
  } catch {
    answer = {};
  }
  const token = answer.access_token;
  if (response.status !== 200 || typeof token !== "string" || !token) {
    throw new AppError(
      "EXTERNAL_SERVICE_ERROR",
      "O sistema externo não autorizou o acesso. Revise as credenciais.",
    );
  }
  const rotated = answer.refresh_token;
  if (refresh && typeof rotated === "string" && rotated && rotated !== credentials.refresh_token) {
    await call.onRefreshToken?.(rotated);
  }
  const extra = Object.fromEntries(
    Object.entries(answer).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  return { ...credentials, ...extra, access_token: token };
}

function networkMessage(code = ""): string {
  if (code === "ENOTFOUND") return "O endereço do sistema externo não existe mais (DNS).";
  if (code === "EAI_AGAIN") return "O endereço do sistema externo não foi localizado agora (DNS).";
  if (/CERT|SIGNATURE|SELF_SIGNED|TLS|SSL|EPROTO/.test(code)) {
    return `A conexão segura com o sistema externo falhou (${code}).`;
  }
  return `Não foi possível falar com o sistema externo${code ? ` (${code})` : ""}.`;
}

const RETRY_WAITS = [500, 2_000];

/** Executa a operação. Só leitura pública repete, e só em erro 5xx. Nunca lança por falha externa: devolve o desfecho. */
export async function executeHubCall(
  call: HubCall,
  transport: HubTransport = secureHubTransport,
): Promise<HubOutcome> {
  let request: HubHttpRequest;
  try {
    const credentials = await resolveAccessToken(call, transport);
    const baseUrl = connectionBaseUrl(call.baseUrl, credentials);
    request = buildHubRequest({ ...call, baseUrl, credentials });
  } catch (error) {
    if (error instanceof AppError) return failure("NOT_SENT", error.message, null);
    if (error instanceof HubTransportError) {
      return failure("AUTH_UNAVAILABLE", "Não foi possível autenticar no sistema externo.", null);
    }
    throw error;
  }
  try {
    // Fonte pública oscila (503, 520): leitura sem credencial pode repetir sem efeito nem custo.
    const waits = call.operation.mutating || call.auth.type !== "none" ? [] : RETRY_WAITS;
    let response = await transport(request);
    for (const wait of waits) {
      if (response.status < 500) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
      response = await transport(request);
    }
    return interpretHubResponse(call.operation, response);
  } catch (error) {
    if (!(error instanceof HubTransportError)) {
      if (call.operation.mutating) return uncertain("NETWORK", null);
      return failure("NETWORK", "Não foi possível falar com o sistema externo.", null);
    }
    if (error.reason === "blocked_address") {
      return failure("BLOCKED_ADDRESS", "O endereço da integração não é público.", null);
    }
    if (call.operation.mutating && error.sent) return uncertain("NETWORK", null);
    if (error.reason === "timeout") {
      return failure("TIMEOUT", "O sistema externo demorou demais para responder.", null);
    }
    if (error.reason === "too_large") {
      return failure("TOO_LARGE", "A resposta é grande demais. Restrinja a consulta.", null);
    }
    return failure("NETWORK", networkMessage(error.code), null);
  }
}
