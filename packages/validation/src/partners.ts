import { z } from "zod";

export const BRAZIL_STATES = [
  ...["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA"],
  ...["PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"],
] as const;

/** Áreas usadas para levar o pedido ao advogado certo. */
export const PARTNER_AREAS = [
  "Previdenciário",
  "Tributário",
  "Trabalhista",
  "Imobiliário e registral",
  "Ambiental e agrário",
  "Empresarial",
  "Consumidor",
  "Regulatório",
  "Administrativo",
] as const;
export type PartnerArea = (typeof PARTNER_AREAS)[number];

const state = z.enum(BRAZIL_STATES as unknown as [string, ...string[]]);
const area = z.enum(PARTNER_AREAS);

export const partnerApplicationSchema = z.object({
  professionalName: z.string().trim().min(5, "Informe o nome completo.").max(160),
  oabNumber: z
    .string()
    .trim()
    .transform((value) => value.replace(/\D/g, ""))
    .refine((value) => value.length >= 2 && value.length <= 8, "Confira o número da OAB."),
  oabState: state,
  areas: z.array(area).min(1, "Escolha ao menos uma área.").max(PARTNER_AREAS.length),
  states: z.array(state).min(1, "Escolha ao menos um estado.").max(27),
  available: z.boolean(),
});

export const reviewPartnerSchema = z
  .object({
    action: z.enum(["approve", "reject", "suspend"]),
    notes: z.string().trim().max(500).default(""),
    /** Quem aprova declara que conferiu a inscrição no Cadastro Nacional dos Advogados. */
    checkedAtCna: z.boolean().default(false),
  })
  .refine((value) => value.action !== "approve" || value.checkedAtCna, {
    message: "Confira a inscrição no Cadastro Nacional dos Advogados antes de aprovar.",
    path: ["checkedAtCna"],
  })
  .refine((value) => value.action === "approve" || value.notes.length >= 5, {
    message: "Explique o motivo.",
    path: ["notes"],
  });

export const callLawyerSchema = z
  .object({
    area,
    state,
    summary: z
      .string()
      .trim()
      .min(20, "Conte em poucas linhas o que você precisa.")
      .max(1000, "Resuma em até 1.000 caracteres."),
    shareDocuments: z.boolean(),
    /** O cliente quer que o advogado dê entrada no pedido, com a conta do próprio advogado. */
    authorizeFiling: z.boolean().default(false),
    consent: z.literal(true, {
      error: "Autorize o envio do resumo aos advogados parceiros.",
    }),
  })
  .refine((value) => !value.authorizeFiling || value.shareDocuments, {
    message: "Para dar entrada, o advogado precisa das suas respostas e documentos.",
    path: ["shareDocuments"],
  });

export const closePartnerCaseSchema = z.object({
  /** Honorários recebidos, informados pelo parceiro. */
  feeCents: z.number().int().min(0).max(100_000_000).default(0),
});

export const PARTNER_BILLING_MODES = ["off", "commission", "monthly"] as const;
export type PartnerBillingMode = (typeof PARTNER_BILLING_MODES)[number];
export const PARTNER_BILLING_LABELS: Record<PartnerBillingMode, string> = {
  off: "Desligada",
  commission: "Comissão por caso",
  monthly: "Mensalidade fixa",
};

/** Cobrar do parceiro só depois de um advogado validar o modelo (Estatuto da OAB, art. 34). */
export const partnerProgramSchema = z
  .object({
    mode: z.enum(PARTNER_BILLING_MODES),
    commissionBps: z.number().int().min(0).max(5000),
    monthlyCents: z.number().int().min(0).max(1_000_000),
    legalReviewer: z.string().trim().max(200).default(""),
    legalReviewConfirmed: z.boolean().default(false),
  })
  .refine(
    (value) =>
      value.mode === "off" || (value.legalReviewConfirmed && value.legalReviewer.length >= 5),
    {
      message: "Informe o advogado que validou o modelo de cobrança antes de ligar.",
      path: ["legalReviewer"],
    },
  );
