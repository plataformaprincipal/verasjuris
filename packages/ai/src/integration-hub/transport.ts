import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { AppError } from "@verasjuris/types";

export type HubHttpRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string | Buffer;
  timeoutMs: number;
  clientCertificate?: { pfx: Buffer; passphrase: string };
};

export type HubHttpResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

export type HubTransport = (request: HubHttpRequest) => Promise<HubHttpResponse>;

/** Falha de rede. `sent` indica que o destino pode ter recebido a requisição. */
export class HubTransportError extends Error {
  constructor(
    readonly reason: "timeout" | "network" | "blocked_address" | "too_large",
    readonly sent: boolean,
    /** Código do sistema (ENOTFOUND, ECONNRESET, erro de certificado...). */
    readonly code?: string,
  ) {
    super(reason);
    this.name = "HubTransportError";
  }
}

export const HUB_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}

/** Só endereços públicos: impede que um conector alcance a rede interna (SSRF). */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family !== 6) return false;
  // Só unicast global (2000::/3), fora dos blocos que embutem IPv4 ou são reservados.
  const [first = "", second = ""] = address.toLowerCase().split(":");
  const head = Number.parseInt(first || "0", 16);
  if (head < 0x2000 || head > 0x3fff) return false;
  if (head === 0x2002) return false;
  if (head === 0x2001 && (second === "" || Number.parseInt(second, 16) < 0x200)) return false;
  return !(head === 0x2001 && second === "db8");
}

export function assertSafeHubUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AppError("VALIDATION_ERROR", "O endereço da integração é inválido.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const internalName = !host.includes(".") || /\.(?:local|internal|localhost)$/i.test(host);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (isIP(host) ? !isPublicAddress(host) : internalName)
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O endereço da integração precisa ser https e apontar para um servidor público.",
    );
  }
  return url;
}

/**
 * O geoserver do CAR só negocia TLS 1.2 com troca de chaves RSA e trava com clientes
 * modernos. A validação do certificado continua ligada; o dado é público e só de leitura.
 */
const LEGACY_TLS_HOSTS = new Set(["geoserver.car.gov.br"]);

/**
 * HTTPS sem seguir redirecionamentos. O IP é validado na própria resolução usada
 * pela conexão, então trocar o DNS entre a checagem e o uso não contorna o bloqueio.
 */
export const secureHubTransport: HubTransport = (input) =>
  new Promise((resolve, reject) => {
    const url = assertSafeHubUrl(input.url);
    let sent = false;
    let settled = false;
    const fail = (error: HubTransportError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.destroy();
      reject(error);
    };
    const req = httpsRequest(
      url,
      {
        method: input.method,
        headers: {
          ...input.headers,
          ...(input.body === undefined
            ? {}
            : { "content-length": String(Buffer.byteLength(input.body)) }),
        },
        agent: false,
        ...(LEGACY_TLS_HOSTS.has(url.hostname)
          ? { maxVersion: "TLSv1.2" as const, ciphers: "DEFAULT@SECLEVEL=1" }
          : {}),
        ...(input.clientCertificate
          ? {
              pfx: input.clientCertificate.pfx,
              passphrase: input.clientCertificate.passphrase,
            }
          : {}),
        lookup: (hostname, options, callback) => {
          dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
            const list = (addresses ?? []) as LookupAddress[];
            if (error || list.length === 0) {
              callback(error ?? new Error("sem endereço"), "", 4);
              return;
            }
            if (!list.every((item) => isPublicAddress(item.address))) {
              const denied = Object.assign(new Error("blocked"), { code: "HUB_BLOCKED" });
              callback(denied, "", 4);
              return;
            }
            if (options.all) {
              (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
              return;
            }
            callback(null, list[0]!.address, list[0]!.family);
          });
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > HUB_MAX_RESPONSE_BYTES) {
            fail(new HubTransportError("too_large", true));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", () => fail(new HubTransportError("network", true)));
        res.on("aborted", () => fail(new HubTransportError("network", true)));
        res.on("end", () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const raw = Buffer.concat(chunks);
          const type = String(res.headers["content-type"] ?? "");
          const latin = /charset=["']?(?:iso-8859-1|windows-1252|latin1)/i.test(type);
          resolve({
            status: res.statusCode ?? 0,
            headers: Object.fromEntries(
              Object.entries(res.headers).map(([k, v]) => [
                k,
                Array.isArray(v) ? v.join(", ") : (v ?? ""),
              ]),
            ),
            body: raw.toString(latin ? "latin1" : "utf8"),
          });
        });
      },
    );
    const timer = setTimeout(() => fail(new HubTransportError("timeout", sent)), input.timeoutMs);
    // A partir da conexão segura, o corpo pode ter chegado ao destino.
    req.on("socket", (socket) => socket.once("secureConnect", () => (sent = true)));
    req.on("error", (error: NodeJS.ErrnoException) =>
      fail(
        new HubTransportError(
          error.code === "HUB_BLOCKED" ? "blocked_address" : "network",
          sent,
          error.code,
        ),
      ),
    );
    req.end(input.body);
  });
