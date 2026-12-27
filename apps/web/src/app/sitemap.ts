import type { MetadataRoute } from "next";
import { SOLUTIONS, TOOLS } from "../lib/tools";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.verasjuris.com";
  const now = new Date();

  const staticRoutes = [
    "",
    "/ferramentas",
    "/explorar",
    "/juris-one",
    "/conte-seu-caso",
    "/extrajudicial",
    "/educacao",
    "/marketplace-juridico",
    "/planos",
    "/solucoes",
    "/idiomas",
    "/acessibilidade",
    "/institucional/sobre",
    "/institucional/contato",
    "/institucional/ajuda",
    "/documentos-legais",
    "/termos-de-uso",
    "/termos-de-servico",
    "/politica-de-privacidade",
    "/politicas/cookies",
    "/politicas/seguranca",
    "/politicas/inteligencia-estrategica",
    "/politicas/marketplace",
    "/politicas/pagamentos",
    "/politicas/reembolso",
    "/politicas/ia",
    "/politicas/uso-aceitavel",
    "/entrar",
    "/cadastro",
  ];

  return [
    ...staticRoutes.map((path) => ({
      url: `${base}${path}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1 : 0.7,
    })),
    ...TOOLS.map((feature) => ({
      url: `${base}/ferramentas/${feature.slug}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...SOLUTIONS.map((solution) => ({
      url: `${base}/solucoes/${solution.slug}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];
}
