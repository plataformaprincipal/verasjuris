import { z } from "zod";

/**
 * Assistido: o VerasJuris prepara o pedido (perguntas, documentos, texto e prazos) e a própria
 * pessoa envia no site oficial, com o login dela. O roteiro é dado, não código: o Admin edita.
 */
const key = z
  .string()
  .trim()
  .regex(/^[a-z0-9_]{2,60}$/, "Use letras minúsculas, números e _.");
const line = z.string().trim().min(2).max(600);
const httpsUrl = z
  .string()
  .trim()
  .url("Informe um endereço válido.")
  .refine((value) => value.startsWith("https://"), "O endereço precisa começar com https://");

export const assistedQuestionSchema = z.object({
  key,
  label: z.string().trim().min(3).max(200),
  type: z.enum(["text", "long", "date", "choice"]),
  required: z.boolean(),
  help: z.string().trim().max(300).optional(),
  options: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
});

export const assistedDocumentSchema = z.object({
  key,
  label: z.string().trim().min(2).max(300),
  required: z.boolean(),
});

export const assistedDeadlineSchema = z.object({
  key,
  label: z.string().trim().min(3).max(200),
  days: z.number().int().min(1).max(3650),
  counting: z.enum(["calendar", "business"]),
  /** protocol = conta do protocolo; notice = conta de uma exigência ou decisão recebida. */
  from: z.enum(["protocol", "notice"]),
  /** Quem precisa agir: a pessoa ou o órgão (acompanhamento). */
  actor: z.enum(["party", "agency"]),
  basis: z.string().trim().min(3).max(300),
});

export const assistedServiceSchema = z.object({
  key,
  name: z.string().trim().min(3).max(160),
  summary: z.string().trim().min(5).max(500),
  url: httpsUrl,
  buttonLabel: z.string().trim().min(3).max(60),
  questions: z.array(assistedQuestionSchema).max(25),
  documents: z.array(assistedDocumentSchema).max(25),
  steps: z.array(line).min(1).max(20),
  /** Texto pronto. Linha com {{campo}} sem resposta não aparece. */
  template: z.string().trim().max(6000),
  deadlines: z.array(assistedDeadlineSchema).max(8),
});

export const assistedGuideSchema = z.object({
  key,
  /** Avisos fixos no topo, em linguagem simples. */
  notices: z.array(line).max(5),
  /** Área usada ao chamar um advogado. */
  area: z.string().trim().min(3).max(80),
  sources: z.array(httpsUrl).min(1).max(8),
  /** Quando o conteúdo foi conferido no site oficial (AAAA-MM-DD). */
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  services: z
    .array(assistedServiceSchema)
    .min(1)
    .max(15)
    .refine((items) => new Set(items.map((item) => item.key)).size === items.length, {
      message: "Há serviços com a mesma chave.",
    }),
});

export type AssistedQuestion = z.output<typeof assistedQuestionSchema>;
export type AssistedDocument = z.output<typeof assistedDocumentSchema>;
export type AssistedDeadline = z.output<typeof assistedDeadlineSchema>;
export type AssistedService = z.output<typeof assistedServiceSchema>;
export type AssistedGuide = z.output<typeof assistedGuideSchema>;

export const ASSISTED_STATUSES = ["preparing", "filed", "requirement", "closed"] as const;
export type AssistedStatus = (typeof ASSISTED_STATUSES)[number];
export const ASSISTED_STATUS_LABELS: Record<AssistedStatus, string> = {
  preparing: "Em preparação",
  filed: "Protocolado",
  requirement: "Exigência a cumprir",
  closed: "Encerrado",
};

export const ASSISTED_OUTCOMES = ["granted", "partial", "denied", "withdrawn"] as const;
export type AssistedOutcome = (typeof ASSISTED_OUTCOMES)[number];
export const ASSISTED_OUTCOME_LABELS: Record<AssistedOutcome, string> = {
  granted: "Atendido",
  partial: "Atendido em parte",
  denied: "Negado",
  withdrawn: "Desisti do pedido",
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.");
const answers = z.record(key, z.string().trim().max(4000));

export const createAssistedRequestSchema = z.object({
  guideKey: key,
  serviceKey: key,
  actingAs: z.enum(["self", "representative"]),
  legalMatterId: z.string().uuid().optional(),
});

export const updateAssistedRequestSchema = z
  .object({
    answers: answers.optional(),
    documents: z
      .array(z.object({ key, done: z.boolean(), documentId: z.string().uuid().nullable() }))
      .max(25)
      .optional(),
    legalMatterId: z.string().uuid().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Nada para salvar.");

export const fileAssistedRequestSchema = z.object({
  protocolNumber: z.string().trim().min(3, "Informe o número do protocolo.").max(80),
  protocolDate: day,
  receiptDocumentId: z.string().uuid().optional(),
});

export const assistedRequirementSchema = z
  .object({
    description: z.string().trim().min(5, "Diga o que o órgão pediu.").max(1000),
    receivedOn: day,
    days: z.number().int().min(1).max(365).optional(),
    counting: z.enum(["calendar", "business"]).default("calendar"),
    dueOn: day.optional(),
  })
  .refine((value) => value.days !== undefined || value.dueOn !== undefined, {
    message: "Informe o prazo em dias ou a data final.",
    path: ["days"],
  });

export const closeAssistedRequestSchema = z.object({ outcome: z.enum(ASSISTED_OUTCOMES) });

/** Endereço oficial já preenchido com as respostas. Data vira AAAAMMDD, como as agendas pedem. */
export function renderAssistedUrl(url: string, values: Record<string, string>): string {
  return url.replace(/\{\{([a-z0-9_]+)\}\}/g, (_all, name: string) => {
    const value = values[name]?.trim() ?? "";
    return encodeURIComponent(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value.replace(/-/g, "") : value);
  });
}

/** Texto pronto para copiar. Linha com campo sem resposta é omitida, sem inventar nada. */
export function renderAssistedText(template: string, values: Record<string, string>): string {
  return template
    .split("\n")
    .filter((row) =>
      [...row.matchAll(/\{\{([a-z0-9_]+)\}\}/g)].every((match) => values[match[1]!]?.trim()),
    )
    .map((row) =>
      row.replace(/\{\{([a-z0-9_]+)\}\}/g, (_all, name: string) => {
        const value = values[name]!.trim();
        return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join("/") : value;
      }),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
