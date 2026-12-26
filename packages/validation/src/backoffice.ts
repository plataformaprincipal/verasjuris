/** Sistema interno da empresa: campos, listas, integrações e textos do site. */
import { z } from "zod";
import { platformRoleKeySchema } from "./platform-admin.js";

export const FIELD_TYPES = {
  text: "Texto curto",
  longtext: "Texto longo",
  number: "Número",
  money: "Valor em reais",
  date: "Data",
  select: "Escolha",
  person: "Pessoa da equipe",
  checkbox: "Sim ou não",
  url: "Link",
  email: "E-mail",
  phone: "Telefone",
} as const;
export type FieldType = keyof typeof FIELD_TYPES;
const fieldTypes = Object.keys(FIELD_TYPES) as [FieldType, ...FieldType[]];

export type BackofficeField = {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  required?: boolean;
};

export const SECTIONS = {
  empresa: "Empresa",
  plataforma: "Plataforma",
  dinheiro: "Dinheiro",
  pessoas: "Pessoas",
  sistema: "Sistema",
} as const;
export type SectionKey = keyof typeof SECTIONS;
const sections = Object.keys(SECTIONS) as [SectionKey, ...SectionKey[]];

export const AREA_ICONS = [
  "folder",
  "megaphone",
  "calculator",
  "rocket",
  "briefcase",
  "server",
  "workflow",
  "handshake",
  "trending",
  "palette",
  "target",
  "users",
  "shield",
  "calendar",
  "heart",
] as const;

const name = (max: number) => z.string().trim().min(2, "Escreva um nome.").max(max);

export const areaInputSchema = z.object({
  name: name(40),
  description: z.string().trim().max(200).default(""),
  icon: z.enum(AREA_ICONS).default("folder"),
  section: z.enum(sections).default("empresa"),
  roles: z.array(platformRoleKeySchema).max(7).default([]),
});
export const areaPatchSchema = z
  .object({
    name: name(40),
    description: z.string().trim().max(200),
    icon: z.string().max(30),
    section: z.enum(sections),
    roles: z.array(platformRoleKeySchema).max(7),
    hidden: z.boolean(),
  })
  .partial();
export const orderSchema = z.object({ keys: z.array(z.string().max(60)).min(1).max(200) });

export const fieldInputSchema = z
  .object({
    /** Vazio = campo novo. */
    key: z
      .string()
      .regex(/^[a-z0-9_]{1,40}$/)
      .optional(),
    label: name(60),
    type: z.enum(fieldTypes),
    options: z.array(z.string().trim().min(1).max(60)).max(60).optional(),
    required: z.boolean().optional(),
  })
  .refine((field) => field.type !== "select" || (field.options?.length ?? 0) > 0, {
    message: "Escreva ao menos uma opção no campo de escolha.",
  });
export const listInputSchema = z.object({
  name: name(60),
  fields: z.array(fieldInputSchema).min(1, "A lista precisa de ao menos um campo.").max(40),
  /** Nome do campo de escolha que vira o quadro. */
  statusField: z.string().max(60).nullable().default(null),
});
/** Automação da lista: quando algo acontece, avisar alguém ou criar uma tarefa. */
export const ruleSchema = z.object({
  id: z.string().max(20).optional(),
  on: z.enum(["created", "stage", "due"]),
  stage: z.string().max(60).optional(),
  field: z.string().max(40).optional(),
  days: z.number().int().min(0).max(90).optional(),
  do: z.enum(["notify", "task"]),
  personField: z.string().max(40).optional(),
  text: name(160),
});
export const listPatchSchema = listInputSchema.partial().extend({
  /** Sem valor padrão aqui: não enviar a etapa não pode apagar a etapa. */
  statusField: z.string().max(60).nullable().optional(),
  rules: z.array(ruleSchema).max(20).optional(),
  archived: z.boolean().optional(),
});
export const recordInputSchema = z.object({
  values: z
    .record(z.string().max(40), z.unknown())
    .refine((v) => Object.keys(v).length <= 60, "Há campos demais."),
});
export const recordPatchSchema = recordInputSchema.partial().extend({
  archived: z.boolean().optional(),
});
export const recordQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  /** Etapa escolhida; "-" = sem etapa. */
  status: z.string().max(60).optional(),
  archived: z.enum(["1"]).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

/** O que cada integração pede. `secret` vai cifrado e nunca volta para a tela. */
export type ProviderField = {
  key: string;
  label: string;
  hint?: string;
  secret?: boolean;
  optional?: boolean;
  long?: boolean;
  initial?: string;
  options?: Record<string, string>;
};
export type ProviderDef = {
  name: string;
  /** ads: números de campanha · pull: traz registros · notify/out: avisa · in: recebe · system: do próprio VerasJuris */
  kind: "ads" | "pull" | "notify" | "out" | "in" | "system";
  purpose: string;
  guide: string[];
  docs?: string;
  fields: ProviderField[];
};

const version = (initial: string): ProviderField => ({
  key: "version",
  label: "Versão da API",
  hint: "Só troque se a plataforma avisar que esta foi desativada.",
  initial,
});
const serviceAccount: ProviderField = {
  key: "serviceAccount",
  label: "Arquivo JSON da conta de serviço",
  hint: "Cole o conteúdo inteiro do arquivo.",
  secret: true,
  long: true,
};

export const PROVIDERS = {
  meta_ads: {
    name: "Meta Ads (Facebook e Instagram)",
    kind: "ads",
    purpose: "Gasto, cliques e resultados por campanha. Permite pausar e reativar campanhas.",
    guide: [
      "No Gerenciador de Negócios, abra Usuários do sistema e gere um token com ads_read. Para pausar daqui, inclua ads_management.",
      "Copie o número da conta de anúncios.",
    ],
    docs: "https://developers.facebook.com/docs/marketing-apis/",
    fields: [
      { key: "token", label: "Token de acesso", secret: true },
      { key: "accountId", label: "Número da conta de anúncios" },
      version("v27.0"),
    ],
  },
  google_ads: {
    name: "Google Ads",
    kind: "ads",
    purpose: "Gasto, cliques e conversões por campanha.",
    guide: [
      "No Google Cloud, ative a Google Ads API, peça acesso Explorer e crie uma conta de serviço com chave JSON.",
      "No Google Ads, em Acesso e segurança, adicione o e-mail da conta de serviço.",
    ],
    docs: "https://developers.google.com/google-ads/api/docs/get-started/make-first-call",
    fields: [
      serviceAccount,
      { key: "accountId", label: "Número da conta do Google Ads" },
      {
        key: "managerId",
        label: "Número da conta de administrador",
        hint: "Só se você acessa por uma conta de administrador.",
        optional: true,
      },
      {
        key: "developerToken",
        label: "Token de desenvolvedor",
        hint: "Só para acessos antigos.",
        secret: true,
        optional: true,
      },
      version("v26"),
    ],
  },
  tiktok_ads: {
    name: "TikTok Ads",
    kind: "ads",
    purpose: "Gasto, cliques e conversões por campanha.",
    guide: ["No TikTok for Business, crie um app de Marketing API e autorize a sua conta."],
    docs: "https://business-api.tiktok.com/portal/docs",
    fields: [
      { key: "token", label: "Token de acesso", secret: true },
      { key: "accountId", label: "Número do anunciante" },
      version("v1.3"),
    ],
  },
  linkedin_ads: {
    name: "LinkedIn Ads",
    kind: "ads",
    purpose: "Gasto, cliques e conversões por campanha.",
    guide: [
      "No LinkedIn Developers, crie um app com acesso à Advertising API e gere um token com r_ads e r_ads_reporting.",
      "O token do LinkedIn vence. Quando vencer, avisamos e você cola outro.",
    ],
    docs: "https://learn.microsoft.com/en-us/linkedin/marketing/",
    fields: [
      { key: "token", label: "Token de acesso", secret: true },
      { key: "accountId", label: "Número da conta de anúncios" },
      version("202611"),
    ],
  },
  ga4: {
    name: "Google Analytics",
    kind: "ads",
    purpose: "Visitas e eventos principais do site, por campanha.",
    guide: [
      "No Google Cloud, ative a Google Analytics Data API e crie uma conta de serviço com chave JSON.",
      "No Analytics, em Gerenciamento de acesso, adicione o e-mail da conta de serviço como Leitor.",
    ],
    docs: "https://developers.google.com/analytics/devguides/reporting/data/v1",
    fields: [serviceAccount, { key: "accountId", label: "Número da propriedade" }],
  },
  slack: {
    name: "Slack",
    kind: "notify",
    purpose: "Avisa em um canal quando uma lista muda.",
    guide: ["No Slack, crie um Incoming Webhook para o canal e cole o endereço."],
    docs: "https://api.slack.com/messaging/webhooks",
    fields: [{ key: "url", label: "Endereço do webhook", secret: true }],
  },
  discord: {
    name: "Discord",
    kind: "notify",
    purpose: "Avisa em um canal quando uma lista muda.",
    guide: ["No canal, abra Integrações, crie um webhook e copie o endereço."],
    fields: [{ key: "url", label: "Endereço do webhook", secret: true }],
  },
  teams: {
    name: "Microsoft Teams",
    kind: "notify",
    purpose: "Avisa em um canal quando uma lista muda.",
    guide: ["No canal, abra Fluxos de trabalho, escolha receber webhook e copie o endereço."],
    fields: [{ key: "url", label: "Endereço do webhook", secret: true }],
  },
  webhook_out: {
    name: "Zapier, Make, n8n ou outro sistema (enviar)",
    kind: "out",
    purpose: "Envia cada mudança da lista para o endereço que você indicar.",
    guide: ["No outro sistema, crie um gatilho do tipo webhook e cole o endereço aqui."],
    fields: [{ key: "url", label: "Endereço que vai receber", secret: true }],
  },
  webhook_in: {
    name: "Zapier, Make, n8n ou outro sistema (receber)",
    kind: "in",
    purpose: "Cria ou atualiza registros quando o outro sistema enviar dados.",
    guide: [
      "Salve para receber um endereço secreto.",
      "No outro sistema, envie um POST em JSON. Use os nomes dos campos da lista. Mande id para atualizar em vez de repetir.",
    ],
    fields: [],
  },
  csv: {
    name: "Planilha publicada (Google Sheets ou CSV)",
    kind: "pull",
    purpose: "Traz as linhas de uma planilha a cada hora.",
    guide: [
      "No Google Sheets, use Arquivo, Compartilhar, Publicar na Web, formato CSV, e cole o link.",
      "Quem tiver o link vê a planilha. Não publique dados sigilosos.",
    ],
    fields: [
      { key: "url", label: "Link do CSV", secret: true },
      {
        key: "idPath",
        label: "Coluna que identifica cada linha",
        hint: "Por exemplo: código ou e-mail.",
      },
    ],
  },
  hubspot: {
    name: "HubSpot",
    kind: "pull",
    purpose: "Traz os contatos.",
    guide: ["No HubSpot, crie um app privado com leitura de contatos e copie o token."],
    docs: "https://developers.hubspot.com/docs/api/crm/contacts",
    fields: [{ key: "token", label: "Token do app privado", secret: true }],
  },
  pipedrive: {
    name: "Pipedrive",
    kind: "pull",
    purpose: "Traz os negócios.",
    guide: ["No Pipedrive, abra Preferências pessoais, API, e copie o token."],
    docs: "https://developers.pipedrive.com/docs/api/v1",
    fields: [{ key: "token", label: "Token da API", secret: true }],
  },
  github: {
    name: "GitHub",
    kind: "pull",
    purpose: "Traz as issues de um repositório.",
    guide: ["No GitHub, crie um token de acesso só com leitura de Issues."],
    docs: "https://docs.github.com/rest/issues",
    fields: [
      { key: "token", label: "Token de acesso", secret: true },
      { key: "accountId", label: "Repositório", hint: "No formato dono/repositorio." },
    ],
  },
  trello: {
    name: "Trello",
    kind: "pull",
    purpose: "Traz os cartões de um quadro.",
    guide: ["Em trello.com/power-ups/admin, gere a chave e o token."],
    docs: "https://developer.atlassian.com/cloud/trello/rest/",
    fields: [
      { key: "apiKey", label: "Chave", secret: true },
      { key: "token", label: "Token", secret: true },
      { key: "accountId", label: "Código do quadro", hint: "Está no endereço do quadro." },
    ],
  },
  api: {
    name: "Outra API",
    kind: "pull",
    purpose: "Traz registros de qualquer sistema com API em JSON.",
    guide: ["Consulte a documentação do sistema para saber o endereço e a chave."],
    fields: [
      { key: "url", label: "Endereço da consulta", hint: "Precisa começar com https." },
      { key: "header", label: "Cabeçalho da chave", initial: "Authorization", optional: true },
      {
        key: "token",
        label: "Valor da chave",
        hint: "Inclua Bearer se o sistema pedir.",
        secret: true,
        optional: true,
      },
      {
        key: "itemsPath",
        label: "Onde fica a lista na resposta",
        hint: "Por exemplo: data.items. Deixe vazio se a resposta já é a lista.",
        optional: true,
      },
      { key: "idPath", label: "Campo que identifica cada item", initial: "id" },
    ],
  },
  sistema: {
    name: "VerasJuris",
    kind: "system",
    purpose: "Preenche a lista com o que acontece no próprio sistema.",
    guide: ["Os registros novos entram sozinhos a cada cinco minutos."],
    fields: [
      {
        key: "source",
        label: "O que trazer",
        options: {
          orders: "Vendas pagas",
          refunds: "Reembolsos",
          accounts: "Contas novas",
          proposals: "Pedidos de proposta",
        },
        initial: "orders",
      },
    ],
  },
} as const satisfies Record<string, ProviderDef>;
export type ProviderKey = keyof typeof PROVIDERS;
const providers = Object.keys(PROVIDERS) as [ProviderKey, ...ProviderKey[]];
export const providerDef = (key: string): ProviderDef | undefined =>
  (PROVIDERS as Record<string, ProviderDef>)[key];

const fieldValues = z.record(z.string().max(40), z.string().max(12_000));
const mapping = z.record(z.string().max(40), z.string().trim().max(200));
export const connectionInputSchema = z.object({
  provider: z.enum(providers),
  name: name(60),
  listId: z.uuid().nullable().default(null),
  fields: fieldValues.default({}),
  mapping: mapping.default({}),
});
export const connectionPatchSchema = z
  .object({
    name: name(60),
    listId: z.uuid().nullable(),
    fields: fieldValues,
    mapping,
    paused: z.boolean(),
  })
  .partial();
export const campaignActionSchema = z.object({
  action: z.enum(["pause", "activate"]),
  /** Ligar campanha gasta dinheiro: a tela confirma antes. */
  confirm: z.literal(true),
});

/* —— Site e empresa —— */

const optionalEmail = z.union([z.literal(""), z.email("E-mail inválido.").max(200)]);
const optionalLink = z.union([
  z.literal(""),
  z.url({ protocol: /^https$/, error: "Use um link que comece com https." }).max(300),
]);
const trackingId = (pattern: RegExp, example: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || pattern.test(v), `Formato esperado: ${example}.`)
    .default("");
export const siteSettingsSchema = z.object({
  company: z
    .object({
      legalName: z.string().trim().max(160).default(""),
      cnpj: z.string().trim().max(20).default(""),
      supportEmail: optionalEmail.default(""),
      privacyEmail: optionalEmail.default(""),
      dpoName: z.string().trim().max(120).default(""),
      forum: z.string().trim().max(80).default(""),
      phone: z.string().trim().max(30).default(""),
    })
    .prefault({}),
  home: z
    .object({
      title: z.string().trim().max(90).default(""),
      lead: z.string().trim().max(240).default(""),
      button: z.string().trim().max(40).default(""),
      notice: z.string().trim().max(160).default(""),
      noticeLink: z
        .string()
        .trim()
        .max(300)
        .refine((v) => v === "" || /^(\/(?!\/)|https:\/\/)/.test(v), "Use / ou https://.")
        .default(""),
      faq: z
        .array(
          z.object({
            question: z.string().trim().min(3).max(140),
            answer: z.string().trim().min(3).max(800),
          }),
        )
        .max(20)
        .default([]),
    })
    .prefault({}),
  social: z
    .object({
      instagram: optionalLink.default(""),
      linkedin: optionalLink.default(""),
      facebook: optionalLink.default(""),
      youtube: optionalLink.default(""),
      tiktok: optionalLink.default(""),
    })
    .prefault({}),
  tracking: z
    .object({
      ga4: trackingId(/^G-[A-Z0-9]{4,20}$/, "G-XXXXXXX"),
      googleAds: trackingId(/^AW-\d{6,15}$/, "AW-123456789"),
      meta: trackingId(/^\d{8,20}$/, "só números"),
      tiktok: trackingId(/^[A-Z0-9]{10,30}$/, "letras maiúsculas e números"),
      linkedin: trackingId(/^\d{4,12}$/, "só números"),
    })
    .prefault({}),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

/* —— Pessoas —— */

export const userNameSchema = z.object({ displayName: name(120) });
export const orgNameSchema = z.object({ name: name(160) });
export const staffPatchSchema = z
  .object({
    roleKey: platformRoleKeySchema,
    status: z.enum(["active", "suspended", "revoked"]),
  })
  .partial()
  .refine((v) => v.roleKey || v.status, "Escolha o que mudar.");
export const postModerationSchema = z.object({
  action: z.enum(["remove", "restore"]),
  reason: z.string().trim().min(5, "Explique em ao menos 5 letras.").max(500),
});
