/**
 * Jurimetria do juiz: decisões públicas assinadas por uma pessoa sobre um assunto.
 * A contagem é feita aqui; a IA só lê os trechos. Sem material suficiente, nada é cobrado.
 */
import type { DjenCommunication, DjenProvider } from "@verasjuris/ai";
import { legalInsights, type AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { JUDGE_FEATURE, JUDGE_MINIMUM, type JudgeSearchInput } from "@verasjuris/validation";
import { desc, ilike } from "drizzle-orm";
import { z } from "zod";
import { buildFile, FILE_MIME } from "../assistant/files.js";
import type { RequestMeta } from "../auth/service.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";
import {
  ask,
  createRecord,
  freeGrant,
  grantOpen,
  GUARDS,
  listRecords,
  loadRecord,
  log,
  readJson,
  requireMember,
  saveRecord,
  storyText,
  summary,
  type PracticeDeps,
  type RecordRow,
  type Who,
} from "./records.js";

export type JudgeDeps = PracticeDeps & { djen: DjenProvider };
type Source = {
  process: string;
  date: string;
  type: string;
  body: string;
  url: string | null;
  text: string;
};
type Finding = { outcome: Outcome; point: string };
type Report = {
  position: string;
  arguments: string[];
  avoid: string[];
  evidence: string[];
  petition: string;
  findings: Array<Finding | null>;
};
type Content = {
  judge: string;
  court: string;
  subject: string;
  caseText: string;
  searched: number;
  from: string;
  to: string;
  sources: Source[];
  report: Report | null;
};
const OUTCOMES = {
  granted: "Acolheu",
  partial: "Acolheu em parte",
  denied: "Negou",
  other: "Sem decisão sobre o pedido",
} as const;
type Outcome = keyof typeof OUTCOMES;

const MAX_SOURCES = 30;
const plain = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
/** "planos" encontra "plano": compara o começo das palavras longas. */
const stems = (value: string) =>
  plain(value)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2)
    .map((word) =>
      word.length > 7 ? word.slice(0, -2) : word.length > 4 ? word.slice(0, -1) : word,
    );
const DECISION =
  /\b(defiro|indefiro|julgo|nego provimento|dou provimento|homologo|condeno|acolho|rejeito|concedo)\b/;

/** Fica só o que tem o nome do juiz, o assunto e uma decisão. Um trecho por processo e data. */
export function pickDecisions(
  items: DjenCommunication[],
  judge: string,
  subject: string,
): Source[] {
  const name = plain(judge);
  const words = stems(subject);
  const seen = new Set<string>();
  return items
    .flatMap((item) => {
      const text = plain(item.text);
      const key = `${item.processNumber}:${item.availableOn}`;
      if (!text.includes(name) || !DECISION.test(text) || seen.has(key)) return [];
      if (!words.every((word) => text.includes(word))) return [];
      seen.add(key);
      return [
        {
          process: item.processNumberMasked ?? "sem número",
          date: item.availableOn,
          type: item.documentType ?? "Decisão",
          body: item.courtBody ?? "",
          url: item.link && /^https:\/\//.test(item.link) ? item.link : null,
          text: excerpt(item.text),
        },
      ];
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_SOURCES);
}
/** O pedido costuma estar no começo e o resultado no fim. */
const excerpt = (text: string) =>
  text.length <= 3_200 ? text : `${text.slice(0, 1_000)}\n[...]\n${text.slice(-2_200)}`;

const isoDay = (offset: number) =>
  new Date(Date.now() - 3 * 3_600_000 - offset * 86_400_000).toISOString().slice(0, 10);

async function collect(deps: JudgeDeps, input: JudgeSearchInput) {
  if (input.court === "STJ") {
    const rows = await deps.hub.db
      .select()
      .from(legalInsights)
      .where(ilike(legalInsights.rapporteur, `%${input.judge.replace(/[\\%_]/g, "\\$&")}%`))
      .orderBy(desc(legalInsights.decidedOn))
      .limit(500);
    const words = stems(input.subject);
    const sources = rows
      .filter((row) => words.every((word) => plain(`${row.title} ${row.summary}`).includes(word)))
      .slice(0, MAX_SOURCES)
      .map((row) => ({
        process: row.title,
        date: row.decidedOn,
        type: "Acórdão",
        body: row.court,
        url: row.url,
        text: excerpt([row.summary, row.thesis].filter(Boolean).join("\n")),
      }));
    return { searched: rows.length, sources, from: rows.at(-1)?.decidedOn ?? isoDay(365) };
  }
  const from = isoDay(365);
  const found = await deps.djen.searchByText({
    text: input.judge,
    tribunal: input.court,
    availableFrom: from,
    availableTo: isoDay(0),
    pages: 12,
  });
  return {
    searched: found.items.filter((item) => plain(item.text).includes(plain(input.judge))).length,
    sources: pickDecisions(found.items, input.judge, input.subject),
    from,
  };
}

const view = async (deps: JudgeDeps, row: RecordRow, content: Content) => ({
  ...summary(row),
  judge: content.judge,
  court: content.court,
  subject: content.subject,
  searched: content.searched,
  from: content.from,
  to: content.to,
  minimum: JUDGE_MINIMUM,
  /** Já existe uma compra pronta para usar aqui. */
  paid:
    (await grantOpen(deps.hub.db, row.grantId)) ||
    (await freeGrant(deps.hub.db, row.organizationId, JUDGE_FEATURE)) !== null,
  markdown: (await grantOpen(deps.hub.db, row.grantId)) ? markdown(content) : null,
});

/** Busca grátis: a pessoa vê quantas decisões há antes de pagar. */
export async function searchJudge(
  deps: JudgeDeps,
  who: Who,
  input: JudgeSearchInput,
  meta: RequestMeta,
) {
  requireMember(who);
  const caseText = [await storyText(deps, who, input.storyId), input.caseText]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 10_000);
  const { searched, sources, from } = await collect(deps, input);
  const content: Content = {
    judge: input.judge,
    court: input.court,
    subject: input.subject,
    caseText,
    searched,
    from,
    to: isoDay(0),
    sources,
    report: null,
  };
  const row = await createRecord(
    deps,
    who,
    {
      kind: "judge",
      title: `${input.judge}: ${input.subject}`.slice(0, 200),
      status: sources.length >= JUDGE_MINIMUM ? "found" : "insufficient",
      mode: input.court,
      sources: sources.length,
      content,
    },
    meta,
  );
  return view(deps, row, content);
}

export const listJudges = async (deps: JudgeDeps, who: Who) => ({
  items: await listRecords(deps.hub.db, who, "judge"),
  available: await judgeSearchAvailable(deps.hub.db),
});

export async function getJudge(deps: JudgeDeps, who: Who, id: string) {
  const { row, content } = await loadRecord<Content>(deps, who, "judge", id);
  return view(deps, row, content);
}

const answer = z.object({
  findings: z
    .array(
      z.object({
        n: z.number().int(),
        outcome: z.enum(Object.keys(OUTCOMES) as [Outcome, ...Outcome[]]).catch("other"),
        point: z.string().trim().max(600),
      }),
    )
    .max(MAX_SOURCES),
  position: z.string().trim().min(40).max(4_000),
  arguments: z.array(z.string().trim().max(600)).max(10).default([]),
  avoid: z.array(z.string().trim().max(600)).max(10).default([]),
  evidence: z.array(z.string().trim().max(600)).max(10).default([]),
  petition: z.string().trim().min(200).max(20_000),
});

const INSTRUCTIONS = [
  "Você lê decisões públicas de um mesmo juiz e ajuda um profissional do Direito a adequar uma peça.",
  "Analise só o entendimento jurídico nas decisões. Nunca fale da pessoa do juiz: vida, crença, política, humor ou caráter.",
  "Não escreva o nome das partes das decisões. Aponte cada decisão pelo número entre colchetes, como [3].",
  "Toda afirmação sobre o entendimento precisa apontar pelo menos uma decisão. Se elas divergem entre si, diga isso.",
  "Responda só com JSON:",
  '{"findings":[{"n":1,"outcome":"granted|partial|denied|other","point":"o que decidiu e por quê, em uma frase"}],"position":"entendimento sobre o assunto, com as decisões apontadas","arguments":["argumento que aparece aceito, com [n]"],"avoid":["argumento que aparece recusado, com [n]"],"evidence":["prova que as decisões valorizam, com [n]"],"petition":"sugestão de petição para o caso, em Markdown, com endereçamento, fatos, fundamentos, pedidos"}',
  "outcome é o resultado para quem fez o pedido.",
  GUARDS,
].join("\n");

/** Usa a compra e escreve. Se a IA falhar, a compra continua valendo. */
export async function writeJudgeReport(deps: JudgeDeps, who: Who, id: string, meta: RequestMeta) {
  const { row, content } = await loadRecord<Content>(deps, who, "judge", id);
  if (row.status === "insufficient") {
    throw new AppError("CONFLICT", "Não há decisões suficientes. Nada foi cobrado.");
  }
  if (content.report && (await grantOpen(deps.hub.db, row.grantId))) {
    return view(deps, row, content);
  }
  const grantId = (await grantOpen(deps.hub.db, row.grantId))
    ? row.grantId
    : await freeGrant(deps.hub.db, who.organizationId, JUDGE_FEATURE);
  if (!grantId) throw new AppError("PLAN_LIMIT_REACHED", "Compre o relatório para abrir.");
  const text = await ask(deps, who, {
    feature: "judge.report",
    model: "advanced",
    instructions: INSTRUCTIONS,
    text: [
      `<assunto>${content.subject}</assunto>`,
      `<caso>\n${content.caseText}\n</caso>`,
      ...content.sources.map(
        (item, index) => `<decisao n="${index + 1}" data="${item.date}">\n${item.text}\n</decisao>`,
      ),
    ].join("\n"),
    maxOutputTokens: 7_000,
  });
  const parsed = answer.safeParse(readJson(text));
  if (!parsed.success) {
    throw new AppError("AI_INVALID_RESPONSE", "A IA não terminou o relatório. Tente de novo.");
  }
  const { findings, ...rest } = parsed.data;
  const cited = [rest.position, ...rest.arguments, ...rest.avoid, ...rest.evidence].join(" ");
  const known = [...cited.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
  if (!known.length || known.some((n) => n < 1 || n > content.sources.length)) {
    throw new AppError(
      "AI_INVALID_RESPONSE",
      "O relatório citou uma decisão que não existe e foi descartado. Tente de novo.",
    );
  }
  const next: Content = {
    ...content,
    report: {
      ...rest,
      findings: content.sources.map((_, index) => {
        const found = findings.find((item) => item.n === index + 1);
        return found ? { outcome: found.outcome, point: found.point } : null;
      }),
    },
  };
  const saved = await saveRecord(deps, row, next, { status: "ready", grantId });
  await log(deps, who, id, "judge_report", meta, { sources: content.sources.length });
  return view(deps, saved, next);
}

const br = (iso: string) => iso.split("-").reverse().join("/");
const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");
const cell = (value: string) => value.replace(/[|\n]+/g, " ").trim();

function markdown(content: Content): string | null {
  const { report, sources } = content;
  if (!report) return null;
  const total = (key: Outcome) => report.findings.filter((item) => item?.outcome === key).length;
  const section = (title: string, body: string) => (body ? `## ${title}\n\n${body}` : "");
  return [
    `**Juiz:** ${content.judge}. **Tribunal:** ${content.court}. **Assunto:** ${content.subject}.`,
    `**Material:** ${sources.length} decisões públicas entre ${br(content.from)} e ${br(content.to)}. É uma amostra: mostra o que já foi decidido e não garante a próxima decisão.`,
    section(
      "Resultado nas decisões lidas",
      [
        "| Resultado | Decisões |",
        "| --- | --- |",
        ...(Object.keys(OUTCOMES) as Outcome[]).map(
          (key) => `| ${OUTCOMES[key]} | ${total(key)} |`,
        ),
      ].join("\n"),
    ),
    section("Entendimento sobre o assunto", report.position),
    section("Argumentos aceitos", list(report.arguments)),
    section("Argumentos recusados", list(report.avoid)),
    section("Provas valorizadas", list(report.evidence)),
    section("Sugestão de petição", report.petition),
    section(
      "Decisões lidas",
      [
        "| N | Processo | Data | Resultado | O que decidiu |",
        "| --- | --- | --- | --- | --- |",
        ...sources.map((item, index) => {
          const found = report.findings[index];
          return `| ${index + 1} | ${cell(item.process)} | ${br(item.date)} | ${found ? OUTCOMES[found.outcome] : "Não classificado"} | ${cell(found?.point ?? "")} |`;
        }),
      ].join("\n"),
    ),
    "Fonte: Diário de Justiça Eletrônico Nacional (CNJ) ou espelhos de acórdãos do STJ. Leitura feita por IA. O advogado confere o inteiro teor antes de citar.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function judgeFile(deps: JudgeDeps, who: Who, id: string, format: "pdf" | "docx") {
  const { row, content } = await loadRecord<Content>(deps, who, "judge", id);
  const text = (await grantOpen(deps.hub.db, row.grantId)) ? markdown(content) : null;
  if (!text) throw new AppError("NOT_FOUND", "O relatório ainda não foi escrito.");
  return {
    data: await buildFile({
      format,
      look: "report",
      title: `Jurimetria do juiz: ${content.judge}`,
      markdown: `# Jurimetria do juiz

${text}`,
    }),
    mime: FILE_MIME[format],
    name: `jurimetria-${row.id.slice(0, 8)}.${format}`,
  };
}

/* ─── A busca por nome funciona de verdade? ─── */

const KEY = "judge_search";
export async function judgeSearchAvailable(db: AppDatabase): Promise<boolean> {
  return (await readSetting(db, KEY))?.value.ok === true;
}

/** O filtro por texto não é documentado: só vende depois de provar, e confere uma vez por dia. */
export async function checkJudgeSearch(db: AppDatabase, djen: DjenProvider): Promise<string> {
  const last = await readSetting(db, KEY);
  if (last?.value.ok === true && last.updatedAt.getTime() > Date.now() - 20 * 3_600_000) {
    return String(last.value.detail);
  }
  const result = await (async () => {
    try {
      const word = "indefiro o pedido";
      const range = { tribunal: "TJPB", availableFrom: isoDay(30), availableTo: isoDay(0) };
      const found = await djen.searchByText({ ...range, text: word, pages: 1 });
      const none = await djen.searchByText({ ...range, text: "xqzwkj vjtrpl", pages: 1 });
      const right = found.items.filter((item) => plain(item.text).includes(word)).length;
      return {
        ok: right >= 5 && none.items.length === 0,
        detail: `${right} de ${found.items.length} com o trecho pedido; busca vazia trouxe ${none.items.length}.`,
      };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message.slice(0, 300) : "Falha." };
    }
  })();
  await writeSetting(db, KEY, result, null);
  return result.detail;
}
