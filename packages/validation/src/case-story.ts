import { z } from "zod";
import { LEGAL_AREA_KEYS, type KitKey } from "./legal-demands.js";

const areaKey = z.enum(LEGAL_AREA_KEYS as [string, ...string[]]);
const line = (max: number) => z.string().trim().max(max);

export const storyTextSchema = z
  .string()
  .trim()
  .min(30, "Conte um pouco mais, em pelo menos 30 letras.")
  .max(12_000, "Resuma em até 12.000 letras.");

export const createCaseStorySchema = z.object({
  text: storyTextSchema,
  areaKey: areaKey.optional(),
  caseKey: line(80).optional(),
});

/** O que a IA devolve e o que a pessoa corrige. */
export const organizedSchema = z.object({
  title: line(160).default(""),
  summary: line(4_000).default(""),
  facts: z
    .array(z.object({ when: line(60).default(""), what: line(800) }))
    .max(40)
    .default([]),
  people: z.array(line(200)).max(20).default([]),
  wants: line(1_000).default(""),
  missing: z.array(line(300)).max(15).default([]),
});
export type OrganizedStory = z.output<typeof organizedSchema>;

export const updateStorySchema = z.object({
  text: storyTextSchema.optional(),
  areaKey: areaKey.optional(),
  caseKey: line(80).nullable().optional(),
  organized: organizedSchema.optional(),
  answers: z.record(z.string().max(300), line(2_000)).optional(),
  documents: z
    .array(z.object({ label: line(300), done: z.boolean(), documentId: z.uuid().nullable() }))
    .max(40)
    .optional(),
  /** Para a atualização monetária do kit Completo. */
  amountCents: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  amountSince: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Informe mês e ano.")
    .nullable()
    .optional(),
  confirm: z.boolean().optional(),
});

export const sendStorySchema = z.object({
  /** Só este texto segue; nome e contato ficam para depois da contratação. */
  message: z.string().trim().min(30, "Escreva o resumo que o advogado vai ler.").max(5_000),
  categoryKey: z.enum(["consultoria", "peticao", "parecer", "contrato"]).default("consultoria"),
  city: line(120).optional(),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Use a sigla do estado."),
  consent: z.literal(true, { error: "Autorize o envio do resumo." }),
});

export const KITS: Record<
  KitKey,
  { sku: string; feature: string; name: string; text: string; includes: string[] }
> = {
  simples: {
    sku: "KIT_SIMPLES",
    feature: "kit.simples",
    name: "Kit Simples",
    text: "Seu relato organizado e o texto pronto para reclamar ou pedir.",
    includes: [
      "Relato organizado",
      "Texto pronto para enviar",
      "Lista de documentos",
      "Word e PDF",
    ],
  },
  completo: {
    sku: "KIT_COMPLETO",
    feature: "kit.completo",
    name: "Kit Completo",
    text: "Dossiê para levar ao advogado, ao Juizado ou ao órgão.",
    includes: [
      "Tudo do Kit Simples",
      "Linha do tempo",
      "Mapa de provas",
      "Valor atualizado pelo IPCA, quando houver",
      "Dossiê em Word e PDF",
    ],
  },
  empresarial: {
    sku: "KIT_EMPRESARIAL",
    feature: "kit.empresarial",
    name: "Kit Empresarial",
    text: "Dossiê para empresas, com riscos e plano de ação.",
    includes: [
      "Tudo do Kit Completo",
      "Pontos de contrato a conferir",
      "Mapa de riscos",
      "Plano de ação com datas",
    ],
  },
};
export const KIT_KEYS = Object.keys(KITS) as KitKey[];

/** Formatos de material de estudo à venda, com o preço de partida. */
export const STUDY_FORMATS = {
  material: {
    name: "Material em PDF",
    priceCents: 1_490,
    text: "Resumo de um tema para ler e guardar.",
  },
  cartoes: {
    name: "Cartões de revisão",
    priceCents: 1_990,
    text: "Perguntas e respostas de uma matéria.",
  },
  trilha: {
    name: "Trilha de uma matéria",
    priceCents: 4_990,
    text: "Aulas, questões e certificado.",
  },
  oab_1: {
    name: "Preparatório OAB, 1ª fase",
    priceCents: 19_990,
    text: "Todas as matérias da prova objetiva.",
  },
  oab_2: {
    name: "Preparatório OAB, 2ª fase",
    priceCents: 14_990,
    text: "Peças e questões da área escolhida.",
  },
  pratica: {
    name: "Curso prático para advogados",
    priceCents: 9_700,
    text: "Rotina e casos do escritório.",
  },
} as const;
export type StudyFormat = keyof typeof STUDY_FORMATS;
/** Quem assina o plano Estudante paga menos nas trilhas. */
export const STUDENT_TRAIL_DISCOUNT_BPS = 2_000;
export const STUDY_INSTITUTION_MIN = 50;

export const studySaleSchema = z.object({
  format: z.enum(Object.keys(STUDY_FORMATS) as [StudyFormat, ...StudyFormat[]]),
  priceCents: z.number().int().min(500, "O preço mínimo é R$ 5,00.").max(1_000_000),
  onSale: z.boolean(),
  /** Declaração de quem publica: conteúdo revisado e com direito de uso. */
  reviewed: z.boolean().default(false),
  reviewer: z.string().trim().max(160).default(""),
});
export const chooseAreasSchema = z.object({ areaKeys: z.array(areaKey).max(36) });
