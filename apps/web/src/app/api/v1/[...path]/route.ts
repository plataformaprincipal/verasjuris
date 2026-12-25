import { apiInternalUrl } from "../../../../lib/types";

export const dynamic = "force-dynamic";
/** Respostas da IA podem levar alguns minutos. */
export const maxDuration = 300;

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const url = new URL(request.url);
  const target = `${apiInternalUrl()}/v1/${path.join("/")}${url.search}`;
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  const hasBody = !["GET", "HEAD"].includes(request.method);
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      cache: "no-store",
      redirect: "manual",
      // Leitura que demora um minuto não vai responder: melhor avisar do que girar para sempre.
      signal: hasBody ? undefined : AbortSignal.timeout(60_000),
    });
  } catch {
    return Response.json(
      {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "O sistema demorou a responder. Tente de novo.",
        },
      },
      { status: 503 },
    );
  }
  const responseHeaders = new Headers();
  for (const name of [
    "content-type",
    "content-disposition",
    "x-content-type-options",
    "x-request-id",
    "retry-after",
    "cache-control",
    "location",
    "x-quota-limit",
    "x-quota-used",
  ]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  const setCookies =
    typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  for (const cookie of setCookies) responseHeaders.append("set-cookie", cookie);
  const status = upstream.status;
  const hasResponseBody = status !== 204 && status !== 205 && status !== 304;
  return new Response(hasResponseBody ? upstream.body : null, {
    status,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
