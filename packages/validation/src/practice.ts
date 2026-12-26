/** GestaoJuris, Jurimetria do juiz, Fixador de casos e criador de petições. */
import { z } from "zod";

export const JUDGE_SKU = "JURIMETRIA_JUIZ";
export const JUDGE_FEATURE = "judge.report";
/** Menos que isso não mostra posicionamento: o relatório não é cobrado. */
export const JUDGE_MINIMUM = 5;
export const LISTEN_SKU = "FIXADOR_MENSAL";
export const LISTEN_ONCE_SKU = "FIXADOR_AVULSO";
export const LISTEN_FEATURE = "listen.minutes";
export const LISTEN_ONCE_FEATURE = "listen.once";
export const LISTEN_MINUTES = 900;
/** Um encontro nunca passa disso, no avulso ou no mensal. */
export const LISTEN_SESSION_MINUTES = 180;
export const PRACTICE_SKU = "GESTAO_JURIS";
export const PRACTICE_FEATURE = "gestao.juris";

/** Tribunais com publicação no Diário de Justiça Eletrônico Nacional. */
export const JUDGE_COURTS = [
  "STJ",
  ...["1", "2", "3", "4", "5", "6"].map((n) => `TRF${n}`),
  ..."AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO"
    .split(" ")
    .map((uf) => (uf === "DF" ? "TJDFT" : `TJ${uf}`)),
  ...Array.from({ length: 24 }, (_, index) => `TRT${index + 1}`),
];

export const judgeSearchSchema = z
  .object({
    judge: z
      .string()
      .trim()
      .min(5)
      .max(120)
      .refine((value) => value.split(/\s+/).length >= 2, "Escreva nome e sobrenome do juiz."),
    court: z.string().refine((value) => JUDGE_COURTS.includes(value), "Escolha o tribunal."),
    /** Palavras que a decisão precisa ter, como "plano de saúde". */
    subject: z.string().trim().min(3).max(120),
    caseText: z.string().trim().max(8_000).default(""),
    storyId: z.string().uuid().optional(),
  })
  .refine((value) => value.storyId || value.caseText.length >= 40, {
    message: "Conte o caso em pelo menos 40 letras.",
    path: ["caseText"],
  });
export type JudgeSearchInput = z.output<typeof judgeSearchSchema>;

export const LISTEN_MODES = {
  atendimento: {
    name: "Atendimento ao cliente",
    live: "Sugira perguntas que faltam para entender os fatos, as datas, as provas, os prazos e o que a pessoa quer.",
    end: "Resumo dos fatos em ordem de data, documentos a pedir, pontos fracos, estratégia e próximos passos.",
  },
  audiencia: {
    name: "Audiência",
    live: "Sugira perguntas à testemunha ou à parte, contradições com o que já foi dito e o que vale registrar em ata.",
    end: "O que cada pessoa disse, contradições, fatos provados e não provados, requerimentos feitos, prazos dados e estratégia para as alegações finais.",
  },
  negociacao: {
    name: "Negociação",
    live: "Sugira contrapropostas, concessões possíveis, perguntas sobre os interesses do outro lado e condições que faltam.",
    end: "Propostas de cada lado em tabela, pontos acertados e abertos, margem de acordo, riscos e minuta dos termos.",
  },
  despacho: {
    name: "Despacho com o juiz",
    live: "Sugira respostas curtas às dúvidas do juiz, o ponto decisivo a reforçar e o documento a mostrar.",
    end: "Dúvidas do juiz, o que foi respondido, sinais sobre o pedido, o que juntar e quando voltar.",
  },
  reuniao: {
    name: "Reunião",
    live: "Sugira perguntas, decisões que faltam e quem deve ficar responsável.",
    end: "Decisões, tarefas com responsável e prazo, dúvidas abertas e riscos.",
  },
  sustentacao: {
    name: "Sustentação oral ou treino",
    live: "Sugira o próximo argumento, o que ficou sem resposta e como encurtar.",
    end: "Pontos fortes, falhas, perguntas dos julgadores, respostas melhores e memoriais em uma página.",
  },
} as const;
export type ListenMode = keyof typeof LISTEN_MODES;

export const newListenSchema = z.object({
  mode: z.enum(Object.keys(LISTEN_MODES) as [ListenMode, ...ListenMode[]]),
  title: z.string().trim().min(3).max(160),
  context: z.string().trim().max(6_000).default(""),
  storyId: z.string().uuid().optional(),
  /** Quem grava confirma que avisou os presentes. */
  consent: z.literal(true),
});
export type NewListenInput = z.output<typeof newListenSchema>;
export const listenNoteSchema = z.object({ text: z.string().trim().min(2).max(4_000) });

export const newFlowSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    text: z.string().trim().max(8_000).default(""),
    storyId: z.string().uuid().optional(),
  })
  .refine((value) => value.storyId || value.text.length >= 20, {
    message: "Descreva o caso ou o procedimento em pelo menos 20 letras.",
    path: ["text"],
  });
const flowStep = z.object({
  id: z.string().trim().min(1).max(20),
  text: z.string().trim().min(1).max(200),
  kind: z.enum(["start", "step", "decision", "end"]).catch("step"),
  next: z
    .array(
      z.object({ to: z.string().trim().max(20), label: z.string().trim().max(40).default("") }),
    )
    .max(4)
    .default([]),
});
export const flowSchema = z.object({ steps: z.array(flowStep).min(2).max(24) });
export type FlowStep = z.output<typeof flowStep>;
export const saveFlowSchema = z.object({
  title: z.string().trim().min(3).max(160),
  steps: flowSchema.shape.steps,
});

export const writePieceSchema = z
  .object({
    pieceKey: z.string().trim().max(80),
    title: z.string().trim().max(200).default(""),
    facts: z.string().trim().max(20_000).default(""),
    /** Vazio usa o roteiro salvo pela pessoa ou o padrão. */
    prompt: z.string().trim().min(20).max(8_000).optional(),
    legalMatterId: z.string().uuid().optional(),
    storyId: z.string().uuid().optional(),
    key: z.string().uuid(),
  })
  .refine((value) => value.storyId || value.facts.length >= 40, {
    message: "Conte os fatos em pelo menos 40 letras.",
    path: ["facts"],
  });
export type WritePieceInput = z.output<typeof writePieceSchema>;
export const savePromptSchema = z.object({ prompt: z.string().trim().min(20).max(8_000) });

export const radarSchema = z
  .object({
    terms: z.string().trim().min(2).max(100).nullable().default(null),
    area: z.string().trim().max(60).nullable().default(null),
  })
  .refine((value) => value.terms || value.area, {
    message: "Informe uma palavra ou uma área.",
    path: ["terms"],
  });
