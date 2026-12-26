/** Ambientes, painel montável e cartões de estudo. */
import { z } from "zod";
import { onboardingPersonaSchema, type OnboardingPersona } from "./onboarding.js";

/** Blocos do painel. Cada um lê dado real da conta; sem permissão, não é oferecido. */
export const WIDGETS = {
  prazos: "Próximos prazos",
  agenda: "Agenda",
  tarefas: "Minhas tarefas",
  casos: "Casos recentes",
  intimacoes: "Intimações novas",
  clientes: "Clientes",
  receber: "A receber",
  contratos: "Contratos",
  documentos: "Documentos recentes",
  solicitacoes: "Minhas solicitações",
  parceiro: "Central do parceiro",
  cartoes: "Revisão de hoje",
  espacos: "Meus espaços",
  creditos: "Créditos de IA",
  avisos: "Avisos",
  atalhos: "Atalhos",
} as const;
export type WidgetKey = keyof typeof WIDGETS;
const keys = Object.keys(WIDGETS) as [WidgetKey, ...WidgetKey[]];

const layout = (...items: string[]) =>
  items.map((item) => ({ key: item.replace("+", "") as WidgetKey, wide: item.endsWith("+") }));
const LEGAL = layout("prazos+", "agenda", "tarefas", "casos+", "intimacoes", "avisos", "atalhos");
export const DEFAULT_WIDGETS: Record<
  OnboardingPersona | "default",
  Array<{ key: WidgetKey; wide: boolean }>
> = {
  default: LEGAL,
  client_pf: layout("solicitacoes+", "atalhos", "documentos", "avisos"),
  client_pj: layout("solicitacoes+", "contratos", "tarefas", "documentos", "avisos", "atalhos"),
  lawyer: LEGAL,
  law_firm: layout(
    "prazos+",
    "agenda",
    "tarefas",
    "casos+",
    "receber",
    "clientes",
    "espacos",
    "avisos",
  ),
  corporate_legal: layout(
    "espacos+",
    "prazos",
    "contratos+",
    "tarefas",
    "casos",
    "agenda",
    "avisos",
  ),
  partner_legal: layout("parceiro+", "prazos", "agenda", "casos", "tarefas", "avisos"),
  partner_service: layout("parceiro+", "agenda", "tarefas", "espacos", "avisos"),
  student: layout("cartoes+", "agenda", "tarefas", "espacos+", "atalhos", "avisos"),
  teacher: layout("espacos+", "agenda", "tarefas", "documentos", "atalhos", "avisos"),
  institution: layout("espacos+", "agenda", "tarefas", "documentos", "avisos"),
};

export const dashboardLayoutSchema = z.object({
  widgets: z
    .array(z.object({ key: z.enum(keys), wide: z.boolean() }))
    .max(keys.length)
    .refine((items) => new Set(items.map((item) => item.key)).size === items.length, {
      message: "Há um bloco repetido.",
    }),
});

export const workspaceEnvironmentSchema = z.object({
  persona: onboardingPersonaSchema,
  name: z.string().trim().min(2, "Dê um nome ao ambiente.").max(120),
});

/** Módulos do menu que não fazem sentido em cada ambiente. A equipe pode mudar no Admin. */
const COURT = ["/app/peticionar", "/app/intimacoes", "/app/advogado-online"];
const OFFICE = [
  "/app/crm",
  "/app/crm/clientes",
  "/app/crm/leads",
  "/app/crm/contatos",
  "/app/atendimentos",
  "/app/pipeline",
  "/app/comunicacao",
];
const ERP = ["/app/financeiro", "/app/diligencias", "/app/correspondente"];
export const HIDDEN_BY_PERSONA: Partial<Record<OnboardingPersona, string[]>> = {
  client_pf: [
    ...COURT,
    ...OFFICE,
    ...ERP,
    "/app/gestao",
    "/app/estrategia",
    "/app/jurimetria",
    "/app/fixador",
    "/app/casos",
    "/app/prazos",
    "/app/documentos-juridicos",
    "/app/comparador",
    "/app/tributario",
    "/app/procedimentos",
    "/app/parceiro",
    "/app/pesquisa",
    "/app/auditoria",
  ],
  client_pj: [...COURT, ...OFFICE, "/app/diligencias", "/app/parceiro"],
  // Estudante não pratica ato privativo de advogado (art. 1º da Lei 8.906/1994).
  student: [...COURT, ...OFFICE, ...ERP, "/app/parceiro", "/app/procedimentos", "/app/assinar"],
  teacher: [...COURT, ...OFFICE, ...ERP, "/app/parceiro"],
  institution: [...COURT, ...OFFICE, "/app/diligencias", "/app/parceiro"],
  partner_service: [...COURT, "/app/documentos-juridicos", "/app/comparador"],
};
export const personaModulesSchema = z.object({
  hidden: z.partialRecord(
    onboardingPersonaSchema,
    z.array(z.string().regex(/^\/[a-z0-9/-]{1,60}$/)).max(80),
  ),
});
export type PersonaModules = z.infer<typeof personaModulesSchema>;

export const studyCardSchema = z.object({
  deck: z.string().trim().min(1, "Escreva a matéria.").max(80),
  front: z.string().trim().min(2, "Escreva a pergunta.").max(2_000),
  back: z.string().trim().min(1, "Escreva a resposta.").max(4_000),
});
export const studyReviewSchema = z.object({ grade: z.enum(["again", "hard", "good", "easy"]) });

/** Revisão espaçada (SM-2 simplificado): errou volta hoje; acertou, cada vez mais longe. */
export function nextReview(
  card: { intervalDays: number; ease: number; reviews: number },
  grade: z.infer<typeof studyReviewSchema>["grade"],
): { intervalDays: number; ease: number } {
  if (grade === "again") return { intervalDays: 0, ease: Math.max(130, card.ease - 20) };
  const ease = Math.min(
    350,
    Math.max(130, card.ease + (grade === "easy" ? 15 : grade === "hard" ? -15 : 0)),
  );
  if (card.intervalDays === 0) return { intervalDays: grade === "easy" ? 4 : 1, ease };
  const factor = grade === "hard" ? 1.2 : (ease / 100) * (grade === "easy" ? 1.3 : 1);
  return {
    intervalDays: Math.min(
      365,
      Math.max(card.intervalDays + 1, Math.round(card.intervalDays * factor)),
    ),
    ease,
  };
}
