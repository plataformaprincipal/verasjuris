/** Marketplace centralizado: necessidades, cadastro interno de parceiros e regras de encaminhamento. */
import { z } from "zod";
import { LEGAL_AREA_KEYS } from "./legal-demands.js";
import { BRAZIL_STATES } from "./partners.js";

export type NeedAction = { label: string; href: string };
export type Need = {
  key: string;
  name: string;
  text: string;
  /** O que a pessoa resolve sozinha, agora, dentro da plataforma. */
  actions: NeedAction[];
};
const guide = (label: string) => ({ label, href: "/app/assistido" });
const tell = (area = "") => ({
  label: "Contar meu caso",
  href: `/app/meu-caso${area ? `?area=${area}` : ""}`,
});

export const NEEDS: Need[] = [
  {
    key: "previdencia",
    name: "INSS e aposentadoria",
    text: "Benefício negado, revisão, tempo de contribuição.",
    actions: [
      tell("previdenciario"),
      { label: "Pedir ou recorrer no INSS, passo a passo", href: "/app/assistido/inss" },
      { label: "Conferir o CNIS", href: "/app/previdenciario" },
    ],
  },
  {
    key: "trabalho",
    name: "Trabalho",
    text: "Demissão, verbas, horas extras, assédio.",
    actions: [{ label: "Calcular verbas", href: "/app/trabalhista" }, tell("trabalhista")],
  },
  {
    key: "consumidor",
    name: "Consumidor",
    text: "Compra com defeito, cobrança indevida, plano de saúde.",
    actions: [guide("Reclamar nos canais oficiais, passo a passo"), tell("consumidor")],
  },
  {
    key: "familia",
    name: "Família e herança",
    text: "Divórcio, pensão, guarda, inventário.",
    actions: [tell("familia")],
  },
  {
    key: "imoveis",
    name: "Imóveis",
    text: "Aluguel, compra, condomínio, registro.",
    actions: [guide("Pedir certidões e registros"), tell("imobiliario")],
  },
  {
    key: "banco",
    name: "Banco e dívidas",
    text: "Juros, fraude, nome negativado.",
    actions: [guide("Ver Registrato, Serasa e SPC"), tell("bancario")],
  },
  {
    key: "impostos",
    name: "Impostos",
    text: "Dívida ativa, restituição, MEI, Simples.",
    actions: [guide("Resolver na Receita e na PGFN"), tell("tributario")],
  },
  {
    key: "orgaos",
    name: "Órgãos públicos",
    text: "Pedidos, recursos e multas em órgãos.",
    actions: [
      tell("administrativo"),
      guide("Abrir pedido com guia"),
      { label: "Consultar fontes oficiais", href: "/app/consultas" },
    ],
  },
  {
    key: "empresa",
    name: "Empresa",
    text: "Contratos, sócios, marca, cobrança.",
    actions: [
      tell("empresarial"),
      { label: "Acompanhar marca no INPI", href: "/app/inpi" },
      { label: "Criar e controlar contratos", href: "/app/contratos" },
    ],
  },
  {
    key: "acidentes",
    name: "Danos e acidentes",
    text: "Acidente, dano moral, responsabilidade.",
    actions: [tell("civel_e_contratos")],
  },
  {
    key: "criminal",
    name: "Criminal",
    text: "Intimação da polícia, defesa, audiência.",
    actions: [tell("criminal")],
  },
  {
    key: "saude",
    name: "Saúde",
    text: "Remédio, cirurgia ou exame negado.",
    actions: [guide("Reclamar na ANS e no SUS"), tell("saude")],
  },
  {
    key: "direitos",
    name: "Direitos fundamentais",
    text: "Discriminação, dados pessoais, documentos.",
    actions: [tell()],
  },
  {
    key: "outros",
    name: "Outra necessidade",
    text: "Conte e ajudamos a organizar.",
    actions: [tell()],
  },
];

export const marketplaceRoutingSettingsSchema = z
  .object({
    /** central: sem vitrine, com encaminhamento. catalog: anúncios individuais. */
    mode: z.enum(["central", "catalog"]).default("central"),
    auto: z.boolean().default(true),
    responseHours: z.number().int().min(1).max(168).default(24),
    /** Encaminhar serviço de advocacia só depois da validação jurídica do modelo. */
    legal: z.boolean().default(false),
    legalReviewer: z.string().trim().max(200).default(""),
  })
  .refine((value) => !value.legal || value.legalReviewer.length >= 5, {
    message: "Informe o advogado que validou o encaminhamento antes de ligar.",
    path: ["legalReviewer"],
  });
export type MarketplaceRoutingSettings = z.infer<typeof marketplaceRoutingSettingsSchema>;

export const marketplacePartnerSchema = z
  .object({
    kind: z.enum(["legal", "service"]),
    name: z.string().trim().min(3, "Informe o nome.").max(160),
    profession: z.string().trim().min(3, "Informe a profissão.").max(120),
    registration: z.string().trim().max(80).default(""),
    presentation: z.string().trim().max(2_000).default(""),
    categoryIds: z.array(z.uuid()).min(1, "Escolha ao menos um serviço.").max(60),
    areaKeys: z
      .array(z.enum(LEGAL_AREA_KEYS as [string, ...string[]]))
      .max(36)
      .default([]),
    states: z
      .array(z.enum(BRAZIL_STATES as unknown as [string, ...string[]]))
      .max(27)
      .default([]),
    remote: z.boolean().default(true),
    available: z.boolean().default(true),
    capacity: z.number().int().min(1).max(50).default(5),
  })
  .refine((value) => value.kind !== "legal" || value.areaKeys.length > 0, {
    message: "Escolha ao menos uma área do direito.",
    path: ["areaKeys"],
  });
export const marketplacePartnerReviewSchema = z
  .object({
    action: z.enum(["approve", "reject", "suspend"]),
    notes: z.string().trim().max(500).default(""),
  })
  .refine((value) => value.action === "approve" || value.notes.length >= 5, {
    message: "Explique o motivo.",
    path: ["notes"],
  });
export const declineRoutingSchema = z.object({ reason: z.string().trim().max(300).default("") });
export const assignRoutingSchema = z.object({ partnerUserId: z.uuid().nullable() });
