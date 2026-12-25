/**
 * Únicas páginas em que os códigos de medição e anúncio podem carregar. Nada de login,
 * cadastro, busca por pessoa ou área logada: ali há dado pessoal e sigilo profissional.
 */
export const TRACKED = [
  "/",
  "/planos",
  "/ferramentas",
  "/solucoes",
  "/institucional",
  "/integracoes",
] as const;

export const isTracked = (path: string) =>
  TRACKED.some((base) => path === base || (base !== "/" && path.startsWith(`${base}/`)));
