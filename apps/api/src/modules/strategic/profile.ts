/**
 * Jurimetria por pessoa: juiz, ministro, conselheiro, promotor, advogado e os demais papéis.
 * A busca é grátis; o relatório e a petição são pagos e só abrem com material suficiente.
 */
import { AppError } from "@verasjuris/types";
import {
  findBody,
  JUDGE_FEATURE,
  JUDGE_MINIMUM,
  JURIMETRY_BODIES,
  JURIMETRY_ROLES,
  PETITION_FEATURE,
  type JurimetryRole,
  type ProfileSearchInput,
} from "@verasjuris/validation";
import { z } from "zod";
import { buildFile, FILE_MIME } from "../assistant/files.js";
import type { RequestMeta } from "../auth/service.js";
import { figure } from "../reports/render.js";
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
} from "../practice/records.js";
import {
  annex,
  br,
  citationsOk,
  digest,
  list,
  numbers,
  readDecisions,
  section,
  tally,
  type Reading,
} from "./reader.js";
import {
  bodyAvailable,
  collect,
  coverage,
  proofKey,
  type Decision,
  type SourceDeps,
} from "./sources.js";

export type ProfileDeps = PracticeDeps & { source: SourceDeps };
type Card = {
  headline: string;
  works: string[];
  avoid: string[];
  evidence: string[];
  tone: string;
  approach: string;
};
type Report = Card & {
  position: string;
  patterns: string[];
  themes: Array<{ label: string; items: string[] }>;
};
export type ProfileContent = {
  role: JurimetryRole;
  bodyKey: string;
  name: string;
  oab: string;
  subject: string;
  caseText: string;
  searched: number;
  from: string;
  to: string;
  decisions: Decision[];
  readings: Array<Reading | null> | null;
  report: Report | null;
  petition: string | null;
};

const who_ = (content: ProfileContent) => content.name || `OAB ${content.oab}`;
const titleOf = (content: ProfileContent) => `Jurimetria: ${who_(content)}`;

const view = async (deps: ProfileDeps, row: RecordRow, content: ProfileContent) => {
  const { db } = deps.hub;
  const [open, extra] = await Promise.all([
    grantOpen(db, row.grantId),
    grantOpen(db, row.extraGrantId),
  ]);
  const [ready, petitionReady] = await Promise.all([
    open ? true : freeGrant(db, row.organizationId, JUDGE_FEATURE).then(Boolean),
    extra ? true : freeGrant(db, row.organizationId, PETITION_FEATURE).then(Boolean),
  ]);
  const shown = open && content.report !== null;
  return {
    ...summary(row),
    role: content.role,
    body: findBody(content.bodyKey)?.name ?? content.bodyKey,
    who: who_(content),
    subject: content.subject,
    searched: content.searched,
    from: content.from,
    to: content.to,
    minimum: JUDGE_MINIMUM,
    digest: content.decisions.some((item) => item.digest),
    paid: ready,
    petitionPaid: petitionReady,
    hasCase: content.caseText.length >= 40,
    card: shown ? cardOf(content.report!) : null,
    markdown: shown ? markdown(content) : null,
    petition: extra ? content.petition : null,
  };
};
const cardOf = ({ headline, works, avoid, evidence, tone, approach }: Report): Card => ({
  headline,
  works,
  avoid,
  evidence,
  tone,
  approach,
});

export async function searchProfile(
  deps: ProfileDeps,
  who: Who,
  input: ProfileSearchInput,
  meta: RequestMeta,
) {
  requireMember(who);
  const body = findBody(input.body)!;
  if (!(await bodyAvailable(deps.hub.db, body.key))) {
    throw new AppError(
      "CONFLICT",
      `${body.name} ainda não respondeu à nossa conferência. Tente mais tarde.`,
    );
  }
  const caseText = [await storyText(deps, who, input.storyId), input.caseText]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 10_000);
  const lawyer = input.role === "advogado";
  const found = await collect(deps.source, {
    body,
    role: input.role,
    name: input.name,
    oab: lawyer ? { number: input.oab, uf: input.oabUf } : null,
    subject: input.subject,
    months: input.months,
    most: 60,
  });
  const content: ProfileContent = {
    role: input.role,
    bodyKey: body.key,
    name: input.name,
    oab: lawyer ? `${input.oab}/${input.oabUf}` : "",
    subject: input.subject,
    caseText,
    ...found,
    readings: null,
    report: null,
    petition: null,
  };
  const row = await createRecord(
    deps,
    who,
    {
      kind: "judge",
      title: [who_(content), input.subject || body.name].join(": ").slice(0, 200),
      status: found.decisions.length >= JUDGE_MINIMUM ? "found" : "insufficient",
      mode: input.role,
      sources: found.decisions.length,
      content,
    },
    meta,
  );
  return view(deps, row, content);
}

/** Órgãos e se cada um está respondendo agora. */
export async function profileDesk(deps: ProfileDeps, who: Who) {
  const [items, known] = await Promise.all([
    listRecords(deps.hub.db, who, "judge"),
    coverage(deps.hub.db),
  ]);
  return {
    items,
    available: Object.fromEntries(
      JURIMETRY_BODIES.map((body) => [
        body.key,
        body.source === "web" || body.source === "stj" || known[proofKey(body)]?.ok === true,
      ]),
    ),
  };
}

export async function getProfile(deps: ProfileDeps, who: Who, id: string) {
  const { row, content } = await loadRecord<ProfileContent>(deps, who, "judge", id);
  return view(deps, row, content);
}

const short = z.string().trim().max(400);
const answer = z.object({
  headline: z.string().trim().min(20).max(300),
  position: z.string().trim().min(40).max(6_000),
  patterns: z.array(short).max(10).default([]),
  works: z.array(short).min(1).max(8),
  avoid: z.array(short).max(8).default([]),
  evidence: z.array(short).max(8).default([]),
  tone: z.string().trim().max(500).default(""),
  approach: z.string().trim().min(20).max(1_500),
  themes: z
    .array(
      z.object({
        label: z.string().trim().max(60),
        items: z.array(z.string().trim().max(100)).max(4),
      }),
    )
    .max(6)
    .default([]),
});

const DECIDES = new Set<JurimetryRole>([
  "juiz",
  "desembargador",
  "ministro",
  "juiz_militar",
  "conselheiro",
  "auditor",
  "internacional",
]);
const FOCUS: Partial<Record<JurimetryRole, string>> = {
  advogado:
    "O interesse é a atuação do advogado: em refused e accepted, liste as teses da defesa ou do pedido que ele sustentou, se der para saber.",
  escritorio: "O interesse é a atuação da empresa ou do escritório nos processos em que aparece.",
  promotor: "O interesse é a posição do Ministério Público e como a decisão a recebeu.",
  procurador: "O interesse é a tese da procuradoria e como a decisão a recebeu.",
  defensor: "O interesse é a tese da defensoria e como a decisão a recebeu.",
  perito: "O interesse é o laudo: conclusão, método, impugnação e se a decisão o seguiu.",
};

const synthesis = (content: ProfileContent) =>
  [
    `Você resume o padrão profissional de ${JURIMETRY_ROLES[content.role].name.toLowerCase()} a partir de decisões públicas já lidas e numeradas.`,
    DECIDES.has(content.role)
      ? "Mostre como decide o assunto e como apresentar um caso a quem decide."
      : "Mostre as teses e os recursos que mais usa, o que costuma ser aceito ou recusado e como se preparar para enfrentar ou atuar junto.",
    "Fale só de atuação profissional. Nunca de vida pessoal, crença, política, humor, caráter ou intenção.",
    "Não prometa resultado nem calcule chance: os números já estão no relatório. Correlação não é causa.",
    "Toda afirmação em position, patterns, works, avoid e evidence aponta pelo menos uma decisão pelo número, como [3]. Se divergem entre si, diga.",
    "Responda só com JSON:",
    '{"headline":"o padrão em uma frase","position":"entendimento em até quatro parágrafos","patterns":["padrão que se repete [n]"],"works":["o que costuma ser aceito [n]"],"avoid":["o que costuma ser recusado [n]"],"evidence":["prova que pesa [n]"],"tone":"como escrever e falar neste juízo ou diante deste profissional","approach":"estratégia recomendada para o caso, em passos","themes":[{"label":"tema","items":["ponto curto"]}]}',
    GUARDS,
  ].join("\n");

/** Usa a compra e escreve. Se a IA falhar, a compra continua valendo. */
export async function writeProfile(deps: ProfileDeps, who: Who, id: string, meta: RequestMeta) {
  const { row, content } = await loadRecord<ProfileContent>(deps, who, "judge", id);
  if (row.status === "insufficient") {
    throw new AppError("CONFLICT", "Não há decisões suficientes. Nada foi cobrado.");
  }
  const { db } = deps.hub;
  const open = await grantOpen(db, row.grantId);
  if (content.report && open) return view(deps, row, content);
  const grantId = open ? row.grantId : await freeGrant(db, who.organizationId, JUDGE_FEATURE);
  if (!grantId) throw new AppError("PLAN_LIMIT_REACHED", "Compre o relatório para abrir.");
  const readings =
    content.readings ?? (await readDecisions(deps, who, content.decisions, FOCUS[content.role]));
  if (readings.filter(Boolean).length < JUDGE_MINIMUM) {
    throw new AppError(
      "AI_INVALID_RESPONSE",
      "A leitura das decisões não terminou. Tente de novo.",
    );
  }
  const parsed = answer.safeParse(
    readJson(
      await ask(deps, who, {
        feature: "judge.report",
        model: "advanced",
        instructions: synthesis(content),
        text: [
          `<quem>${who_(content)}, ${findBody(content.bodyKey)?.name}</quem>`,
          `<assunto>${content.subject || "todos"}</assunto>`,
          `<caso>\n${content.caseText || "não informado"}\n</caso>`,
          `<decisoes>\n${digest(content.decisions, readings)}\n</decisoes>`,
        ].join("\n"),
        maxOutputTokens: 5_000,
      }),
    ),
  );
  if (!parsed.success) {
    throw new AppError("AI_INVALID_RESPONSE", "A IA não terminou o relatório. Tente de novo.");
  }
  const { position, patterns, works, avoid, evidence } = parsed.data;
  if (
    !citationsOk([position], content.decisions.length) ||
    !citationsOk([position, ...patterns, ...works, ...avoid, ...evidence], content.decisions.length)
  ) {
    throw new AppError(
      "AI_INVALID_RESPONSE",
      "O relatório citou uma decisão que não existe e foi descartado. Tente de novo.",
    );
  }
  const next: ProfileContent = { ...content, readings, report: parsed.data };
  const saved = await saveRecord(deps, row, next, { status: "ready", grantId });
  await log(deps, who, id, "judge_report", meta, { sources: content.decisions.length });
  return view(deps, saved, next);
}

/** Item à parte: a peça do caso escrita para quem vai decidir. */
export async function writePetition(
  deps: ProfileDeps,
  who: Who,
  id: string,
  input: { caseText?: string | undefined },
  meta: RequestMeta,
) {
  const { row, content } = await loadRecord<ProfileContent>(deps, who, "judge", id);
  const { db } = deps.hub;
  if (!content.report || !(await grantOpen(db, row.grantId))) {
    throw new AppError("CONFLICT", "Abra o relatório antes de pedir a petição.");
  }
  const caseText = (input.caseText?.trim() || content.caseText).slice(0, 12_000);
  if (caseText.length < 40) {
    throw new AppError("VALIDATION_ERROR", "Conte o caso para escrever a petição.");
  }
  const open = await grantOpen(db, row.extraGrantId);
  if (open && content.petition) return view(deps, row, content);
  const extraGrantId = open
    ? row.extraGrantId
    : await freeGrant(db, who.organizationId, PETITION_FEATURE);
  if (!extraGrantId) throw new AppError("PLAN_LIMIT_REACHED", "Compre a petição para escrever.");
  const { report } = content;
  const petition = await ask(deps, who, {
    feature: "judge.petition",
    model: "advanced",
    instructions: [
      "Você redige uma petição completa no Brasil para um advogado revisar e assinar.",
      "Adeque a ordem, o destaque e o tom ao que costuma ser aceito e às provas que pesam, segundo o perfil recebido.",
      "Nunca mencione na peça que houve análise de perfil ou estatística do julgador.",
      "Pode citar como precedente só as decisões recebidas, pelo número do processo e a data, e só no que elas dizem.",
      "Escreva em Markdown: endereçamento, qualificação, fatos, fundamentos, pedidos numerados, provas, valor da causa, local, data e assinatura.",
      GUARDS,
    ].join("\n"),
    text: [
      `<destino>${who_(content)}, ${findBody(content.bodyKey)?.name}</destino>`,
      `<perfil>\n${JSON.stringify({ entendimento: report.position, aceita: report.works, recusa: report.avoid, provas: report.evidence, tom: report.tone })}\n</perfil>`,
      `<decisoes>\n${content.decisions
        .slice(0, 20)
        .map(
          (item, i) =>
            `[${i + 1}] ${item.process}, ${br(item.date)}: ${content.readings?.[i]?.point ?? ""}`,
        )
        .join("\n")}\n</decisoes>`,
      `<caso>\n${caseText}\n</caso>`,
    ].join("\n"),
    maxOutputTokens: 7_000,
  });
  if (petition.length < 600) {
    throw new AppError("AI_INVALID_RESPONSE", "A petição não terminou. Tente de novo.");
  }
  const next: ProfileContent = { ...content, caseText, petition };
  const saved = await saveRecord(deps, row, next, { extraGrantId });
  await log(deps, who, id, "judge_petition", meta);
  return view(deps, saved, next);
}

function markdown(content: ProfileContent): string | null {
  const { report, decisions, readings } = content;
  if (!report || !readings) return null;
  const body = findBody(content.bodyKey)!;
  const total = tally(readings);
  return [
    `**${JURIMETRY_ROLES[content.role].name}:** ${who_(content)}. **Órgão:** ${body.name}. **Assunto:** ${content.subject || "todos"}.`,
    `**${report.headline}**`,
    section(
      "Card de estratégia",
      figure("mapa", {
        center: who_(content),
        branches: [
          { label: "Costuma aceitar", items: report.works.slice(0, 4).map(plainItem) },
          { label: "Costuma recusar", items: report.avoid.slice(0, 4).map(plainItem) },
          { label: "Provas que pesam", items: report.evidence.slice(0, 4).map(plainItem) },
          ...report.themes.slice(0, 3),
        ].filter((branch) => branch.items.length),
      }),
    ),
    section(
      "Como atuar",
      [report.approach, report.tone ? `**Tom.** ${report.tone}` : ""].filter(Boolean).join("\n\n"),
    ),
    numbers(decisions, readings, content.searched),
    section("Entendimento", report.position),
    section("Padrões que se repetem", list(report.patterns)),
    section("O que costuma ser aceito", list(report.works)),
    section("O que costuma ser recusado", list(report.avoid)),
    section("Provas que pesam", list(report.evidence)),
    section(
      "Método e limites",
      [
        `Período de ${br(content.from)} a ${br(content.to)}. Fonte: ${SOURCE_NAME[decisions[0]?.source ?? "djen"]}. Vimos ${JURIMETRY_ROLES[content.role].sees}.`,
        `Foram lidas ${total.read} decisões. É uma amostra do que está público, e processo em segredo não aparece. A faixa de 95% usa o método de Wilson.`,
        decisions.some((item) => item.digest)
          ? "Este órgão não tem serviço de dados. A leitura partiu de resumos das páginas oficiais encontradas, e os números não servem como estatística do órgão."
          : "",
        "O relatório mostra o que já foi decidido. Não prevê a próxima decisão e não fala da pessoa. O advogado confere o inteiro teor antes de citar.",
      ]
        .filter(Boolean)
        .join("\n\n"),
    ),
    annex(decisions, readings),
  ]
    .filter(Boolean)
    .join("\n\n");
}
const plainItem = (value: string) =>
  value
    .replace(/\s*\[\d+\]/g, "")
    .replace(/\.$/, "")
    .slice(0, 110);
export const SOURCE_NAME: Record<string, string> = {
  djen: "Diário de Justiça Eletrônico Nacional, do CNJ",
  stj: "espelhos de acórdãos do STJ",
  tst: "portal de jurisprudência do TST",
  tcu: "pesquisa pública do TCU",
  carf: "acórdãos públicos do CARF",
  web: "site oficial do órgão",
};

export async function profileFile(
  deps: ProfileDeps,
  who: Who,
  id: string,
  part: "report" | "petition",
  format: "pdf" | "docx",
) {
  const { row, content } = await loadRecord<ProfileContent>(deps, who, "judge", id);
  const { db } = deps.hub;
  const text =
    part === "report"
      ? (await grantOpen(db, row.grantId)) && markdown(content)
      : (await grantOpen(db, row.extraGrantId)) && content.petition;
  if (!text) throw new AppError("NOT_FOUND", "Este arquivo ainda não foi escrito.");
  return {
    data: await buildFile({
      format,
      title: part === "report" ? titleOf(content).slice(0, 120) : "Petição",
      markdown: text,
      look: part === "report" ? "report" : "piece",
    }),
    mime: FILE_MIME[format],
    name: `${part === "report" ? "jurimetria" : "peticao"}-${row.id.slice(0, 8)}.${format}`,
  };
}
