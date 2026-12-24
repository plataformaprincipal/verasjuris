import { z } from "zod";
import { digitsOnly, isValidCnpj, isValidCpf } from "./br-documents.js";

export const STORE_PAYMENT_METHODS = ["pix", "credit_card", "boleto"] as const;
export const STORE_INTERVALS = ["monthly", "yearly", "one_time"] as const;

/** Prazo legal para desistir de compra feita fora do estabelecimento (CDC, art. 49). */
export const WITHDRAWAL_DAYS = 7;
/** Folga para o pagamento da renovação compensar sem cortar o acesso. */
export const RENEWAL_GRACE_DAYS = 5;

export const storeOrderSchema = z.object({
  sku: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{2,80}$/, "Produto inválido."),
  interval: z.enum(STORE_INTERVALS),
  quantity: z.number().int().min(1).max(50).default(1),
  paymentMethod: z.enum(STORE_PAYMENT_METHODS),
  installments: z.number().int().min(1).max(12).default(1),
  payerName: z.string().trim().min(3, "Informe o nome completo.").max(120),
  /** Vazio: usa o CPF do cadastro. */
  payerDocument: z
    .string()
    .trim()
    .max(20)
    .transform(digitsOnly)
    .refine((value) => value === "" || isValidCpf(value) || isValidCnpj(value), {
      message: "CPF ou CNPJ inválido.",
    })
    .default(""),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: "Aceite as condições para continuar." }),
  }),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type StoreOrderInput = z.infer<typeof storeOrderSchema>;

const cents = z.number().int().min(0).max(100_000_000);

/** Regras comerciais que o Admin edita. Os padrões valem até a primeira gravação. */
export const commercialSettingsSchema = z.object({
  /** 1 = sem parcelamento. */
  maxInstallments: z.number().int().min(1).max(12).default(1),
  minInstallmentCents: cents.default(1_000),
  boletoEnabled: z.boolean().default(false),
  refundPolicy: z
    .string()
    .trim()
    .min(20)
    .max(4_000)
    .default(
      "Você pode desistir em até 7 dias corridos da primeira compra e receber todo o valor de volta. Depois disso, o plano pode ser cancelado a qualquer momento: não há nova cobrança e o acesso continua até o fim do período já pago. Créditos avulsos valem por 12 meses e são devolvidos se ainda não tiverem sido usados.",
    ),
  /** Taxas do Asaas, só para estimar a margem. A taxa real vem em cada pagamento. */
  pixFeeCents: cents.default(199),
  cardFeeBps: z.number().int().min(0).max(5_000).default(299),
  cardFeeFixedCents: cents.default(49),
});
export type CommercialSettings = z.infer<typeof commercialSettingsSchema>;

export const adminProductSchema = z
  .object({
    monthlyCents: cents.optional(),
    yearlyCents: cents.optional(),
    oneTimeCents: cents.optional(),
    description: z.string().trim().min(5).max(500).optional(),
    active: z.boolean().optional(),
    creditsGranted: z.number().int().min(1).max(1_000_000).optional(),
    limits: z
      .record(z.string().regex(/^[a-z0-9_.A-Z]+$/), z.number().int().min(0).max(10_000_000))
      .optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), "Nada para mudar.");
export type AdminProductInput = z.infer<typeof adminProductSchema>;

export const adminRefundSchema = z.object({
  amountCents: z.number().int().positive().optional(),
  reason: z.string().trim().min(5, "Explique o motivo.").max(500),
  confirm: z.literal(true),
});
