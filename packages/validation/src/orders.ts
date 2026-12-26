import { z } from "zod";
import { LEGAL_AREA_KEYS } from "./legal-demands.js";
import { isValidCnpj, isValidCpf } from "./br-documents.js";

const uuid = z.uuid("O identificador não é válido.");
const text = (min: number, message: string) => z.string().trim().min(min, message).max(6_000);
const files = z.array(uuid).max(5, "Envie até 5 arquivos.").default([]);

export const requestQuoteSchema = z.object({
  /** Vazio: o pedido vai para todos os profissionais da área. */
  serviceId: uuid.optional(),
  categoryId: uuid.optional(),
  /** Área do direito; obrigatória em serviço de advocacia. */
  areaKey: z.enum(LEGAL_AREA_KEYS as [string, ...string[]]).optional(),
  title: z.string().trim().min(5, "Dê um título ao pedido.").max(160),
  description: text(20, "Explique o que precisa em pelo menos 20 letras."),
  city: z.string().trim().max(120).optional(),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Use a sigla do estado.")
    .optional(),
  budgetCents: z.number().int().min(100).optional(),
  /** Respostas ao questionário do serviço. */
  answers: z
    .array(
      z.object({
        question: z.string().trim().max(200),
        answer: z.string().trim().min(1).max(500),
      }),
    )
    .max(12)
    .default([]),
});
export type RequestQuoteInput = z.infer<typeof requestQuoteSchema>;

export const sendQuoteSchema = z.object({
  amountCents: z.number().int().min(500, "O valor mínimo é R$ 5,00."),
  message: text(10, "Explique o que está incluído."),
  days: z.number().int().min(1).max(365).optional(),
});
export type SendQuoteInput = z.infer<typeof sendQuoteSchema>;

export const payOrderSchema = z.object({
  paymentMethod: z.enum(["pix", "credit_card"]),
  acceptPolicy: z.literal(true, { error: "Aceite as condições para continuar." }),
  payerDocument: z
    .string()
    .transform((value) => value.toUpperCase().replace(/[^0-9A-Z]/g, ""))
    .refine((value) => isValidCpf(value) || isValidCnpj(value), "Confira o CPF ou CNPJ.")
    .optional(),
});
export type PayOrderInput = z.infer<typeof payOrderSchema>;

export const orderActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("deliver"),
    description: text(5, "Descreva a entrega."),
    mediaIds: files,
  }),
  z.object({ action: z.literal("accept") }),
  z.object({ action: z.literal("revise"), reason: text(10, "Explique o que falta ajustar.") }),
  z.object({ action: z.literal("cancel"), reason: text(5, "Conte o motivo.") }),
  z.object({ action: z.literal("dispute"), reason: text(20, "Conte o que aconteceu.") }),
  z.object({
    action: z.literal("review"),
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(2_000).optional(),
  }),
]);
export type OrderActionInput = z.infer<typeof orderActionSchema>;

export const ORDER_STAGE = {
  pending_contract: { tone: "warning", text: "Preparando contrato" },
  pending_payment: { tone: "warning", text: "Aguardando pagamento" },
  active: { tone: "info", text: "Em andamento" },
  waiting_client: { tone: "info", text: "Esperando o cliente" },
  waiting_provider: { tone: "info", text: "Ajuste pedido" },
  delivered: { tone: "info", text: "Entregue, esperando confirmação" },
  completed: { tone: "success", text: "Concluído" },
  cancelled: { tone: "neutral", text: "Cancelado" },
  disputed: { tone: "error", text: "Em disputa" },
} as const;

export const resolveDisputeSchema = z.object({
  /** partner: libera o repasse. client: devolve tudo. split: devolve uma parte. */
  outcome: z.enum(["partner", "client", "split"]),
  refundCents: z.number().int().min(1).optional(),
  resolution: text(20, "Explique a decisão para os dois lados."),
  confirm: z.literal(true),
});
export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;

export const adminCategorySchema = z.object({
  name: z.string().trim().min(3).max(80),
  description: z.string().trim().max(300).optional(),
  parentId: uuid.nullable().optional(),
  regulated: z.boolean().default(true),
  questions: z.array(z.string().trim().min(3).max(200)).max(12).optional(),
  active: z.boolean().default(true),
});
export type AdminCategoryInput = z.infer<typeof adminCategorySchema>;
