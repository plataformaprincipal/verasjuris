import { z } from "zod";
import {
  FILING_GROUP_KEYS,
  FILING_PROFESSIONALS,
  SHARE_BASES,
  type FilingProfessional,
  type ShareBase,
} from "./filing-catalog.js";
import { isValidCnpj, isValidCpf } from "./br-documents.js";

const cents = z.number().int().min(0).max(100_000_000_00);
const shareBase = z.enum(Object.keys(SHARE_BASES) as [ShareBase, ...ShareBase[]]);
const professional = z.enum(
  Object.keys(FILING_PROFESSIONALS) as [FilingProfessional, ...FilingProfessional[]],
);

/** Preço e percentual. Iguais no catálogo, no orçamento e no que o cliente assina. */
const terms = {
  fixedCents: cents.nullable(),
  shareBps: z.number().int().min(0).max(5_000),
  shareBase,
  minCents: cents.nullable().default(null),
  capCents: cents.nullable().default(null),
  professional,
};
export type FilingTerms = {
  fixedCents: number | null;
  shareBps: number;
  shareBase: ShareBase;
  minCents: number | null;
  capCents: number | null;
  professional: FilingProfessional;
};
type Checked = { professional: string; shareBps: number; shareBase: string };
/** Dividir resultado de trabalho de advogado é vedado (EOAB, art. 34, III e IV). */
const lawyerFree = (value: Checked) =>
  value.professional !== "advogado" || value.shareBase === "none" || value.shareBps === 0;
const LAWYER_RULE = {
  message: "Serviço assinado por advogado não pode ter percentual para a plataforma.",
  path: ["shareBps"],
};

export const filingServiceSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    groupKey: z.enum(FILING_GROUP_KEYS),
    ...terms,
    freeOfficial: z.boolean(),
    dueDays: z.number().int().min(1).max(365),
    documents: z.array(z.string().trim().min(2).max(160)).max(20),
    responsibleUserId: z.string().uuid().nullable(),
    active: z.boolean(),
  })
  .refine(lawyerFree, LAWYER_RULE);
export type FilingServiceInput = z.output<typeof filingServiceSchema>;

export const newFilingSchema = z
  .object({
    serviceKey: z.string().trim().max(60).optional(),
    title: z.string().trim().min(5).max(120).optional(),
    description: z.string().trim().max(6_000).default(""),
    /** Só para serviço cobrado sobre o valor do imóvel. */
    baseCents: cents.optional(),
    urgent: z.boolean().default(false),
    storyId: z.string().uuid().optional(),
  })
  .refine((value) => value.serviceKey || value.storyId || value.description.length >= 30, {
    message: "Conte o que você precisa em pelo menos 30 letras.",
    path: ["description"],
  });
export type NewFilingInput = z.output<typeof newFilingSchema>;

export const acceptFilingSchema = z.object({
  signerName: z.string().trim().min(5).max(120),
  signerDocument: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .refine((value) => isValidCpf(value) || isValidCnpj(value), "Confira o CPF ou o CNPJ."),
  termsAccepted: z.literal(true),
  filingAuthorized: z.literal(true),
});
export const filingDocumentSchema = z.object({
  label: z.string().trim().min(2).max(160),
  documentId: z.string().uuid(),
});
export const filingNoteSchema = z.object({
  text: z.string().trim().min(2).max(3_000),
});

export const quoteFilingSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    ...terms,
    fixedCents: cents,
    officialFeesCents: cents.nullable().default(null),
    dueDays: z.number().int().min(1).max(365),
    validDays: z.number().int().min(1).max(90).default(15),
    note: z.string().trim().max(2_000).default(""),
    documents: z.array(z.string().trim().min(2).max(160)).max(20).default([]),
    /** Vira item do catálogo, com estes preços. */
    saveToCatalog: z.boolean().default(false),
    groupKey: z.enum(FILING_GROUP_KEYS).default("outros"),
  })
  .refine(lawyerFree, LAWYER_RULE);
export type QuoteFilingInput = z.output<typeof quoteFilingSchema>;

export const filingStepSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("review") }),
  z.object({
    action: z.literal("file"),
    protocol: z.string().trim().min(2).max(120),
    office: z.string().trim().min(2).max(160),
    documentId: z.string().uuid().optional(),
  }),
  z.object({
    action: z.literal("requirement"),
    text: z.string().trim().min(5).max(3_000),
    dueOn: z.string().date().optional(),
  }),
  z.object({
    action: z.literal("done"),
    text: z.string().trim().min(5).max(3_000),
    documentId: z.string().uuid().optional(),
  }),
  z.object({ action: z.literal("cancel"), text: z.string().trim().min(5).max(1_000) }),
]);
export type FilingStepInput = z.output<typeof filingStepSchema>;

export const filingShareSchema = z.object({
  /** Quanto o cliente recebeu, economizou, arrematou ou vendeu. */
  baseCents: cents.refine((value) => value > 0, "Informe o valor."),
  explanation: z.string().trim().min(10).max(2_000),
  documentId: z.string().uuid().optional(),
});
export type FilingShareInput = z.output<typeof filingShareSchema>;
export const answerShareSchema = z.discriminatedUnion("accept", [
  z.object({ accept: z.literal(true) }),
  z.object({ accept: z.literal(false), reason: z.string().trim().min(5).max(2_000) }),
]);

/** Parte do percentual, com mínimo e teto. */
export function shareCents(terms: FilingTerms, baseCents: number): number {
  if (terms.shareBase === "none" || terms.professional === "advogado") return 0;
  const raw = Math.round((baseCents * terms.shareBps) / 10_000);
  return Math.min(Math.max(raw, terms.minCents ?? 0), terms.capCents ?? Number.MAX_SAFE_INTEGER);
}
/** O que se paga ao contratar. Imóvel: o percentual já é o preço. Demais: só o fixo. */
export function upfrontCents(
  terms: FilingTerms,
  baseCents: number | null,
  urgentBps = 0,
): number | null {
  const price =
    terms.shareBase === "property"
      ? baseCents
        ? shareCents(terms, baseCents)
        : null
      : terms.fixedCents;
  if (price === null) return null;
  return Math.round((price * (10_000 + urgentBps)) / 10_000);
}

export const FILING_STATUS = {
  quoting: "Aguardando orçamento",
  quoted: "Aguardando aceite",
  awaiting_payment: "Aguardando pagamento",
  documents: "Falta enviar documentos",
  review: "Em conferência",
  filed: "Protocolado",
  requirement: "Exigência a cumprir",
  done: "Concluído",
  cancelled: "Cancelado",
} as const;
export type FilingStatus = keyof typeof FILING_STATUS;
export const SHARE_STATUS = {
  proposed: "Aguardando conferência",
  contested: "Contestado",
  awaiting_payment: "Aguardando pagamento",
  paid: "Pago",
  waived: "Dispensado",
} as const;
export type ShareStatus = keyof typeof SHARE_STATUS;

/* ─── Leilões e licitações ─── */

export const NOTICE_KINDS = { auction: "Leilão", tender: "Licitação" } as const;
export type NoticeKind = keyof typeof NOTICE_KINDS;
const uf = z.string().regex(/^[A-Z]{2}$/);
export const noticeQuerySchema = z.object({
  kind: z.enum(["auction", "tender"]),
  q: z.string().trim().min(2).max(100).optional(),
  state: uf.optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export const noticeAlertSchema = z.object({
  kind: z.enum(["auction", "tender"]),
  terms: z.string().trim().min(2).max(100).nullable().default(null),
  state: uf.nullable().default(null),
});
export const auctioneerSchema = z.object({
  name: z.string().trim().min(5).max(120),
  registration: z.string().trim().min(2).max(40),
  state: uf,
  website: z.string().url().startsWith("https://").max(300),
});
export const auctioneerLotSchema = z
  .object({
    title: z.string().trim().min(5).max(200),
    description: z.string().trim().min(20).max(4_000),
    state: uf,
    city: z.string().trim().min(2).max(120),
    valueCents: cents.nullable().default(null),
    closesAt: z.string().datetime({ offset: true }),
    url: z.string().url().startsWith("https://").max(500),
  })
  .refine((value) => Date.parse(value.closesAt) > Date.now(), {
    message: "A data do leilão precisa ser futura.",
    path: ["closesAt"],
  });
