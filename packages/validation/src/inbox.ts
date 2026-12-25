import { z } from "zod";
import { isValidCpf } from "./br-documents.js";

const uuid = z.uuid("O identificador não é válido.");
const mediaIds = z.array(uuid).max(5, "Envie até 5 arquivos.").default([]);
const body = z.string().trim().max(8_000);

export const SUPPORT_STATUS = {
  waiting_team: "Esperando o atendimento",
  waiting_user: "Respondido",
  closed: "Encerrado",
} as const;
export const SUPPORT_PRIORITY = { low: "Baixa", normal: "Normal", high: "Alta" } as const;

export const openSupportSchema = z.object({
  audience: z.enum(["client", "partner"]),
  subject: z.string().trim().min(3, "Escreva o assunto.").max(160),
  body: body.min(5, "Conte o que aconteceu."),
  engagementId: uuid.optional(),
  /** Só para quem contratou Suporte Crítico. */
  urgent: z.boolean().default(false),
  mediaIds,
});
export type OpenSupportInput = z.infer<typeof openSupportSchema>;

export const sendChatMessageSchema = z
  .object({ body, mediaIds })
  .refine((value) => value.body.length > 0 || value.mediaIds.length > 0, {
    message: "Escreva algo ou anexe um arquivo.",
    path: ["body"],
  });
export type SendChatMessageInput = z.infer<typeof sendChatMessageSchema>;

export const updateSupportSchema = z
  .object({
    status: z.enum(["waiting_team", "waiting_user", "closed"]).optional(),
    priority: z.enum(["low", "normal", "high"]).optional(),
    assignToMe: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), "Nada para mudar.");

export const payoutAccountSchema = z
  .object({
    holderName: z.string().trim().min(3, "Escreva o nome do titular.").max(160),
    pixKeyType: z.enum(["cpf", "cnpj", "email", "phone", "random"]),
    pixKey: z.string().trim().min(5, "Informe a chave Pix.").max(120),
  })
  .superRefine((value, ctx) => {
    const digits = value.pixKey.replace(/\D/g, "");
    const ok = {
      cpf: isValidCpf(value.pixKey),
      cnpj: digits.length === 14 || /^[0-9A-Z]{12}\d{2}$/i.test(value.pixKey.replace(/[./-]/g, "")),
      email: z.email().safeParse(value.pixKey).success,
      phone: digits.length >= 10 && digits.length <= 13,
      random: z.uuid().safeParse(value.pixKey).success,
    }[value.pixKeyType];
    if (!ok) ctx.addIssue({ code: "custom", path: ["pixKey"], message: "Confira a chave Pix." });
  });
export type PayoutAccountInput = z.infer<typeof payoutAccountSchema>;

export const partnerPayoutSchema = z.object({
  partnerUserId: uuid,
  earningIds: z.array(uuid).min(1, "Escolha ao menos uma venda.").max(200),
  reference: z.string().trim().min(3, "Informe o código da transferência.").max(120),
  paidAt: z.iso.date("Informe a data."),
  note: z.string().trim().max(500).optional(),
  receiptMediaId: uuid.optional(),
  confirm: z.literal(true),
});
export type PartnerPayoutInput = z.infer<typeof partnerPayoutSchema>;

export const couponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{4,20}$/, "Use de 4 a 20 letras e números."),
    percent: z.number().int().min(1).max(90).optional(),
    amountCents: z.number().int().min(100).optional(),
    minCents: z.number().int().min(0).default(0),
    maxUses: z.number().int().min(1).optional(),
    validUntil: z.iso.date().optional(),
  })
  .refine((value) => (value.percent === undefined) !== (value.amountCents === undefined), {
    message: "Escolha desconto em porcentagem ou em valor.",
    path: ["percent"],
  });
export type CouponInput = z.infer<typeof couponSchema>;
