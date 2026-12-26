import type { NextConfig } from "next";
import { TRACKED } from "./src/lib/tracked-paths";

/** Hosts oficiais do plugin VLibras (gov.br) — necessários para Libras funcional. */
const VLIBRAS_HOSTS =
  "https://vlibras.gov.br https://www.vlibras.gov.br https://*.vlibras.gov.br https://cdn.jsdelivr.net";

type Extra = { script: string; connect: string; img: string; frame: string };
const NONE: Extra = { script: "", connect: "", img: "", frame: "" };

/** Medição e anúncios: só entram depois do aceite e só nas páginas de TRACKED. */
const GOOGLE =
  "https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://www.google.com https://www.google.com.br https://googleads.g.doubleclick.net https://*.googleadservices.com";
const NETWORKS = `${GOOGLE} https://www.facebook.com https://connect.facebook.net https://analytics.tiktok.com https://*.ads.linkedin.com`;
const MEASURING: Extra = {
  script:
    " https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://connect.facebook.net https://analytics.tiktok.com https://snap.licdn.com",
  connect: ` ${NETWORKS}`,
  img: ` ${NETWORKS}`,
  frame: " https://td.doubleclick.net https://www.googletagmanager.com",
};

const contentSecurityPolicy = (extra: Extra) =>
  [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `img-src 'self' data: blob: ${VLIBRAS_HOSTS}${extra.img}`,
    "font-src 'self' data:",
    `style-src 'self' 'unsafe-inline' ${VLIBRAS_HOSTS}`,
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${VLIBRAS_HOSTS}${extra.script}`,
    `connect-src 'self' ${VLIBRAS_HOSTS}${extra.connect}`,
    `frame-src 'self' ${VLIBRAS_HOSTS}${extra.frame}`,
    `worker-src 'self' blob: ${VLIBRAS_HOSTS}`,
    `child-src 'self' blob: ${VLIBRAS_HOSTS}`,
    `media-src 'self' blob: ${VLIBRAS_HOSTS}`,
  ].join("; ");

const nextConfig: NextConfig = {
  transpilePackages: [
    "@verasjuris/ui",
    "@verasjuris/security",
    "@verasjuris/validation",
    "@verasjuris/types",
  ],
  // Workspace packages use TypeScript ESM (import './x.js' → x.ts).
  // Não aliasar react/react-dom: Next 16 usa react vendored em dist/compiled;
  // forçar o pacote do app quebra o prerender de /_global-error (dispatcher null).
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
  poweredByHeader: false,
  agentRules: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy(NONE) },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
        ],
      },
      // Vem depois: nestas páginas, substitui a política acima.
      ...TRACKED.map((path) => ({
        source: path === "/" ? "/" : `${path}/:rest*`,
        headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy(MEASURING) }],
      })),
    ];
  },
};

export default nextConfig;
