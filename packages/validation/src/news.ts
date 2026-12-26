/** Notícias do dia na Rede: resumo próprio, capa própria e o link de quem publicou. */
import { z } from "zod";

export const NEWS_CATEGORIES = {
  juridico_brasil: "Jurídico, Brasil",
  juridico_mundo: "Jurídico, mundo",
  economia: "Economia",
  contabilidade: "Contabilidade",
  financeiro: "Finanças",
  empresarial: "Empresas",
} as const;
export type NewsCategory = keyof typeof NEWS_CATEGORIES;
export const newsQuerySchema = z.object({
  category: z.enum(Object.keys(NEWS_CATEGORIES) as [NewsCategory, ...NewsCategory[]]).optional(),
  /** Dia em Brasília. Vazio mostra as mais novas. */
  day: z.iso.date().optional(),
});
