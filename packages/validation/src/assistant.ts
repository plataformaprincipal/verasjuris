import { z } from "zod";

const uuid = z.uuid("O identificador não é válido.");

export const ASSISTANT_CADENCES = {
  daily: "Todo dia",
  weekdays: "De segunda a sexta",
  weekly: "Toda semana",
} as const;
export type AssistantCadence = keyof typeof ASSISTANT_CADENCES;

export const createAssistantSessionSchema = z.object({
  title: z.string().trim().max(200).optional(),
  locale: z.string().trim().min(2).max(16).optional(),
  projectId: uuid.optional(),
});

export const sendAssistantMessageSchema = z.object({
  /** Sem conversa: cria uma nova. */
  conversationId: uuid.optional(),
  projectId: uuid.optional(),
  content: z.string().trim().min(1).max(30_000),
  /** Especialista contratado, usado ao abrir a conversa. */
  specialist: z
    .string()
    .regex(/^AI_[A-Z_]{2,40}$/)
    .optional(),
  documentIds: z.array(uuid).max(5, "Envie até 5 arquivos por mensagem.").default([]),
  /** Tela em que a pessoa está, para o agente agir sobre ela. */
  screen: z
    .string()
    .regex(/^\/[a-zA-Z0-9/_-]{0,200}$/)
    .optional(),
  advanced: z.boolean().default(false),
  webSearch: z.boolean().default(false),
  locale: z.enum(["pt-BR", "en-US", "es-ES"]).default("pt-BR"),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type SendAssistantMessageInput = z.infer<typeof sendAssistantMessageSchema>;

export const updateAssistantConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    status: z.enum(["active", "archived"]).optional(),
    favorite: z.boolean().optional(),
    projectId: uuid.nullable().optional(),
  })
  .refine((v) => Object.values(v).some((item) => item !== undefined), {
    message: "Informe ao menos um campo.",
  });

export const assistantProjectSchema = z.object({
  name: z.string().trim().min(2, "Dê um nome ao projeto.").max(80),
  instructions: z.string().trim().max(6_000).default(""),
});

export const assistantMemorySchema = z.object({
  enabled: z.boolean(),
  content: z.string().trim().max(6_000),
});

export const assistantScheduleSchema = z.object({
  title: z.string().trim().min(3).max(120),
  prompt: z.string().trim().min(10, "Explique o que deve ser feito.").max(4_000),
  cadence: z.enum(["daily", "weekdays", "weekly"]),
  /** Hora de Brasília. */
  hour: z.number().int().min(0).max(23),
});
export type AssistantScheduleInput = z.infer<typeof assistantScheduleSchema>;
