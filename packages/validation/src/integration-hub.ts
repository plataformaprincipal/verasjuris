import {
  FILING_PURPOSES,
  INTEGRATION_ACCESS_MODES,
  INTEGRATION_AUTH_TYPES,
  INTEGRATION_CATEGORIES,
  INTEGRATION_CONNECTOR_STATUSES,
  INTEGRATION_CREDENTIAL_SCOPES,
  INTEGRATION_MODULES,
  INTEGRATION_PARAM_TYPES,
  INTEGRATION_PROTOCOLS,
  INTEGRATION_REQUEST_STATUSES,
} from "@verasjuris/types";
import { z } from "zod";

const slug = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:[_-][a-z0-9]+)*$/, "Use letras minúsculas, números, hífen ou sublinhado.");

const fieldKey = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[A-Za-z][A-Za-z0-9_]*$/, "Use letras, números e sublinhado, começando por letra.");

const httpsUrl = z
  .string()
  .trim()
  .url("Informe um endereço válido.")
  .max(1_000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Use um endereço https:// sem usuário ou senha embutidos.");

const templateMap = z.record(z.string().min(1).max(120), z.string().max(2_000));

export const integrationAuthConfigSchema = z
  .object({
    type: z.enum(INTEGRATION_AUTH_TYPES),
    fields: z
      .array(
        z.object({
          key: fieldKey,
          label: z.string().trim().min(1).max(120),
          secret: z.boolean(),
          required: z.boolean(),
          help: z.string().max(500).optional(),
        }),
      )
      .max(12),
    headers: templateMap.optional(),
    query: templateMap.optional(),
    tokenUrl: httpsUrl.optional(),
    scope: z.string().max(1_000).optional(),
    tokenBasic: z.boolean().optional(),
    tokenHeaders: templateMap.optional(),
    clientCertificate: z.boolean().optional(),
  })
  .refine((v) => !v.type.startsWith("oauth2") || Boolean(v.tokenUrl), {
    message: "OAuth2 exige o endereço do token.",
    path: ["tokenUrl"],
  });

export const integrationOperationSchema = z.object({
  key: slug,
  name: z.string().trim().min(2).max(160),
  description: z.string().max(1_000).optional(),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z
    .string()
    .max(1_000)
    .refine(
      (v) => v === "" || (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")),
      "O caminho começa com uma única barra e fica dentro do endereço base.",
    ),
  query: templateMap.optional(),
  headers: templateMap.optional(),
  bodyType: z.enum(["none", "json", "form", "graphql", "xml", "multipart", "binary"]),
  body: z.unknown().optional(),
  params: z
    .array(
      z.object({
        key: fieldKey,
        label: z.string().trim().min(1).max(160),
        type: z.enum(INTEGRATION_PARAM_TYPES),
        required: z.boolean(),
        help: z.string().max(500).optional(),
        pattern: z
          .string()
          .max(200)
          .refine((v) => {
            try {
              new RegExp(v);
              return true;
            } catch {
              return false;
            }
          }, "Expressão de validação inválida.")
          .optional(),
        default: z.string().max(500).optional(),
        options: z.array(z.string().max(200)).max(60).optional(),
      }),
    )
    .max(40),
  mutating: z.boolean(),
  response: z.object({
    format: z.enum(["json", "xml", "text"]),
    map: z.record(fieldKey, z.string().min(1).max(300)).optional(),
    success: z
      .object({
        path: z.string().min(1).max(300),
        equals: z.string().max(200),
        messagePath: z.string().max(300).optional(),
      })
      .optional(),
    requiredOutputs: z.array(fieldKey).max(20).optional(),
  }),
});

const money = z.number().int().min(0).max(10_000_000);

const connectorFields = {
  name: z.string().trim().min(2).max(160),
  category: z.enum(INTEGRATION_CATEGORIES),
  modules: z.array(z.enum(INTEGRATION_MODULES)).max(10),
  purpose: z.string().trim().min(3).max(1_000),
  accessMode: z.enum(INTEGRATION_ACCESS_MODES),
  protocol: z.enum(INTEGRATION_PROTOCOLS),
  officialUrl: httpsUrl.nullable(),
  docsUrl: httpsUrl.nullable(),
  baseUrl: httpsUrl.nullable(),
  auth: integrationAuthConfigSchema,
  credentialScope: z.enum(INTEGRATION_CREDENTIAL_SCOPES),
  operations: z
    .array(integrationOperationSchema)
    .max(40)
    .refine((ops) => new Set(ops.map((o) => o.key)).size === ops.length, {
      message: "Cada operação precisa de uma chave única.",
    }),
  limitations: z.string().max(2_000).nullable(),
  creditsPerCall: z.number().int().min(0).max(10_000),
  costCents: money,
  priceCents: money,
  cacheTtlSeconds: z
    .number()
    .int()
    .min(0)
    .max(30 * 86_400),
  timeoutMs: z.number().int().min(1_000).max(60_000),
  monthlyLimitOrg: z.number().int().min(0).max(1_000_000).nullable(),
  monthlyLimitUser: z.number().int().min(0).max(1_000_000).nullable(),
  planLimits: z.record(z.string().min(1).max(80), z.number().int().min(0).max(1_000_000)),
};

export const createIntegrationConnectorSchema = z.object({
  key: slug,
  ...connectorFields,
  modules: connectorFields.modules.default([]),
  officialUrl: connectorFields.officialUrl.default(null),
  docsUrl: connectorFields.docsUrl.default(null),
  baseUrl: connectorFields.baseUrl.default(null),
  auth: integrationAuthConfigSchema.default({ type: "none", fields: [] }),
  credentialScope: connectorFields.credentialScope.default("none"),
  operations: connectorFields.operations.default([]),
  limitations: connectorFields.limitations.default(null),
  creditsPerCall: connectorFields.creditsPerCall.default(0),
  costCents: money.default(0),
  priceCents: money.default(0),
  cacheTtlSeconds: connectorFields.cacheTtlSeconds.default(0),
  timeoutMs: connectorFields.timeoutMs.default(15_000),
  monthlyLimitOrg: connectorFields.monthlyLimitOrg.default(null),
  monthlyLimitUser: connectorFields.monthlyLimitUser.default(null),
  planLimits: connectorFields.planLimits.default({}),
  ownerOrganizationId: z.string().uuid().nullable().default(null),
});

export const updateIntegrationConnectorSchema = z
  .object(connectorFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Informe ao menos um campo para alterar.");

export const duplicateIntegrationConnectorSchema = z.object({
  key: slug,
  name: z.string().trim().min(2).max(160),
  baseUrl: httpsUrl.optional(),
});

export const integrationConnectorListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(INTEGRATION_CATEGORIES).optional(),
  status: z.enum(INTEGRATION_CONNECTOR_STATUSES).optional(),
  accessMode: z.enum(INTEGRATION_ACCESS_MODES).optional(),
});

export const integrationTransitionSchema = z.object({
  action: z.enum(["homologate", "activate", "deactivate", "mark_unavailable", "restore"]),
  notes: z.string().trim().min(5, "Descreva a evidência ou o motivo.").max(2_000),
  /** Operações de efeito externo aprovadas antes, no ambiente de homologação do fornecedor. */
  attestedOperations: z.array(slug).max(40).default([]),
});

export const saveIntegrationConnectionSchema = z.object({
  credentials: z.record(fieldKey, z.string().max(20_000)),
});

export const connectIntegrationSchema = z.object({
  credentials: z.record(fieldKey, z.string().max(80_000)).default({}),
  /** Usa um certificado A1 já guardado no lugar do arquivo. */
  certificateId: z.string().uuid().optional(),
  /** Tribunais: processo em que a pessoa atua, lido para provar o acesso. */
  processNumber: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .refine((value) => value.length === 20, "O número do processo tem 20 dígitos.")
    .optional(),
});

export const integrationAccessSchema = z.object({
  /** null = todos com permissão de usar integrações. */
  allowedUserIds: z.array(z.string().uuid()).max(500).nullable(),
});

export const oauthCompleteSchema = z.object({
  state: z.string().min(20).max(2_000),
  code: z.string().min(4).max(4_000),
});

export const oauthAppSchema = z.object({
  clientId: z.string().trim().min(5).max(300),
  clientSecret: z.string().trim().min(5).max(500),
});

export const saveCertificateSchema = z.object({
  pfxBase64: z.string().min(100).max(60_000),
  password: z.string().min(1).max(200),
  /** Autorização expressa para guardar o certificado cifrado. */
  consent: z.literal(true, {
    errorMap: () => ({ message: "Autorize guardar o certificado para continuar." }),
  }),
});

export const executeIntegrationSchema = z.object({
  params: z.record(fieldKey, z.unknown()).default({}),
  /** Repetir a mesma chave devolve o resultado já registrado, sem nova chamada. */
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  confirm: z
    .object({
      credits: z.number().int().min(0),
      priceCents: z.number().int().min(0),
      externalEffect: z.boolean().default(false),
      /** Autoriza repetir uma operação igual já enviada nas últimas 24 horas. */
      repeat: z.boolean().default(false),
    })
    .optional(),
  skipCache: z.boolean().default(false),
});

/** Teste de homologação do Admin. Documentos vão em Base64 e não são guardados. */
export const testIntegrationSchema = z.object({
  params: z.record(fieldKey, z.unknown()).default({}),
  documents: z
    .record(
      fieldKey,
      z.object({
        name: z.string().trim().min(1).max(200),
        mime: z.string().trim().min(3).max(120),
        base64: z.string().min(1).max(8_000_000),
      }),
    )
    .default({}),
  /** Credencial só para este teste; não é salva. */
  credentials: z.record(fieldKey, z.string().max(20_000)).optional(),
  confirmExternalEffect: z.boolean().default(false),
});

export const createIntegrationRequestSchema = z.object({
  systemName: z.string().trim().min(2, "Informe o nome do sistema.").max(160),
  purpose: z.string().trim().min(10, "Explique o que você precisa fazer.").max(3_000),
  protocol: z.enum(["rest", "graphql", "soap", "webhook", "unknown"]),
  baseUrl: httpsUrl.optional(),
  docsUrl: httpsUrl.optional(),
  authDescription: z.string().trim().max(1_000).optional(),
  desiredOperations: z.string().trim().max(3_000).optional(),
  handlesPersonalData: z.boolean(),
  expectedMonthlyCalls: z.number().int().min(0).max(1_000_000).optional(),
});

export const replyIntegrationRequestSchema = z.object({
  message: z.string().trim().min(3).max(3_000),
});

export const reviewIntegrationRequestSchema = z
  .object({
    action: z.enum(["start_review", "request_info", "approve", "reject"]),
    notes: z.string().trim().min(5, "Registre a justificativa.").max(3_000),
    technicalOk: z.boolean().default(false),
    securityOk: z.boolean().default(false),
    connectorKey: slug.optional(),
  })
  .refine((v) => v.action !== "approve" || (v.technicalOk && v.securityOk), {
    message: "Aprovar exige a análise técnica e a análise de segurança concluídas.",
    path: ["securityOk"],
  })
  .refine((v) => v.action !== "approve" || Boolean(v.connectorKey), {
    message: "Informe a chave do novo conector.",
    path: ["connectorKey"],
  });

export const integrationRequestListQuerySchema = z.object({
  status: z.enum(INTEGRATION_REQUEST_STATUSES).optional(),
});

export const createIntegrationWebhookSchema = z.object({
  signatureHeader: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,80}$/, "Informe só o nome do cabeçalho.")
    .optional(),
  signingSecret: z.string().min(8).max(1_000).optional(),
});

const party = z.object({
  nome: z.string().trim().min(3, "Informe o nome da parte.").max(200),
  tipoPessoa: z.enum(["fisica", "juridica"]),
  /** CPF ou CNPJ, só dígitos. */
  documento: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .refine((value) => value === "" || value.length === 11 || value.length === 14, {
      message: "Informe um CPF ou CNPJ completo.",
    })
    .default(""),
  sexo: z.enum(["M", "F", "D"]).default("D"),
  nascimento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .transform((value) => value.replace(/-/g, ""))
    .or(z.literal(""))
    .default(""),
  cep: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .refine((value) => value === "" || value.length === 8, "O CEP tem 8 dígitos.")
    .default(""),
  logradouro: z.string().trim().max(200).default(""),
  numero: z.string().trim().max(20).default(""),
  bairro: z.string().trim().max(120).default(""),
  cidade: z.string().trim().max(120).default(""),
  estado: z.string().trim().max(2).default(""),
});
export type FilingPartyInput = z.input<typeof party>;

const code = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,12}$/, `Informe ${label}.`);

const cnjNumber = z
  .string()
  .transform((value) => value.replace(/\D/g, ""))
  .refine((value) => value.length === 20, "O número do processo tem 20 dígitos.");

const filingBase = {
  purpose: z.enum(FILING_PURPOSES).default("peticao"),
  connectorKey: slug,
  title: z.string().trim().min(3, "Dê um nome a este protocolo.").max(200),
  documentTypeCode: code("o código do tipo de petição"),
  description: z.string().trim().min(3).max(200),
  petitionDocumentId: z.string().uuid("Escolha a petição."),
  attachmentTypeCode: code("o código do tipo de anexo").or(z.literal("")).default(""),
  attachmentDocumentIds: z.array(z.string().uuid()).max(20).default([]),
};

export const createFilingSchema = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("intermediate"),
      ...filingBase,
      processNumber: cnjNumber,
    }),
    z.object({
      kind: z.literal("initial"),
      ...filingBase,
      /** Processo de origem do recurso ou ação de que este depende. */
      relatedProcessNumber: cnjNumber.or(z.literal("")).default(""),
      classCode: code("o código da classe processual"),
      subjectCode: code("o código do assunto principal"),
      extraSubjectCodes: z.array(code("um código de assunto")).max(10).default([]),
      localityCode: code("o código da comarca ou localidade"),
      competenceCode: code("o código da competência").or(z.literal("")).default(""),
      claimValueCents: z.number().int().min(0).max(100_000_000_000),
      secrecyLevel: z.number().int().min(0).max(5).default(0),
      freeJustice: z.boolean().default(false),
      plaintiffs: z.array(party).min(1, "Informe ao menos um autor.").max(20),
      defendants: z.array(party).min(1, "Informe ao menos um réu.").max(20),
    }),
  ])
  .refine((v) => v.attachmentDocumentIds.length === 0 || v.attachmentTypeCode !== "", {
    message: "Informe o código do tipo de anexo.",
    path: ["attachmentTypeCode"],
  });

/** Desfecho conferido no tribunal quando a resposta do envio se perdeu. */
export const resolveFilingSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("received"), protocol: z.string().trim().min(3).max(60) }),
  z.object({ outcome: z.literal("not_received") }),
  /** O próprio advogado protocolou no site do tribunal. */
  z.object({ outcome: z.literal("filed_manually"), protocol: z.string().trim().min(3).max(60) }),
]);

export const addCourtSchema = z.object({ court: slug });

export const sendFilingSchema = z.object({
  /** Autorização expressa do advogado responsável. */
  authorize: z.literal(true, {
    errorMap: () => ({ message: "O advogado responsável precisa autorizar o protocolo." }),
  }),
  confirm: z.object({ credits: z.number().int().min(0), priceCents: z.number().int().min(0) }),
  /** Certificado A1 usado só nesta assinatura; não é gravado. */
  certificate: z
    .object({ pfxBase64: z.string().min(100).max(60_000), password: z.string().max(200) })
    .optional(),
  /** Certificado guardado em "Minhas conexões". */
  certificateId: z.string().uuid().optional(),
});

export const trackFilingSchema = z.object({
  processNumber: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .refine((value) => value.length === 20, "O número do processo tem 20 dígitos.")
    .optional(),
  confirm: z
    .object({ credits: z.number().int().min(0), priceCents: z.number().int().min(0) })
    .optional(),
});

export const importDocumentSchema = z.object({ documentId: z.string().uuid() });
