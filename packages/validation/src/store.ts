import { z } from "zod";
import { digitsOnly, isValidCnpj, isValidCpf } from "./br-documents.js";

export const STORE_PAYMENT_METHODS = ["pix", "credit_card", "boleto"] as const;
export const STORE_INTERVALS = ["monthly", "quarterly", "yearly", "one_time"] as const;
export type StoreInterval = (typeof STORE_INTERVALS)[number];
/** Texto que acompanha o preço. */
export const INTERVAL_TEXT: Record<StoreInterval, string> = {
  monthly: "por mês",
  quarterly: "a cada 3 meses",
  yearly: "por ano",
  one_time: "uma vez",
};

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
  quantity: z.number().int().min(1).max(5_000).default(1),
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
  acceptTerms: z.literal(true, "Aceite as condições para continuar."),
  /** Contratação por proposta: o preço e os limites vêm dela. */
  proposalId: z.uuid().optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type StoreOrderInput = z.infer<typeof storeOrderSchema>;

export const requestProposalSchema = z.object({
  sku: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{2,80}$/, "Produto inválido."),
  need: z.string().trim().min(20, "Conte um pouco mais do que você precisa.").max(4_000),
});
export type RequestProposalInput = z.infer<typeof requestProposalSchema>;

/** Limites que o Admin combina em cada proposta. */
export const PROPOSAL_LIMITS = {
  seats: "Usuários",
  "processes.active": "Processos",
  "processes.monitored": "Monitoramentos",
  "storage.gb": "Armazenamento (GB)",
  "ai.credits_monthly": "Créditos de IA por mês",
  "api.calls_monthly": "Consultas da API por mês",
  "support.response_minutes": "Primeira resposta em urgência (minutos)",
  "service.sessions": "Encontros incluídos",
} as const;
export type ProposalLimit = keyof typeof PROPOSAL_LIMITS;

/** Quais números cada produto por proposta precisa ter. */
export function proposalLimitsFor(sku: string): ProposalLimit[] {
  if (sku.startsWith("PLAN_")) {
    return ["seats", "processes.active", "processes.monitored", "storage.gb", "ai.credits_monthly"];
  }
  if (sku === "API_ENTERPRISE") return ["api.calls_monthly"];
  if (sku === "ENT_CRITICAL_SUPPORT") return ["support.response_minutes"];
  if (sku.startsWith("SRV_") || sku === "ENT_CUSTOM_INTEGRATIONS") return ["service.sessions"];
  return [];
}

/** Serviço é pago uma vez; a revisão, a cada trimestre; o resto é assinatura. */
export function proposalIntervalsFor(sku: string): StoreInterval[] {
  if (sku === "SRV_REVISAO_OPERACIONAL") return ["quarterly"];
  if (sku.startsWith("SRV_") || ["WL_SETUP", "ENT_CUSTOM_INTEGRATIONS"].includes(sku)) {
    return ["one_time"];
  }
  return ["monthly", "quarterly", "yearly"];
}

export const sendProposalSchema = z.object({
  amountCents: z.number().int().min(500, "O valor mínimo é R$ 5,00.").max(100_000_000),
  interval: z.enum(STORE_INTERVALS),
  limits: z
    .partialRecord(
      z.enum(Object.keys(PROPOSAL_LIMITS) as [ProposalLimit]),
      z.number().int().min(0).max(10_000_000),
    )
    .default({}),
  conditions: z.string().trim().min(10, "Escreva o que está incluído.").max(6_000),
  validDays: z.number().int().min(1).max(90).default(15),
});
export type SendProposalInput = z.infer<typeof sendProposalSchema>;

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
  /** Comissão só fora da advocacia. Honorário de advogado nunca tem comissão (EOAB, art. 34). */
  partnerCommissionEnabled: z.boolean().default(true),
  /** Tradução, perícia e cálculos. */
  partnerCommissionBps: z.number().int().min(0).max(5_000).default(1_000),
  /** Cursos, modelos e materiais de outros autores. */
  digitalCommissionBps: z.number().int().min(0).max(5_000).default(1_500),
  /** Avaliação de bens e certidões feitas por parceiro. */
  appraisalCommissionBps: z.number().int().min(0).max(5_000).default(500),
  /** Extrajudicial: acréscimo por urgência e desconto a partir do 3º serviço em 30 dias. */
  filingUrgentBps: z.number().int().min(0).max(10_000).default(3_000),
  filingDiscountBps: z.number().int().min(0).max(5_000).default(1_000),
  /** Preço de serviço de advocacia na vitrine. Desligado por causa do Provimento OAB 205/2021. */
  showLegalPrices: z.boolean().default(false),
  marketplacePolicy: z
    .string()
    .trim()
    .min(20)
    .max(6_000)
    .default(
      "O serviço é prestado pelo profissional contratado, não pelo VerasJuris. O pagamento é recebido pela plataforma e repassado ao profissional depois da entrega. Antes do início do serviço, você pode cancelar e receber todo o valor de volta. Depois do início, o valor é devolvido conforme o que ainda não foi feito. Se houver desacordo, abra uma disputa em até 30 dias: o repasse fica parado até a decisão. Se o cliente não responder em 7 dias depois da entrega, ela é considerada aceita. Compras pela internet podem ser canceladas em até 7 dias, salvo serviço já concluído a seu pedido.",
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

/** Valores em milionésimos de dólar, por milhão de tokens. */
const modelPriceSchema = z.object({
  input: z.number().int().min(0).max(1_000_000_000),
  output: z.number().int().min(0).max(1_000_000_000),
});
const micros = (fallback: number) => z.number().int().min(0).max(100_000_000_000).default(fallback);
const credits = (fallback: number) => z.number().int().min(0).max(1_000).default(fallback);
const USD = 1_000_000;

export const AI_KINDS = {
  chat: "Mensagem simples",
  advanced: "Mensagem com modelo avançado",
  document: "Leitura ou geração de documento",
  analysis: "Análise jurídica estruturada",
  search: "Pesquisa na internet",
  image: "Imagem gerada",
  transcription: "Minuto de áudio transcrito",
  agent: "Tarefa do agente",
} as const;
export type AiKind = keyof typeof AI_KINDS;

/** Governança da IA. Tudo aqui é editável no Admin e vale na próxima chamada. */
export const aiSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  models: z
    .object({
      economy: z.string().trim().min(2).max(80).default("gpt-4o-mini"),
      advanced: z.string().trim().min(2).max(80).default("gpt-4o"),
      image: z.string().trim().min(2).max(80).default("gpt-image-2.5-flare"),
      transcription: z.string().trim().min(2).max(80).default("gpt-4o-mini-transcribe"),
    })
    .prefault({}),
  prices: z.record(z.string(), modelPriceSchema).default({
    "gpt-4o-mini": { input: 0.15 * USD, output: 0.6 * USD },
    "gpt-4o": { input: 2.5 * USD, output: 10 * USD },
    // Modelo sem preço cadastrado é contado por cima, nunca de graça.
    "*": { input: 5 * USD, output: 20 * USD },
  }),
  imageMicros: micros(0.06 * USD),
  searchMicros: micros(0.025 * USD),
  audioMinuteMicros: micros(0.006 * USD),
  credits: z
    .object({
      chat: credits(1),
      advanced: credits(5),
      document: credits(3),
      analysis: credits(3),
      search: credits(3),
      image: credits(15),
      transcription: credits(1),
      agent: credits(3),
    })
    .prefault({}),
  caps: z
    .object({
      platformDayMicros: micros(10 * USD),
      platformMonthMicros: micros(100 * USD),
      userDayMicros: micros(1 * USD),
      userMonthMicros: micros(10 * USD),
      /** Organização sem plano pago. */
      freeMonthMicros: micros(0.3 * USD),
      publicDayMicros: micros(1 * USD),
    })
    .prefault({}),
  messagesPerDay: z.number().int().min(1).max(10_000).default(300),
  imagesPerDay: z.number().int().min(0).max(1_000).default(20),
  usdCents: z.number().int().min(100).max(5_000).default(560),
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;
