/**
 * Catálogo comercial canônico VerasJuris — versão 2026-09.
 * Fonte operacional: prompt mestre (set/2026). PDFs oficiais presentes em Downloads
 * mas texto embutido não parseável neste ambiente (image/compressed).
 *
 * Preços em centavos BRL. Compra live = Fase 2+ (homologationStatus ≠ purchase-ready).
 */
import { z } from "zod";
import { KIT_KEYS, KITS } from "./case-story.js";
import { AI_MODULES, moduleFeature } from "./ai-modules.js";
import { JUDGE_FEATURE, JUDGE_SKU, PETITION_FEATURE, PETITION_SKU } from "./jurimetry.js";
import {
  LISTEN_FEATURE,
  LISTEN_MINUTES,
  LISTEN_ONCE_FEATURE,
  LISTEN_ONCE_SKU,
  LISTEN_SKU,
  PRACTICE_FEATURE,
  PRACTICE_SKU,
} from "./practice.js";
import { SERVICE_TEMPLATES } from "./services.js";
import {
  STRATEGIC_PLAN_FEATURE,
  STRATEGIC_PLANS,
  STRATEGIC_TOOLS,
  toolFeature,
  toolSku,
  TWIN_LIMIT,
} from "./strategic.js";

export const COMMERCIAL_VERSION = "2026-09" as const;
/** Mude ao editar o catálogo: a produção sincroniza sozinha quando este valor é novo. */
export const CATALOG_REVISION = "2026-12-27.1";

export const COMMERCIAL_TYPES = [
  "plan",
  "addon",
  "ai_credit_pack",
  "ai_module",
  "service",
  "api_package",
  "white_label",
  "enterprise",
  "marketplace_fee",
  "case_kit",
  "study",
  "course",
  "filing",
  "practice",
  "strategic",
] as const;

export const HOMOLOGATION_STATUSES = [
  "catalog_only",
  "partial",
  "not_implemented",
  "homologated",
] as const;

export const PRICE_MODES = ["fixed", "starting_at", "proposal"] as const;

export const COMMERCIAL_BILLING_INTERVALS = [
  "monthly",
  "yearly",
  "one_time",
  "per_session",
  "per_cycle",
] as const;

/** Maps to monetization_product_type (incl. additive enum values). */
export const CATALOG_PRODUCT_TYPES = [
  "subscription",
  "one_time_service",
  "ai_credit_pack",
  "api_package",
  "license",
  "white_label_setup",
  "technology_fee",
  "addon",
  "ai_module",
  "other",
] as const;

export const MARKETPLACE_COMMISSION_RULES = [
  { category: "digital_courses", bps: 1500, note: "Cursos e produtos digitais: 15%" },
  { category: "non_legal_services", bps: 1000, note: "Serviços não jurídicos: 10%" },
  { category: "legal_fees", bps: 0, note: "Honorários advocatícios: 0% (OAB-safe)" },
] as const;

export const ANNUAL_DISCOUNT_BPS = 1500; // 15%
export const LAUNCH_DISCOUNT_BPS_CAP = 2000; // até 20% — não acumular automaticamente

export type CommercialType = (typeof COMMERCIAL_TYPES)[number];
export type HomologationStatus = (typeof HOMOLOGATION_STATUSES)[number];
export type PriceMode = (typeof PRICE_MODES)[number];
export type CommercialBillingInterval = (typeof COMMERCIAL_BILLING_INTERVALS)[number];
export type CatalogProductType = (typeof CATALOG_PRODUCT_TYPES)[number];

export type CommercialEntitlementDef = {
  featureKey: string;
  limitType: "boolean" | "count" | "amount_cents" | "unlimited" | "storage" | "rate" | "credit";
  limitValue?: number | null;
};

export type CommercialSkuDefinition = {
  sku: string;
  name: string;
  description: string;
  commercialType: CommercialType;
  productType: CatalogProductType;
  planTier?: "individual" | "professional" | "office" | "business" | "enterprise" | "white_label";
  planTarget?: "user" | "professional" | "organization" | "enterprise" | "partner";
  /** Centavos; 0 + priceMode proposal = sob consulta. */
  amountCents: number;
  currency: "BRL";
  interval: CommercialBillingInterval | null;
  priceMode: PriceMode;
  requiresProposal: boolean;
  franchises?: Record<string, number | string | boolean>;
  entitlements?: CommercialEntitlementDef[];
  placementPaths: string[];
  dependencies?: string[];
  cancelPolicyKey: string;
  refundPolicyKey: string;
  homologationStatus: HomologationStatus;
  public: boolean;
  creditsGranted?: number;
  sortOrder: number;
};

const brl = (reais: number) => Math.round(reais * 100);

const POLICY = {
  cancelSubscription: "cancel_end_of_period_v1",
  refundCredits: "credit_pack_refund_12m_v1",
  refundService: "service_milestone_refund_v1",
  proposalOnly: "proposal_no_self_serve_v1",
  addonCancel: "addon_cancel_end_of_period_v1",
} as const;

function plan(
  partial: Omit<
    CommercialSkuDefinition,
    | "commercialType"
    | "productType"
    | "currency"
    | "cancelPolicyKey"
    | "refundPolicyKey"
    | "homologationStatus"
    | "public"
    | "requiresProposal"
  > &
    Partial<
      Pick<
        CommercialSkuDefinition,
        "homologationStatus" | "public" | "cancelPolicyKey" | "refundPolicyKey" | "requiresProposal"
      >
    >,
): CommercialSkuDefinition {
  const { requiresProposal, homologationStatus, public: isPublic, ...rest } = partial;
  return {
    commercialType: "plan",
    productType: "subscription",
    currency: "BRL",
    cancelPolicyKey: POLICY.cancelSubscription,
    refundPolicyKey: POLICY.cancelSubscription,
    homologationStatus: homologationStatus ?? "catalog_only",
    public: isPublic ?? true,
    requiresProposal: requiresProposal ?? false,
    ...rest,
  };
}

/** Legacy seed keys superseded by PLAN_* — deactivated on sync. */
export const LEGACY_PLAN_KEYS = [
  "plan_individual",
  "plan_professional",
  "plan_office",
  "plan_business",
  "plan_enterprise",
  "plan_white_label",
] as const;

export const COMMERCIAL_CATALOG: CommercialSkuDefinition[] = [
  /* ─── Planos gratuitos ─── */
  plan({
    sku: "PLAN_CIDADAO_LIVRE",
    name: "Cidadão Livre",
    description:
      "Conta, perfil, documentos, triagem, chat limitado, marketplace, alertas básicos e ferramentas gratuitas.",
    planTier: "individual",
    planTarget: "user",
    amountCents: 0,
    interval: "monthly",
    priceMode: "fixed",
    franchises: {
      chatLimited: true,
      marketplaceBrowse: true,
      basicAlerts: true,
    },
    entitlements: [
      { featureKey: "juris_one.public_chat", limitType: "boolean", limitValue: 1 },
      { featureKey: "marketplace.browse", limitType: "boolean", limitValue: 1 },
    ],
    placementPaths: ["/", "/planos", "/app/perfil"],
    sortOrder: 10,
    homologationStatus: "homologated",
  }),
  plan({
    sku: "PLAN_PROFISSIONAL_LIVRE",
    name: "Profissional Livre",
    description:
      "1 usuário, até 15 clientes, 10 casos, 5 processos monitorados, 2 GB, 30 ops leves de IA/mês (orçamento), agenda e perfil profissional.",
    planTier: "professional",
    planTarget: "professional",
    amountCents: 0,
    interval: "monthly",
    priceMode: "fixed",
    franchises: {
      users: 1,
      activeClients: 15,
      cases: 10,
      monitoredProcesses: 5,
      storageGb: 2,
      lightAiOpsMonthly: 30,
      ownTemplates: 5,
    },
    entitlements: [
      { featureKey: "seats", limitType: "count", limitValue: 1 },
      { featureKey: "clients.active", limitType: "count", limitValue: 15 },
      { featureKey: "matters.active", limitType: "count", limitValue: 10 },
      { featureKey: "processes.active", limitType: "count", limitValue: 10 },
      { featureKey: "processes.monitored", limitType: "count", limitValue: 5 },
      { featureKey: "storage.gb", limitType: "storage", limitValue: 2 },
      { featureKey: "ai.light_ops_monthly", limitType: "credit", limitValue: 30 },
    ],
    placementPaths: ["/", "/planos", "/app/perfil", "/app/juris-one"],
    sortOrder: 20,
    homologationStatus: "homologated",
  }),

  /* ─── Planos pagos ─── */
  plan({
    sku: "PLAN_CIDADAO_PLUS",
    homologationStatus: "homologated",
    name: "Cidadão Plus",
    description: "10 processos, 5 GB, 500 créditos mensais.",
    planTier: "individual",
    planTarget: "user",
    amountCents: brl(29.9),
    interval: "monthly",
    priceMode: "fixed",
    franchises: { processes: 10, storageGb: 5, creditsMonthly: 500 },
    entitlements: [
      { featureKey: "processes.active", limitType: "count", limitValue: 10 },
      { featureKey: "storage.gb", limitType: "storage", limitValue: 5 },
      { featureKey: "ai.credits_monthly", limitType: "credit", limitValue: 500 },
    ],
    placementPaths: ["/", "/planos", "/app/perfil"],
    sortOrder: 30,
  }),
  plan({
    sku: "PLAN_ESTUDANTE",
    homologationStatus: "homologated",
    name: "Estudante",
    description: "Tutor Veras Estudos, simulados com correção, 5 GB, 800 créditos mensais.",
    planTier: "individual",
    planTarget: "user",
    amountCents: brl(39.9),
    interval: "monthly",
    priceMode: "fixed",
    franchises: {
      studyTutor: true,
      simulations: true,
      storageGb: 5,
      creditsMonthly: 800,
    },
    entitlements: [
      { featureKey: "education.tutor", limitType: "boolean", limitValue: 1 },
      { featureKey: moduleFeature("AI_ESTUDOS"), limitType: "boolean", limitValue: 1 },
      { featureKey: "storage.gb", limitType: "storage", limitValue: 5 },
      { featureKey: "ai.credits_monthly", limitType: "credit", limitValue: 800 },
    ],
    placementPaths: ["/", "/planos", "/educacao", "/app/perfil"],
    sortOrder: 40,
  }),
  plan({
    sku: "PLAN_PRO_INDIVIDUAL",
    homologationStatus: "homologated",
    name: "Profissional Individual",
    description: "1 usuário, 200 processos ativos, 100 monitorados, 20 GB, 1.500 créditos mensais.",
    planTier: "professional",
    planTarget: "professional",
    amountCents: brl(129.9),
    interval: "monthly",
    priceMode: "fixed",
    franchises: {
      users: 1,
      activeProcesses: 200,
      monitoredProcesses: 100,
      storageGb: 20,
      creditsMonthly: 1500,
    },
    entitlements: [
      { featureKey: "seats", limitType: "count", limitValue: 1 },
      { featureKey: "processes.active", limitType: "count", limitValue: 200 },
      { featureKey: "processes.monitored", limitType: "count", limitValue: 100 },
      { featureKey: "storage.gb", limitType: "storage", limitValue: 20 },
      { featureKey: "ai.credits_monthly", limitType: "credit", limitValue: 1500 },
    ],
    placementPaths: ["/", "/planos", "/app/perfil", "/app/juris-one"],
    sortOrder: 50,
  }),
  plan({
    sku: "PLAN_ESSENCIAL",
    homologationStatus: "homologated",
    name: "Escritório Essencial",
    description: "5 usuários, 500 processos, 300 monitorados, 50 GB, 5.000 créditos mensais.",
    planTier: "office",
    planTarget: "organization",
    amountCents: brl(349.9),
    interval: "monthly",
    priceMode: "fixed",
    franchises: {
      users: 5,
      processes: 500,
      monitoredProcesses: 300,
      storageGb: 50,
      creditsMonthly: 5000,
    },
    entitlements: [
      { featureKey: "seats", limitType: "count", limitValue: 5 },
      { featureKey: "processes.active", limitType: "count", limitValue: 500 },
      { featureKey: "processes.monitored", limitType: "count", limitValue: 300 },
      { featureKey: "storage.gb", limitType: "storage", limitValue: 50 },
      { featureKey: "ai.credits_monthly", limitType: "credit", limitValue: 5000 },
    ],
    placementPaths: ["/", "/planos", "/app/financeiro/planos"],
    sortOrder: 60,
  }),
  plan({
    sku: "PLAN_PROFISSIONAL",
    homologationStatus: "homologated",
    name: "Escritório Profissional",
    description:
      "15 usuários, 2.000 processos, 1.000 monitorados, 250 GB, 15.000 créditos mensais.",
    planTier: "office",
    planTarget: "organization",
    amountCents: brl(749.9),
    interval: "monthly",
    priceMode: "fixed",
    franchises: {
      users: 15,
      processes: 2000,
      monitoredProcesses: 1000,
      storageGb: 250,
      creditsMonthly: 15000,
    },
    entitlements: [
      { featureKey: "seats", limitType: "count", limitValue: 15 },
      { featureKey: "processes.active", limitType: "count", limitValue: 2000 },
      { featureKey: "processes.monitored", limitType: "count", limitValue: 1000 },
      { featureKey: "storage.gb", limitType: "storage", limitValue: 250 },
      { featureKey: "ai.credits_monthly", limitType: "credit", limitValue: 15000 },
    ],
    placementPaths: ["/", "/planos", "/app/financeiro/planos"],
    sortOrder: 70,
  }),
  plan({
    sku: "PLAN_AVANCADO",
    homologationStatus: "homologated",
    name: "Escritório Avançado",
    description: "40 usuários, 6.000 processos, 3.000 monitorados, 1 TB, 50.000 créditos mensais.",
    planTier: "office",
    planTarget: "organization",
    amountCents: brl(1499.9),
    interval: "monthly",
    priceMode: "fixed",
    franchises: {
      users: 40,
      processes: 6000,
      monitoredProcesses: 3000,
      storageGb: 1024,
      creditsMonthly: 50000,
    },
    entitlements: [
      { featureKey: "seats", limitType: "count", limitValue: 40 },
      { featureKey: "processes.active", limitType: "count", limitValue: 6000 },
      { featureKey: "processes.monitored", limitType: "count", limitValue: 3000 },
      { featureKey: "storage.gb", limitType: "storage", limitValue: 1024 },
      { featureKey: "ai.credits_monthly", limitType: "credit", limitValue: 50000 },
    ],
    placementPaths: ["/", "/planos", "/app/financeiro/planos"],
    sortOrder: 80,
  }),
  plan({
    sku: "PLAN_EMPRESARIAL",
    name: "Jurídico Empresarial",
    description:
      "Para departamento jurídico. Usuários, limites e implantação combinados na proposta.",
    homologationStatus: "homologated",
    planTier: "business",
    planTarget: "organization",
    amountCents: brl(2490),
    interval: "monthly",
    priceMode: "starting_at",
    requiresProposal: true,
    placementPaths: ["/", "/planos", "/empresarial"],
    sortOrder: 90,
  }),
  plan({
    sku: "PLAN_ASSOCIACOES",
    name: "Associações e Sindicatos",
    description: "Para associações e sindicatos. Usuários e limites combinados na proposta.",
    homologationStatus: "homologated",
    planTier: "business",
    planTarget: "organization",
    amountCents: brl(1990),
    interval: "monthly",
    priceMode: "starting_at",
    requiresProposal: true,
    placementPaths: ["/", "/planos", "/empresarial"],
    sortOrder: 100,
  }),
  plan({
    sku: "PLAN_CORPORATIVO",
    name: "Corporativo e Governo",
    description:
      "Para grandes empresas e governo. Limites, prazos e implantação combinados na proposta.",
    homologationStatus: "homologated",
    planTier: "enterprise",
    planTarget: "enterprise",
    amountCents: brl(5000),
    interval: "monthly",
    priceMode: "starting_at",
    requiresProposal: true,
    placementPaths: ["/", "/planos", "/empresarial", "/api"],
    sortOrder: 110,
  }),

  /* ─── Adicionais ─── */
  ...(
    [
      ["ADDON_USER", "Usuário adicional", "Mais uma pessoa na sua equipe.", 49, "seats", 1],
      [
        "ADDON_MONITOR_100",
        "100 monitoramentos",
        "Mais 100 processos e OABs acompanhados.",
        29,
        "processes.monitored",
        100,
      ],
      [
        "ADDON_MONITOR_500",
        "500 monitoramentos",
        "Mais 500 processos e OABs acompanhados.",
        99,
        "processes.monitored",
        500,
      ],
      [
        "ADDON_MONITOR_1000",
        "1.000 monitoramentos",
        "Mais 1.000 processos e OABs acompanhados.",
        169,
        "processes.monitored",
        1000,
      ],
      [
        "ADDON_STORAGE_100GB",
        "100 GB adicionais",
        "Mais espaço para os seus documentos.",
        39,
        "storage.gb",
        100,
      ],
    ] as const
  ).map(
    ([sku, name, description, reais, featureKey, limitValue], i): CommercialSkuDefinition => ({
      sku,
      name,
      description,
      commercialType: "addon",
      productType: "addon",
      amountCents: brl(reais),
      currency: "BRL",
      interval: "monthly",
      priceMode: "fixed",
      requiresProposal: false,
      entitlements: [
        {
          featureKey,
          limitType: featureKey === "storage.gb" ? "storage" : "count",
          limitValue,
        },
      ],
      placementPaths: ["/planos", "/app/assinatura"],
      cancelPolicyKey: POLICY.addonCancel,
      refundPolicyKey: POLICY.addonCancel,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 200 + i,
    }),
  ),
  ...KIT_KEYS.map(
    (key, i): CommercialSkuDefinition => ({
      sku: KITS[key].sku,
      name: KITS[key].name,
      description: KITS[key].text,
      commercialType: "case_kit",
      productType: "one_time_service",
      amountCents: brl([29.9, 79.9, 149.9][i]!),
      currency: "BRL",
      interval: "one_time",
      priceMode: "fixed",
      requiresProposal: false,
      entitlements: [{ featureKey: KITS[key].feature, limitType: "count", limitValue: 1 }],
      placementPaths: ["/planos", "/app/meu-caso"],
      cancelPolicyKey: POLICY.refundService,
      refundPolicyKey: POLICY.refundService,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 240 + i,
    }),
  ),
  {
    sku: "ADDON_ACOMPANHAMENTO",
    name: "Acompanhamento do caso",
    description: "Mais 3 processos acompanhados, com aviso de andamento e de prazo.",
    commercialType: "addon",
    productType: "addon",
    amountCents: brl(14.9),
    currency: "BRL",
    interval: "monthly",
    priceMode: "fixed",
    requiresProposal: false,
    placementPaths: ["/planos", "/app/meu-caso"],
    cancelPolicyKey: POLICY.addonCancel,
    refundPolicyKey: POLICY.addonCancel,
    homologationStatus: "homologated",
    entitlements: [{ featureKey: "processes.monitored", limitType: "count", limitValue: 3 }],
    public: true,
    sortOrder: 245,
  },
  ...(
    [
      [
        "STUDY_ENT_AREA",
        "Entendimentos de uma área",
        "Decisões novas do STJ na área que você escolher, com número, data e link.",
        14.9,
        [["insights.areas", "count"]],
      ],
      [
        "STUDY_ENT_TODAS",
        "Entendimentos de todas as áreas",
        "Decisões novas do STJ em todas as áreas, com busca, número, data e link.",
        39.9,
        [["insights.all", "boolean"]],
      ],
      [
        "STUDY_INSTITUICAO",
        "Faculdades e cursos",
        "Preço por aluno, com o mínimo de 50. Inclui acesso da turma, trilhas à venda e entendimentos.",
        9.9,
        [
          ["seats", "count"],
          ["insights.all", "boolean"],
          ["study.all", "boolean"],
        ],
      ],
    ] as const
  ).map(
    ([sku, name, description, reais, features], i): CommercialSkuDefinition => ({
      sku,
      name,
      description,
      commercialType: "study",
      productType: "addon",
      amountCents: brl(reais),
      currency: "BRL",
      interval: "monthly",
      priceMode: "fixed",
      requiresProposal: false,
      entitlements: features.map(([featureKey, limitType]) => ({
        featureKey,
        limitType,
        limitValue: 1,
      })),
      placementPaths: ["/educacao", "/planos"],
      cancelPolicyKey: POLICY.addonCancel,
      refundPolicyKey: POLICY.addonCancel,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 250 + i,
    }),
  ),
  ...(
    [
      [
        "ADDON_LEILOES",
        "Alertas e busca de leilões",
        "Leilões públicos e de leiloeiros parceiros, com busca por palavra e estado e aviso diário.",
        29.9,
        "notices.auctions",
      ],
      [
        "ADDON_LICITACOES",
        "Alertas e busca de licitações",
        "Licitações abertas do PNCP, com busca por palavra e estado e aviso diário.",
        49.9,
        "notices.tenders",
      ],
      [
        "ADDON_LEILOEIRO",
        "Leiloeiro parceiro",
        "Publique seus lotes na busca de leilões. Exige matrícula na Junta Comercial conferida.",
        199.9,
        "auctioneer.publish",
      ],
    ] as const
  ).map(
    ([sku, name, description, reais, featureKey], i): CommercialSkuDefinition => ({
      sku,
      name,
      description,
      commercialType: "addon",
      productType: "addon",
      amountCents: brl(reais),
      currency: "BRL",
      interval: "monthly",
      priceMode: "fixed",
      requiresProposal: false,
      entitlements: [{ featureKey, limitType: "boolean", limitValue: 1 }],
      placementPaths: ["/planos", "/app/leiloes/buscar"],
      cancelPolicyKey: POLICY.addonCancel,
      refundPolicyKey: POLICY.addonCancel,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 250 + i,
    }),
  ),
  {
    sku: "SERVICO_EXTRAJUDICIAL",
    name: "Serviço extrajudicial",
    description: "Cobrança de um pedido extrajudicial, no valor aceito pelo cliente.",
    commercialType: "filing",
    productType: "one_time_service",
    amountCents: 0,
    currency: "BRL",
    interval: "one_time",
    priceMode: "proposal",
    requiresProposal: true,
    placementPaths: ["/app/extrajudicial"],
    cancelPolicyKey: POLICY.refundService,
    refundPolicyKey: POLICY.refundService,
    homologationStatus: "homologated",
    public: true,
    sortOrder: 990,
  },
  /* ─── Escritório: preço cobre IA, taxa de pagamento e impostos, com margem ─── */
  ...(
    [
      [
        PRACTICE_SKU,
        "GestaoJuris",
        "Radar de jurisprudência, peças, fluxogramas, agenda, prazos, processos, clientes e financeiro, em uma mensalidade.",
        249.9,
        "monthly",
        [
          [PRACTICE_FEATURE, "boolean", 1],
          ["insights.all", "boolean", 1],
          [moduleFeature("AI_PECAS"), "boolean", 1],
          ["clients.active", "unlimited", null],
          ["matters.active", "unlimited", null],
          ["processes.active", "count", 500],
          ["processes.monitored", "count", 200],
          ["storage.gb", "storage", 30],
          ["ai.credits_monthly", "credit", 2_000],
        ],
      ],
      [
        LISTEN_SKU,
        "Fixador de casos",
        "Escuta atendimentos, audiências, negociações e despachos, sugere perguntas por texto e entrega a estratégia. 15 horas por mês.",
        179.9,
        "monthly",
        [[LISTEN_FEATURE, "count", LISTEN_MINUTES]],
      ],
      [
        LISTEN_ONCE_SKU,
        "Fixador de casos: um encontro",
        "Um encontro de até 3 horas, com sugestões ao vivo, transcrição e estratégia.",
        49.9,
        "one_time",
        [[LISTEN_ONCE_FEATURE, "count", 1]],
      ],
      [
        JUDGE_SKU,
        "Jurimetria por pessoa",
        "Relatório e card de estratégia sobre juiz, ministro, conselheiro, promotor, procurador, defensor, perito ou advogado, com decisões públicas.",
        149.9,
        "one_time",
        [[JUDGE_FEATURE, "count", 1]],
      ],
      [
        PETITION_SKU,
        "Petição voltada ao juízo",
        "A peça do seu caso escrita para quem vai decidir, a partir de um relatório de jurimetria.",
        99.9,
        "one_time",
        [[PETITION_FEATURE, "count", 1]],
      ],
    ] as const
  ).map(
    ([sku, name, description, reais, interval, features], i): CommercialSkuDefinition => ({
      sku,
      name,
      description,
      commercialType: "practice",
      productType: interval === "monthly" ? "addon" : "one_time_service",
      amountCents: brl(reais),
      currency: "BRL",
      interval,
      priceMode: "fixed",
      requiresProposal: false,
      entitlements: features.map(([featureKey, limitType, limitValue]) => ({
        featureKey,
        limitType,
        limitValue,
      })),
      placementPaths: ["/planos", "/app/gestao"],
      cancelPolicyKey: interval === "monthly" ? POLICY.addonCancel : POLICY.refundService,
      refundPolicyKey: interval === "monthly" ? POLICY.addonCancel : POLICY.refundService,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 150 + i,
    }),
  ),
  ...[
    ...STRATEGIC_PLANS.map(([sku, name, runs, reais]) => ({
      sku: sku as string,
      name: name as string,
      description: `${runs} análises por mês em qualquer ferramenta, com jurimetria, central e painel de oportunidades.`,
      reais: reais as number,
      monthly: true,
      feature: STRATEGIC_PLAN_FEATURE,
      value: runs as number,
    })),
    ...STRATEGIC_TOOLS.map((tool) => ({
      sku: toolSku(tool.key),
      name: tool.name,
      description: tool.text,
      reais: tool.priceReais,
      monthly: tool.key === "twin",
      feature: toolFeature(tool.key),
      value: tool.key === "twin" ? TWIN_LIMIT : 1,
    })),
  ].map(
    (item, i): CommercialSkuDefinition => ({
      sku: item.sku,
      name: item.name,
      description: item.description,
      commercialType: "strategic",
      productType: item.monthly ? "addon" : "one_time_service",
      amountCents: brl(item.reais),
      currency: "BRL",
      interval: item.monthly ? "monthly" : "one_time",
      priceMode: "fixed",
      requiresProposal: false,
      entitlements: [{ featureKey: item.feature, limitType: "count", limitValue: item.value }],
      placementPaths: ["/planos", "/app/estrategia"],
      cancelPolicyKey: item.monthly ? POLICY.addonCancel : POLICY.refundService,
      refundPolicyKey: item.monthly ? POLICY.addonCancel : POLICY.refundService,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 170 + i,
    }),
  ),
  {
    sku: "ADDON_SUPPORT_PREMIUM",
    name: "Suporte Premium",
    description: "Seu atendimento vai para o começo da fila e avisa a equipe na hora, por e-mail.",
    commercialType: "addon",
    productType: "addon",
    amountCents: brl(699),
    currency: "BRL",
    interval: "monthly",
    priceMode: "fixed",
    requiresProposal: false,
    placementPaths: ["/planos", "/suporte"],
    cancelPolicyKey: POLICY.addonCancel,
    refundPolicyKey: POLICY.addonCancel,
    homologationStatus: "homologated",
    entitlements: [{ featureKey: "support.priority", limitType: "boolean", limitValue: 1 }],
    public: true,
    sortOrder: 209,
  },
  {
    sku: "ADDON_CSM",
    name: "Gerente de sucesso dedicado",
    description:
      "Uma pessoa da equipe acompanha a sua conta. Encontros e tarefas combinados na proposta.",
    commercialType: "addon",
    productType: "addon",
    amountCents: brl(1490),
    currency: "BRL",
    interval: "monthly",
    priceMode: "starting_at",
    requiresProposal: true,
    placementPaths: ["/planos", "/suporte"],
    cancelPolicyKey: POLICY.proposalOnly,
    refundPolicyKey: POLICY.proposalOnly,
    homologationStatus: "homologated",
    entitlements: [{ featureKey: "support.priority", limitType: "boolean", limitValue: 1 }],
    public: true,
    sortOrder: 210,
  },
  {
    sku: "ADDON_SPONSORED",
    name: "Destaque patrocinado",
    description:
      "Um anúncio seu no topo do marketplace, com a etiqueta Patrocinado. Não vale para serviço de advocacia.",
    commercialType: "marketplace_fee",
    productType: "addon",
    amountCents: brl(79),
    currency: "BRL",
    interval: "monthly",
    priceMode: "starting_at",
    requiresProposal: false,
    placementPaths: ["/marketplace", "/app/perfil", "/planos"],
    cancelPolicyKey: POLICY.addonCancel,
    refundPolicyKey: POLICY.addonCancel,
    homologationStatus: "homologated",
    entitlements: [{ featureKey: "marketplace.sponsored", limitType: "count", limitValue: 1 }],
    public: false,
    sortOrder: 220,
  },
  {
    sku: "ADDON_MARKETPLACE_PRO",
    name: "Marketplace Profissional",
    description:
      "Desempenho de cada anúncio, aviso na hora de pedidos da sua área e 3 destaques inclusos. O destaque não vale para serviço de advocacia.",
    commercialType: "marketplace_fee",
    productType: "addon",
    amountCents: brl(199),
    currency: "BRL",
    interval: "monthly",
    priceMode: "fixed",
    requiresProposal: false,
    placementPaths: ["/marketplace", "/app/perfil", "/planos"],
    cancelPolicyKey: POLICY.addonCancel,
    refundPolicyKey: POLICY.addonCancel,
    homologationStatus: "homologated",
    entitlements: [
      { featureKey: "marketplace.pro", limitType: "boolean", limitValue: 1 },
      { featureKey: "marketplace.sponsored", limitType: "count", limitValue: 3 },
    ],
    public: false,
    sortOrder: 230,
  },

  /* ─── Pacotes de créditos ─── */
  ...(
    [
      ["CREDITS_100", 100, 19.9],
      ["CREDITS_500", 500, 79.9],
      ["CREDITS_1500", 1500, 199.9],
      ["CREDITS_5000", 5000, 549.9],
      ["CREDITS_20000", 20000, 1790],
    ] as const
  ).map(
    ([sku, credits, reais], i): CommercialSkuDefinition => ({
      sku,
      name: `Pacote ${credits.toLocaleString("pt-BR")} créditos`,
      description: "Para usar IA além do que o plano inclui. Valem por 12 meses.",
      commercialType: "ai_credit_pack",
      productType: "ai_credit_pack",
      amountCents: brl(reais),
      currency: "BRL",
      interval: "one_time",
      priceMode: "fixed",
      requiresProposal: false,
      creditsGranted: credits,
      homologationStatus: "homologated",
      franchises: { credits, validityMonths: 12 },
      placementPaths: [
        "/planos",
        "/app/juris-one",
        "/app/financeiro/monetizacao/ia",
        "/app/perfil",
      ],
      cancelPolicyKey: POLICY.refundCredits,
      refundPolicyKey: POLICY.refundCredits,
      public: true,
      sortOrder: 300 + i,
    }),
  ),

  /* ─── Especialistas de IA ─── */
  ...AI_MODULES.map(
    (item, i): CommercialSkuDefinition => ({
      sku: item.sku,
      name: item.name,
      description: item.text,
      commercialType: "ai_module",
      productType: "ai_module",
      amountCents: brl(item.priceReais),
      currency: "BRL",
      interval: "monthly",
      priceMode: "fixed",
      requiresProposal: false,
      entitlements: [
        { featureKey: moduleFeature(item.sku), limitType: "boolean", limitValue: 1 },
        { featureKey: "ai.credits_monthly", limitType: "credit", limitValue: item.credits },
      ],
      placementPaths: ["/planos", "/app/especialistas", "/app/juris-one"],
      cancelPolicyKey: POLICY.cancelSubscription,
      refundPolicyKey: POLICY.cancelSubscription,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 400 + i,
    }),
  ),

  /* ─── Serviços próprios ─── */
  ...(
    [
      ["SRV_IMPL_ESSENCIAL", "Implantação Essencial", 490, false],
      ["SRV_IMPL_PRO", "Implantação Profissional", 1490, false],
      ["SRV_IMPL_AVANCADA", "Implantação Avançada", 3990, false],
      ["SRV_MIG_BASICA", "Migração Básica", 990, false],
      ["SRV_MIG_ESTRUTURADA", "Migração Estruturada", 2990, false],
      ["SRV_MIG_GRANDE", "Migração de grande acervo", 7990, true],
      ["SRV_TREINAMENTO", "Treinamento particular", 299, false],
      ["SRV_BOOTCAMP", "Bootcamp de equipe", 1490, false],
      ["SRV_REVISAO_OPERACIONAL", "Revisão trimestral", 990, true],
    ] as const
  ).map(
    ([sku, name, reais, requiresProposal], i): CommercialSkuDefinition => ({
      sku,
      name,
      description: SERVICE_TEMPLATES[sku]!.text,
      commercialType: "service",
      productType: "one_time_service",
      amountCents: brl(reais),
      currency: "BRL",
      interval: "one_time",
      priceMode: requiresProposal ? "starting_at" : "fixed",
      requiresProposal,
      entitlements: [
        {
          featureKey: "service.sessions",
          limitType: "count",
          limitValue: SERVICE_TEMPLATES[sku]!.sessions,
        },
      ],
      placementPaths: ["/planos", "/app/servicos"],
      cancelPolicyKey: POLICY.refundService,
      refundPolicyKey: POLICY.refundService,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 500 + i,
    }),
  ),

  /* ─── API ─── */
  ...(
    [
      [
        "API_BASIC",
        "API Básica",
        "Ligue outro sistema ao VerasJuris para ler os seus dados.",
        499,
        10_000,
        60,
        0,
        false,
      ],
      [
        "API_PRO",
        "API Profissional",
        "Mais consultas e avisos automáticos para o seu sistema.",
        1490,
        100_000,
        300,
        1,
        false,
      ],
      [
        "API_ENTERPRISE",
        "API Enterprise",
        "Cota e condições combinadas na proposta.",
        0,
        0,
        600,
        1,
        true,
      ],
    ] as const
  ).map(
    (
      [sku, name, description, reais, calls, rate, webhooks, requiresProposal],
      i,
    ): CommercialSkuDefinition => ({
      sku,
      name,
      description,
      commercialType: "api_package",
      productType: "api_package",
      amountCents: brl(reais),
      currency: "BRL",
      interval: "monthly",
      priceMode: requiresProposal ? "proposal" : "fixed",
      requiresProposal,
      entitlements: [
        ...(calls
          ? [{ featureKey: "api.calls_monthly", limitType: "count" as const, limitValue: calls }]
          : []),
        { featureKey: "api.rate_minute", limitType: "count", limitValue: rate },
        ...(webhooks
          ? [{ featureKey: "api.webhooks", limitType: "boolean" as const, limitValue: 1 }]
          : []),
      ],
      placementPaths: ["/planos", "/app/api", "/developers"],
      cancelPolicyKey: POLICY.cancelSubscription,
      refundPolicyKey: POLICY.cancelSubscription,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 600 + i,
    }),
  ),

  /* ─── Marca própria e grandes empresas: sempre por proposta ─── */
  ...(
    [
      [
        "WL_SETUP",
        "Marca própria: implantação",
        25_000,
        "one_time",
        "white_label",
        "white_label_setup",
        "white_label.setup",
      ],
      [
        "WL_MONTHLY",
        "Marca própria: mensalidade",
        5_000,
        "monthly",
        "white_label",
        "subscription",
        "white_label",
      ],
      [
        "ENV_DEDICATED",
        "Ambiente dedicado",
        3_500,
        "monthly",
        "enterprise",
        "other",
        "environment.dedicated",
      ],
      ["ENT_SSO_SCIM", "Login corporativo", 0, "monthly", "enterprise", "other", "enterprise.sso"],
      [
        "ENT_CRITICAL_SUPPORT",
        "Suporte crítico",
        0,
        "monthly",
        "enterprise",
        "other",
        "support.critical",
      ],
      [
        "ENT_CUSTOM_INTEGRATIONS",
        "Integrações sob medida",
        0,
        "one_time",
        "enterprise",
        "other",
        "",
      ],
    ] as const
  ).map(
    (
      [sku, name, reais, interval, commercialType, productType, feature],
      i,
    ): CommercialSkuDefinition => ({
      sku,
      name,
      description:
        SERVICE_TEMPLATES[sku]?.text ??
        "Uso da plataforma com a sua marca e o seu endereço, depois da implantação.",
      commercialType,
      productType,
      planTier: commercialType,
      planTarget: commercialType === "white_label" ? "partner" : "enterprise",
      amountCents: brl(reais),
      currency: "BRL",
      interval,
      priceMode: reais ? "starting_at" : "proposal",
      requiresProposal: true,
      entitlements: [
        ...(feature ? [{ featureKey: feature, limitType: "boolean" as const, limitValue: 1 }] : []),
        ...(sku === "ENT_CRITICAL_SUPPORT"
          ? [{ featureKey: "support.priority", limitType: "boolean" as const, limitValue: 1 }]
          : []),
      ],
      placementPaths: ["/planos", "/app/assinatura"],
      cancelPolicyKey: POLICY.proposalOnly,
      refundPolicyKey: POLICY.proposalOnly,
      homologationStatus: "homologated",
      public: true,
      sortOrder: 630 + i * 10,
    }),
  ),
];

export function getCommercialSku(sku: string): CommercialSkuDefinition | undefined {
  return COMMERCIAL_CATALOG.find((item) => item.sku === sku);
}

export function listCommercialSkus(filter?: {
  commercialType?: CommercialType;
  publicOnly?: boolean;
}): CommercialSkuDefinition[] {
  return COMMERCIAL_CATALOG.filter((item) => {
    if (filter?.commercialType && item.commercialType !== filter.commercialType) return false;
    if (filter?.publicOnly && !item.public) return false;
    return true;
  }).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function yearlyAmountCents(monthlyCents: number, discountBps = ANNUAL_DISCOUNT_BPS): number {
  if (monthlyCents <= 0) return 0;
  const annual = monthlyCents * 12;
  return Math.round(annual * (1 - discountBps / 10_000));
}

export const commercialCatalogQuerySchema = z.object({
  commercialType: z.enum(COMMERCIAL_TYPES).optional(),
  homologationStatus: z.enum(HOMOLOGATION_STATUSES).optional(),
  placement: z.string().trim().max(120).optional(),
  publicOnly: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === true || v === "true")),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export type CommercialCatalogQuery = z.infer<typeof commercialCatalogQuerySchema>;
