/**
 * Motor da Strategic Intelligence. Uma análise passa sempre pelo mesmo caminho: preparar (grátis),
 * abrir com a compra ou a franquia, juntar documentos, contas e decisões, sintetizar e conferir.
 */
import type { StudioContent } from "@verasjuris/ai";
import {
  judicialMovements,
  judicialProcesses,
  partnerAccounts,
  practiceRecords,
  professionalVerificationCases,
  strategicOpportunities,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  findTool,
  JUDGE_MINIMUM,
  STRATEGIC_PLAN_FEATURE,
  toolFeature,
  TOPIC_BODIES,
  TWIN_FEATURE,
  WAR_AGENTS,
  WAR_STAGES,
  type RunToolInput,
  type StrategicTool,
  type ToolSection,
} from "@verasjuris/validation";
import { and, count, desc, eq, gte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { buildFile, FILE_MIME } from "../assistant/files.js";
import { documentContent } from "../assistant/service.js";
import type { AsUser } from "../assistant/tools.js";
import type { RequestMeta } from "../auth/service.js";
import type { DocumentModuleDeps } from "../documents/service.js";
import { readSetting } from "../platform-admin/settings.js";
import {
  ask,
  createRecord,
  feature,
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
  type RecordKind,
  type RecordRow,
  type Who,
} from "../practice/records.js";
import { figure } from "../reports/render.js";
import { companyFacts, creditFacts, NO_FACTS, settlementFacts, type Facts } from "./facts.js";
import { fileFacts } from "./forensics.js";
import { SOURCE_NAME, type ProfileDeps } from "./profile.js";
import {
  annex,
  br,
  citationsOk,
  digest,
  list,
  numbers,
  readDecisions,
  section,
  table,
  type Reading,
} from "./reader.js";
import { collectTopic, type Decision } from "./sources.js";

export type ToolDeps = ProfileDeps & { documents: DocumentModuleDeps };
export type Caller = Who & { api: AsUser; meta: RequestMeta };
type Turn = { by: "pessoa" | "papel"; role: string; text: string; at: string };
type Graph = { links: Array<[string, string, string]> };
type Mind = { center: string; branches: Array<{ label: string; items: string[] }> };
type Value = string | string[] | string[][] | Graph | Mind;
type Output = Record<string, Value>;
export type ToolContent = {
  tool: string;
  values: Record<string, string>;
  caseText: string;
  documents: Array<{ id: string; name: string }>;
  media: RunToolInput["media"];
  purpose: string;
  /** Casos do escritório que a pessoa autorizou cruzar: número, título e área. */
  portfolio: string;
  found: { searched: number; decisions: Decision[]; from: string; to: string } | null;
  readings: Array<Reading | null> | null;
  facts: Facts | null;
  output: Output | null;
  turns: Turn[];
  stage: string | null;
  /** O que os documentos dizem, para não reler tudo a cada fala. */
  brief: string | null;
  process: { id: string; number: string; seen: string | null; timeline: string } | null;
  history: Array<{ at: string; text: string }>;
  tries: number;
};

export const MAX_TURNS = 40;
const MAX_TRIES = 8;
const MAX_BYTES = 40 * 1024 * 1024;
const RUNNING_FOR = 6 * 60_000;
const KEY = "strategic";

export type StrategicSettings = { off: string[]; economy: string[] };
export async function strategicSettings(db: ToolDeps["hub"]["db"]): Promise<StrategicSettings> {
  const saved = (await readSetting(db, KEY))?.value as Partial<StrategicSettings> | undefined;
  return { off: saved?.off ?? [], economy: saved?.economy ?? [] };
}
export const STRATEGIC_KEY = KEY;

export const kindOf = (tool: StrategicTool): RecordKind =>
  tool.key === "twin" ? "twin" : tool.live ? "sim" : "tool";
const KINDS = ["tool", "sim", "twin"] as const;
async function load(deps: ToolDeps, who: Who, id: string) {
  requireMember(who);
  const row = await deps.hub.db.query.practiceRecords.findFirst({
    where: eq(practiceRecords.id, id),
    columns: { kind: true },
  });
  const kind = KINDS.find((item) => item === row?.kind);
  if (!kind) throw new AppError("NOT_FOUND", "Não encontramos esta análise.");
  const found = await loadRecord<ToolContent>(deps, who, kind, id);
  return { ...found, tool: findTool(found.content.tool)! };
}

/* ─── Direito de uso ─── */

const monthStart = () => {
  const now = new Date(Date.now() - 3 * 3_600_000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 3));
};
/** Franquia do plano mensal: cada análise conta uma vez; gêmeo ativo conta todo mês. */
export async function quota(db: ToolDeps["hub"]["db"], organizationId: string) {
  const plan = await feature(db, organizationId, STRATEGIC_PLAN_FEATURE);
  if (!plan.allowed) return null;
  const [used] = await db
    .select({ value: count() })
    .from(practiceRecords)
    .where(
      and(
        eq(practiceRecords.organizationId, organizationId),
        eq(practiceRecords.covered, true),
        or(gte(practiceRecords.createdAt, monthStart()), eq(practiceRecords.kind, "twin")),
      ),
    );
  return { limit: plan.limitValue ?? 0, used: used?.value ?? 0 };
}
async function twinRoom(db: ToolDeps["hub"]["db"], organizationId: string) {
  const own = await feature(db, organizationId, TWIN_FEATURE);
  if (!own.allowed) return false;
  const [used] = await db
    .select({ value: count() })
    .from(practiceRecords)
    .where(
      and(
        eq(practiceRecords.organizationId, organizationId),
        eq(practiceRecords.kind, "twin"),
        eq(practiceRecords.covered, false),
        ne(practiceRecords.status, "draft"),
      ),
    );
  return (used?.value ?? 0) < (own.limitValue ?? 0);
}

/** Já aberta? Se não, o que abriria: compra avulsa primeiro, franquia depois. */
async function access(deps: ToolDeps, row: RecordRow, tool: StrategicTool) {
  const { db } = deps.hub;
  const opened = row.status !== "draft" && row.status !== "insufficient";
  if (tool.key === "twin") {
    if (opened) {
      const kept = row.covered
        ? (await feature(db, row.organizationId, STRATEGIC_PLAN_FEATURE)).allowed
        : (await feature(db, row.organizationId, TWIN_FEATURE)).allowed;
      if (kept) return { open: true, grantId: null, covered: row.covered };
    }
    if (await twinRoom(db, row.organizationId))
      return { open: false, grantId: null, covered: false };
  } else {
    if (row.covered) return { open: true, grantId: null, covered: true };
    if (await grantOpen(db, row.grantId))
      return { open: true, grantId: row.grantId, covered: false };
    const grantId = await freeGrant(db, row.organizationId, toolFeature(tool.key));
    if (grantId) return { open: false, grantId, covered: false };
  }
  const plan = await quota(db, row.organizationId);
  return plan && plan.used < plan.limit ? { open: false, grantId: null, covered: true } : null;
}

/** Marca como em andamento antes de gastar IA. Se falhar, a compra volta a ficar livre. */
async function claim(deps: ToolDeps, row: RecordRow, content: ToolContent, tool: StrategicTool) {
  if (row.status === "running" && Date.now() - row.updatedAt.getTime() < RUNNING_FOR) {
    throw new AppError("CONFLICT", "Esta análise já está em andamento. Espere terminar.");
  }
  if (content.tries >= MAX_TRIES) {
    throw new AppError("RATE_LIMIT", "Esta análise falhou muitas vezes. Fale com o atendimento.");
  }
  const right = await access(deps, row, tool);
  if (!right) throw new AppError("PLAN_LIMIT_REACHED", "Compre a análise ou assine um plano.");
  const next = { ...content, tries: content.tries + 1 };
  const claimed = await saveRecord(deps, row, next, {
    status: "running",
    grantId: right.grantId,
    covered: right.covered,
  }).catch((error: unknown) => {
    // Duas análises disputando a mesma compra: a segunda perde.
    if (error instanceof AppError) throw error;
    throw new AppError("CONFLICT", "Esta compra acabou de ser usada em outra análise.");
  });
  const release = () =>
    saveRecord(deps, claimed, next, {
      status: row.status === "running" ? "draft" : row.status,
      ...(right.open ? {} : { grantId: null, covered: false }),
    }).catch(() => null);
  return { claimed, content: next, release };
}

/* ─── Pesquisa de patrimônio: só profissional conferido ─── */

const RESTRICTED_PER_DAY = 10;
export async function isProfessional(deps: Pick<ToolDeps, "hub">, userId: string) {
  const { db } = deps.hub;
  const [verified, partner] = await Promise.all([
    db.query.professionalVerificationCases.findFirst({
      where: and(
        eq(professionalVerificationCases.userId, userId),
        eq(professionalVerificationCases.status, "verified"),
      ),
      columns: { id: true, expiresAt: true },
    }),
    db.query.partnerAccounts.findFirst({
      where: and(eq(partnerAccounts.userId, userId), eq(partnerAccounts.status, "approved")),
      columns: { userId: true },
    }),
  ]);
  return Boolean(partner || (verified && (!verified.expiresAt || verified.expiresAt > new Date())));
}
async function assertRestricted(deps: ToolDeps, who: Who) {
  if (!(await isProfessional(deps, who.account.user.id))) {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      "Pesquisa de patrimônio é só para advogado com OAB conferida. Envie seu registro em Perfil profissional.",
    );
  }
  const [today] = await deps.hub.db
    .select({ value: count() })
    .from(practiceRecords)
    .where(
      and(
        eq(practiceRecords.userId, who.account.user.id),
        eq(practiceRecords.kind, "tool"),
        sql`${practiceRecords.mode} in ('assets','recovery','hunter')`,
        gte(practiceRecords.createdAt, new Date(Date.now() - 86_400_000)),
      ),
    );
  if ((today?.value ?? 0) >= RESTRICTED_PER_DAY) {
    throw new AppError("RATE_LIMIT", "Você atingiu o limite de pesquisas de patrimônio de hoje.");
  }
}

/* ─── Preparar ─── */

/** Lista curta dos casos que a própria pessoa acessa, sem nome de cliente. */
async function portfolio(who: Caller) {
  const answer = await who
    .api<{ matters?: Json[]; items?: Json[] }>(
      "GET",
      `/v1/organizations/${who.organizationId}/matters?limit=100`,
    )
    .catch(() => null);
  return (answer?.matters ?? answer?.items ?? [])
    .slice(0, 100)
    .map((item) =>
      [item.internalCode ?? item.code ?? item.id, item.title, item.area ?? item.legalArea]
        .filter((value) => typeof value === "string")
        .join(" | "),
    )
    .join("\n");
}
type Json = Record<string, unknown>;

async function processOf(deps: ToolDeps, who: Caller, id: string) {
  const known = await deps.hub.db.query.judicialProcesses.findFirst({
    where: and(
      eq(judicialProcesses.id, id),
      eq(judicialProcesses.organizationId, who.organizationId),
    ),
    columns: { legalMatterId: true },
  });
  if (!known) throw new AppError("NOT_FOUND", "Não encontramos este processo.");
  // Pela rota, valem as permissões e o sigilo do processo.
  const { process } = await who.api<{ process: { cnjNumber: string } }>(
    "GET",
    `/v1/organizations/${who.organizationId}/matters/${known.legalMatterId}/judicial-processes/${id}`,
  );
  return { id, number: process.cnjNumber, ...(await timeline(deps, who.organizationId, id)) };
}
export async function timeline(deps: Pick<ToolDeps, "hub">, organizationId: string, id: string) {
  const rows = await deps.hub.db.query.judicialMovements.findMany({
    where: and(
      eq(judicialMovements.judicialProcessId, id),
      eq(judicialMovements.organizationId, organizationId),
    ),
    orderBy: desc(judicialMovements.occurredAt),
    limit: 80,
  });
  return {
    seen: rows[0]?.id ?? null,
    timeline: rows
      .map(
        (row) =>
          `${br(row.occurredAt.toISOString().slice(0, 10))}: ${row.title}${row.description ? `. ${row.description.slice(0, 400)}` : ""}`,
      )
      .join("\n"),
  };
}

export async function startTool(deps: ToolDeps, who: Caller, input: RunToolInput) {
  requireMember(who);
  const tool = findTool(input.tool)!;
  if ((await strategicSettings(deps.hub.db)).off.includes(tool.key)) {
    throw new AppError("CONFLICT", "Esta ferramenta está pausada pela administração.");
  }
  if (tool.restricted) await assertRestricted(deps, who);
  const { values } = input;
  const documents = [];
  for (const id of new Set(input.documentIds)) {
    const { document } = await who
      .api<{ document?: { title?: string } } & { title?: string }>(
        "GET",
        `/v1/organizations/${who.organizationId}/documents/${id}`,
      )
      .then((answer) => ({ document: answer.document ?? answer }));
    documents.push({ id, name: document.title ?? "Documento" });
  }
  const caseText = [await storyText(deps, who, input.storyId), values.caso]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 14_000);
  const process =
    tool.key === "twin"
      ? await processOf(
          deps,
          who,
          z
            .string()
            .uuid()
            .parse(input.processId ?? values.processo),
        )
      : null;
  const found = tool.uses.includes("decisoes")
    ? await collectTopic(deps.source, {
        ...(values.tribunal
          ? { court: values.tribunal }
          : tool.key === "thesis"
            ? { court: "stj" }
            : {}),
        subject: values.assunto ?? "",
        ...(values.instituicao ? { party: values.instituicao } : {}),
        months: 12,
        most: 50,
        keep: true,
      })
    : null;
  const content: ToolContent = {
    tool: tool.key,
    values,
    caseText,
    documents,
    media: input.media,
    purpose: input.purpose,
    portfolio: values.carteira?.startsWith("Sim") ? await portfolio(who) : "",
    found,
    readings: null,
    facts: null,
    output: null,
    turns: [],
    stage: null,
    brief: null,
    process,
    history: [],
    tries: 0,
  };
  const enough = !found || found.decisions.length >= JUDGE_MINIMUM;
  const row = await createRecord(
    deps,
    who,
    {
      kind: kindOf(tool),
      title: input.title || (process ? `Processo ${process.number}` : tool.name),
      status: enough ? "draft" : "insufficient",
      mode: tool.key,
      sources: found?.decisions.length ?? documents.length,
      content,
    },
    who.meta,
  );
  if (tool.restricted) {
    await log(deps, who, row.id, "patrimony_declared", who.meta, {
      tool: tool.key,
      purpose: input.purpose,
      process: values.processo ?? "",
    });
  }
  return view(deps, row, content, tool);
}

/* ─── Executar ─── */

const shapes = (parts: readonly ToolSection[]) =>
  parts
    .map((part) => {
      const example = {
        text: '"texto em Markdown"',
        list: '["item"]',
        table: `[[${(part.columns ?? []).map((name) => `"${name}"`).join(",")}]]`,
        mind: '{"center":"tema","branches":[{"label":"ramo","items":["ponto curto"]}]}',
        graph: '{"links":[["quem ou o quê","com quem ou o quê","vínculo, data e fonte"]]}',
      }[part.type];
      return `"${part.key}": ${example}  // ${part.title}`;
    })
    .join(",\n");

const words = (most: number) => z.string().trim().max(most);
const cellValue = z.union([z.string(), z.number(), z.null()]).transform((v) =>
  String(v ?? "")
    .trim()
    .slice(0, 1_500),
);
const SHAPE: Record<ToolSection["type"], z.ZodType<Value>> = {
  text: words(30_000).min(1),
  list: z.array(words(1_500)).max(40),
  table: z.array(z.array(cellValue).max(8)).max(40),
  mind: z.object({
    center: words(80).min(1),
    branches: z
      .array(z.object({ label: words(80).min(1), items: z.array(words(120)).max(6).default([]) }))
      .min(1)
      .max(8),
  }),
  graph: z.object({ links: z.array(z.tuple([words(80), words(80), words(80)])).max(60) }),
};
const opportunity = z.object({
  title: words(200).min(3),
  basis: words(1_000).default(""),
  risk: z.enum(["baixo", "medio", "alto"]).catch("medio"),
  value: z.number().min(0).max(1e11).nullable().catch(null),
  due: z.iso.date().nullable().catch(null),
});

function parseOutput(tool: StrategicTool, raw: string) {
  const body = readJson(raw) as Json | null;
  if (!body) return null;
  const output: Output = {};
  let missing = 0;
  for (const part of tool.sections) {
    const parsed = SHAPE[part.type].safeParse(body[part.key]);
    if (parsed.success) output[part.key] = parsed.data;
    else missing += 1;
  }
  // Uma parte vazia é aceitável; um relatório pela metade, não.
  if (missing > Math.floor(tool.sections.length / 3)) return null;
  const opportunities = z.array(opportunity).max(15).safeParse(body.oportunidades);
  return { output, opportunities: opportunities.success ? opportunities.data : [] };
}

/** Norma fora da lista conferida sai marcada, para o advogado checar antes de usar. */
export function flagLaw(value: string, basis: readonly string[], known: string): string {
  const base = `${basis.join(" ")} ${known}`;
  const laws = new Set(
    [...base.matchAll(/\d{1,2}\.\d{3}|\b\d{2,5}\/\d{2,4}/g)].map((m) => m[0].split("/")[0]!),
  );
  const articles = new Set<string>();
  for (const match of base.matchAll(
    /arts?\.?\s*([\d.ºoA-Z,\s-]+(?:(?:\s?a\s|\se\s)[\d.ºoA-Z-]+)*)/gi,
  )) {
    const text = match[1]!;
    for (const range of text.matchAll(/([\d.]+)\S*\s+a\s+([\d.]+)/g)) {
      const [from, to] = [range[1]!, range[2]!].map((n) => Number(n.replace(/\./g, "")));
      for (let n = from!; n <= Math.min(to!, from! + 200); n += 1) articles.add(String(n));
    }
    for (const n of text.match(/\d[\d.]*/g) ?? []) articles.add(n.replace(/\./g, ""));
  }
  return value
    .replace(
      /\b(Lei(?: Complementar| n[ºo.]*)*|LC|Decreto(?:-Lei)?|MP|EC|S[úu]mula(?: Vinculante)?)\s+(?:n[ºo.]*\s*)?(\d(?:[\d.]*\d)?)(?:\/\d{2,4})?(?![\d/]|\s*\[conferir)/g,
      (all, name: string, number: string) =>
        (/^S/.test(name)
          ? new RegExp(`S[úu]mula\\D{0,20}${number}\\b`).test(base)
          : laws.has(number)) ||
        (/^(LC|EC|Lei Comp)/.test(name) && new RegExp(`\\b${number}/`).test(base))
          ? all
          : `${all} [conferir]`,
    )
    .replace(/\barts?\.\s*(\d(?:[\d.]*\d)?)(?!\d|\s*\[conferir)/gi, (all, number: string) =>
      articles.has(number.replace(/\.$/, "").replace(/\./g, "")) ? all : `${all} [conferir]`,
    );
}
const mapText = (value: Value, change: (text: string) => string): Value => {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) {
    return value.map((item) => (Array.isArray(item) ? item.map(change) : change(item))) as Value;
  }
  return value;
};
const allText = (output: Output) => JSON.stringify(output);

async function documentsFor(deps: ToolDeps, who: Caller, content: ToolContent, technical: boolean) {
  const attach: StudioContent[] = [];
  const reports = [];
  let size = 0;
  for (const [i, item] of content.documents.entries()) {
    const file = await documentContent(
      { db: deps.hub.db, documents: deps.documents },
      who,
      item.id,
    ).catch((error: unknown) => {
      if (technical) return null;
      throw error;
    });
    if (!file) continue;
    size += file.data.length;
    if (size > MAX_BYTES) {
      throw new AppError("VALIDATION_ERROR", "Os documentos passam de 40 MB juntos. Envie menos.");
    }
    attach.push(
      { type: "input_text", text: `Documento [D${i + 1}]: ${file.name}` },
      ...file.content,
    );
    if (technical) reports.push(await fileFacts(file));
  }
  return { attach, reports };
}

function forensicMarkdown(
  reports: Awaited<ReturnType<typeof documentsFor>>["reports"],
  media: ToolContent["media"],
) {
  return [
    ...reports.map((file, i) =>
      [
        `### D${i + 1}. ${file.name}`,
        table(["Dado", "Valor"], [["SHA-256", file.sha256], ...file.facts]),
        file.alerts.length ? list(file.alerts) : "Nenhum alerta técnico neste arquivo.",
      ].join("\n\n"),
    ),
    ...media.map((file) =>
      [
        `### ${file.name}`,
        table(
          ["Dado", "Valor"],
          [
            ["SHA-256", file.sha256],
            ["Tamanho", `${file.size.toLocaleString("pt-BR")} bytes`],
            ["Alterado no aparelho em", file.modified],
            ...(file.created ? [["Gravado em, segundo o arquivo", file.created]] : []),
          ],
        ),
        "Calculado no aparelho de quem enviou. O áudio ou vídeo não foi guardado aqui.",
      ].join("\n\n"),
    ),
  ].join("\n\n");
}

async function gatherFacts(
  deps: ToolDeps,
  who: Caller,
  content: ToolContent,
  tool: StrategicTool,
): Promise<Facts> {
  const org = `/v1/organizations/${who.organizationId}`;
  const { values } = content;
  const parts: Facts[] = [];
  if (tool.uses.includes("acordo")) parts.push(settlementFacts(values));
  if (tool.uses.includes("credito")) parts.push(await creditFacts(who.api, org, values));
  if (tool.uses.includes("empresa")) {
    if (values.cnpjs) parts.push(await companyFacts(who.api, org, values.cnpjs, values.nome ?? ""));
    if (values.nome) {
      const daily = await collectTopic(deps.source, {
        subject: "",
        party: values.nome,
        months: 12,
        most: 25,
        keep: false,
      }).catch(() => null);
      parts.push({
        ...NO_FACTS,
        markdown: section(
          "Processos no Diário de Justiça",
          daily?.decisions.length
            ? [
                table(
                  ["Processo", "Tribunal", "Data", "Ato"],
                  daily.decisions.map((item) => [
                    item.process,
                    item.court,
                    br(item.date),
                    item.type,
                  ]),
                ),
                "Busca pelo nome, nos últimos 12 meses. Pode haver homônimo: confira a parte antes de usar.",
              ].join("\n\n")
            : daily
              ? "O nome não apareceu nos últimos 12 meses."
              : "O Diário de Justiça não respondeu agora.",
        ),
      });
    }
  }
  return {
    markdown: parts
      .map((part) => part.markdown)
      .filter(Boolean)
      .join("\n\n"),
    nodes: parts.flatMap((part) => part.nodes),
    links: parts.flatMap((part) => part.links),
  };
}

const instructions = (tool: StrategicTool, content: ToolContent) =>
  [
    `Você é a ferramenta "${tool.name}" do VerasJuris e trabalha para um advogado no Brasil.`,
    tool.instructions,
    "Escreva em português simples, frases curtas, sem repetir a mesma ideia em duas partes.",
    content.found
      ? "Toda afirmação sobre decisões aponta o número dela, como [3]. Não refaça as contas: elas já estão no relatório."
      : "",
    content.documents.length
      ? `Os documentos se chamam ${content.documents.map((_, i) => `[D${i + 1}]`).join(", ")}. Cite o documento em cada achado.`
      : "",
    "Probabilidade só como baixa, média ou alta, com o motivo. Nunca invente percentual.",
    `Normas já conferidas, que você pode citar:\n${tool.basis.map((item) => `- ${item}`).join("\n")}\nOutra norma ou súmula só se estiver nos documentos; senão escreva [conferir fundamento: assunto].`,
    "Responda só com JSON, com exatamente estas chaves. Nas tabelas, uma lista por linha, na ordem das colunas, sem repetir o cabeçalho:",
    `{\n${shapes(tool.sections)}${
      tool.opportunities
        ? ',\n"oportunidades": [{"title":"direito ou crédito, sem nome de pessoa","basis":"fundamento curto","risk":"baixo|medio|alto","value":null,"due":null}]  // value em reais só se estiver nos documentos; due em AAAA-MM-DD'
        : ""
    }\n}`,
    GUARDS.replace(
      "- Cite lei ou decisão só se ela estiver nas informações recebidas.",
      "- Cite lei ou decisão só se ela estiver nas informações recebidas ou na lista de normas conferidas.",
    ),
  ]
    .filter(Boolean)
    .join("\n");

const known = (tool: StrategicTool, content: ToolContent) =>
  tool.fields
    .filter((field) => field.key !== "caso" && content.values[field.key])
    .map((field) => {
      const value = content.values[field.key]!;
      return `${field.label}: ${field.type === "date" ? br(value) : value}`;
    })
    .join("\n");

async function synthesize(
  deps: ToolDeps,
  who: Who,
  tool: StrategicTool,
  content: ToolContent,
  attach: StudioContent[],
) {
  const { economy } = await strategicSettings(deps.hub.db);
  const text = [
    `<hoje>${br(new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10))}</hoje>`,
    `<informado>\n${known(tool, content)}\n</informado>`,
    `<caso>\n${content.caseText || "não informado"}\n</caso>`,
    content.facts?.markdown
      ? `<dados_prontos>\n${content.facts.markdown.replace(/```[\s\S]*?```/g, "")}\n</dados_prontos>`
      : "",
    content.portfolio ? `<carteira>\n${content.portfolio}\n</carteira>` : "",
    content.found && content.readings
      ? `<decisoes>\n${digest(content.found.decisions, content.readings)}\n</decisoes>`
      : "",
    content.process
      ? `<processo numero="${content.process.number}">\n${content.process.timeline || "sem andamentos"}\n</processo>`
      : "",
    content.output && tool.key === "twin"
      ? `<analise_anterior>\n${allText(content.output).slice(0, 8_000)}\n</analise_anterior>`
      : "",
    content.brief ? `<resumo_dos_documentos>\n${content.brief}\n</resumo_dos_documentos>` : "",
    content.turns.length
      ? `<simulacao>\n${content.turns.map((turn) => `${turn.role}: ${turn.text}`).join("\n")}\n</simulacao>`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const raw = await ask(deps, who, {
    feature: `strategic.${tool.key}`,
    model: economy.includes(tool.key) ? "economy" : "advanced",
    instructions: instructions(tool, content),
    text,
    attach,
    maxOutputTokens: 12_000,
  });
  const parsed = parseOutput(tool, raw);
  if (!parsed) {
    throw new AppError("AI_INVALID_RESPONSE", "A IA não terminou a análise. Tente de novo.");
  }
  const whole = allText(parsed.output);
  const cited = [...whole.matchAll(/\[D(\d+)\]/g)].every(
    (match) => Number(match[1]) >= 1 && Number(match[1]) <= content.documents.length,
  );
  if (!cited || (content.found && !citationsOk([whole], content.found.decisions.length))) {
    throw new AppError(
      "AI_INVALID_RESPONSE",
      "A análise citou uma fonte que não existe e foi descartada. Tente de novo.",
    );
  }
  const base = `${content.caseText} ${content.facts?.markdown ?? ""} ${content.found ? digest(content.found.decisions, content.readings ?? []) : ""}`;
  for (const key of Object.keys(parsed.output)) {
    parsed.output[key] = mapText(parsed.output[key]!, (value) => flagLaw(value, tool.basis, base));
  }
  return parsed;
}

async function keepOpportunities(
  deps: ToolDeps,
  who: Who,
  row: RecordRow,
  tool: StrategicTool,
  found: Array<z.output<typeof opportunity>>,
) {
  if (!tool.opportunities || !found.length) return;
  await deps.hub.db.insert(strategicOpportunities).values(
    found.map((item) => ({
      organizationId: who.organizationId,
      userId: who.account.user.id,
      recordId: row.id,
      toolKey: tool.key,
      title: item.title,
      basis: item.basis,
      risk: item.risk,
      potentialCents: item.value ? Math.round(item.value * 100) : null,
      dueOn: item.due,
    })),
  );
}

export async function runTool(deps: ToolDeps, who: Caller, id: string) {
  const { row, content: saved, tool } = await load(deps, who, id);
  if (row.status === "insufficient") {
    throw new AppError("CONFLICT", "Não há decisões suficientes. Nada foi cobrado.");
  }
  if (saved.output && row.status === "ready") return view(deps, row, saved, tool);
  if (tool.live && saved.turns.length < 2) {
    throw new AppError("CONFLICT", "Faça a simulação antes de pedir o relatório.");
  }
  if (tool.restricted && !(await isProfessional(deps, who.account.user.id))) {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      "Pesquisa de patrimônio é só para advogado com OAB conferida.",
    );
  }
  const { claimed, content, release } = await claim(deps, row, saved, tool);
  try {
    const technical = tool.uses.includes("arquivo");
    const { attach, reports } = tool.live
      ? { attach: [], reports: [] }
      : await documentsFor(deps, who, content, technical);
    content.facts = technical
      ? {
          ...NO_FACTS,
          markdown: section("Ficha técnica dos arquivos", forensicMarkdown(reports, content.media)),
        }
      : await gatherFacts(deps, who, content, tool);
    if (content.found) {
      content.readings ??= await readDecisions(deps, who, content.found.decisions);
      if (content.readings.filter(Boolean).length < JUDGE_MINIMUM) {
        content.readings = null;
        throw new AppError(
          "AI_INVALID_RESPONSE",
          "A leitura das decisões não terminou. Tente de novo.",
        );
      }
    }
    const { output, opportunities } = await synthesize(deps, who, tool, content, attach);
    const next: ToolContent = {
      ...content,
      output,
      tries: 0,
      history: [
        ...content.history,
        { at: new Date().toISOString(), text: firstLine(tool, output) },
      ].slice(-24),
    };
    const done = await saveRecord(deps, claimed, next, { status: "ready" });
    await keepOpportunities(deps, who, done, tool, opportunities);
    await log(deps, who, id, "strategic_report", who.meta, { tool: tool.key });
    return view(deps, done, next, tool);
  } catch (error) {
    await release();
    throw error;
  }
}
const firstLine = (tool: StrategicTool, output: Output) => {
  const part = tool.sections.find((item) => item.type === "text" && output[item.key]);
  return part
    ? String(output[part.key])
        .split(/\n|(?<=\.)\s/)[0]!
        .slice(0, 300)
    : "Análise atualizada.";
};

/* ─── Simulações ─── */

const HEARING = (values: Record<string, string>) =>
  [
    `Simule ${values.tipo?.toLowerCase()} no Brasil. A pessoa treina como ${values.papel?.toLowerCase()}.`,
    "Faça todos os outros papéis, um por vez, e diga qual é no campo role: juiz, advogado da outra parte, testemunha, conciliador, promotor.",
    "Uma fala curta por vez, que peça resposta. Faça perguntas difíceis e realistas.",
    "Nunca sugira o que a testemunha ou a parte deve dizer nem ajude a mudar fato. Se a pessoa pedir isso, recuse e explique que depoimento falso é crime (CP, art. 342).",
  ].join("\n");
const WAR = (role: string, stage: string, values: Record<string, string>) =>
  [
    `Simule a fase "${stage}" de um processo no Brasil. A pessoa atua por: ${values.polo}.`,
    `Você fala como ${role} e mais ninguém. Seja técnico, firme e concreto sobre este caso.`,
    "Ataque os pontos fracos de verdade: prova que falta, preliminar, prescrição, contradição, valor. Na sentença e no acórdão, decida e fundamente.",
    "Até quatro parágrafos curtos. Termine com a pergunta ou o ponto que a pessoa precisa responder.",
  ].join("\n");

export async function playTurn(
  deps: ToolDeps,
  who: Caller,
  id: string,
  input: { text: string; stage?: string | undefined },
) {
  const { row, content: saved, tool } = await load(deps, who, id);
  if (!tool.live) throw new AppError("CONFLICT", "Esta ferramenta não tem simulação.");
  if (row.status === "ready") throw new AppError("CONFLICT", "Esta simulação já terminou.");
  if (saved.turns.length >= MAX_TURNS) {
    throw new AppError("PLAN_LIMIT_REACHED", "A simulação chegou ao fim. Peça o relatório.");
  }
  const stage = WAR_STAGES.find(([key]) => key === input.stage) ?? null;
  if (tool.key === "warroom" && !stage) throw new AppError("VALIDATION_ERROR", "Escolha a fase.");
  if (saved.turns.length && !input.text && (!stage || stage[0] === saved.stage)) {
    throw new AppError("VALIDATION_ERROR", "Escreva ou fale sua resposta.");
  }
  const { claimed, content, release } = await claim(deps, row, saved, tool);
  try {
    if (content.documents.length && !content.brief) {
      const { attach } = await documentsFor(deps, who, content, false);
      content.brief = await ask(deps, who, {
        feature: `strategic.${tool.key}`,
        model: "economy",
        instructions: `Resuma os documentos do processo em até 40 linhas: fatos, datas, valores, provas, pedidos, defesa e contradições. Cite [D1], [D2].\n${GUARDS}`,
        text: "Documentos a seguir.",
        attach,
        maxOutputTokens: 4_000,
      });
    }
    const now = new Date().toISOString();
    const mine: Turn[] = input.text
      ? [{ by: "pessoa", role: "Você", text: input.text, at: now }]
      : [];
    const turns = [...content.turns, ...mine];
    const agent = stage ? WAR_AGENTS[stage[2]] : "";
    const raw = await ask(deps, who, {
      feature: `strategic.${tool.key}`,
      model: "advanced",
      instructions: [
        stage ? WAR(agent, stage[1], content.values) : HEARING(content.values),
        `Pode citar só estas normas:\n${tool.basis.map((item) => `- ${item}`).join("\n")}`,
        'Responda só com JSON: {"role":"quem fala","text":"a fala"}',
        GUARDS,
      ].join("\n"),
      text: [
        `<caso>\n${content.caseText}\n</caso>`,
        content.brief ? `<documentos>\n${content.brief}\n</documentos>` : "",
        `<conversa>\n${
          turns
            .map((turn) => `${turn.role}: ${turn.text}`)
            .join("\n")
            .slice(-24_000) || "Comece."
        }\n</conversa>`,
      ].join("\n"),
      maxOutputTokens: 2_500,
    });
    const reply = z
      .object({ role: words(80).default(""), text: words(8_000).min(2) })
      .safeParse(readJson(raw));
    if (!reply.success)
      throw new AppError("AI_INVALID_RESPONSE", "A simulação não respondeu. Tente de novo.");
    const next: ToolContent = {
      ...content,
      tries: 0,
      stage: stage?.[0] ?? null,
      turns: [
        ...turns,
        {
          by: "papel",
          role: agent || reply.data.role || "Juiz ou juíza",
          text: flagLaw(reply.data.text, [...tool.basis, "CP, art. 342"], content.caseText),
          at: now,
        },
      ],
    };
    const done = await saveRecord(deps, claimed, next, { status: "playing" });
    return view(deps, done, next, tool);
  } catch (error) {
    await release();
    throw error;
  }
}

/* ─── Gêmeo digital ─── */

/** Refaz quando há novidade. Roda sozinho no máximo uma vez por dia em cada processo. */
export async function refreshTwin(deps: ToolDeps, who: Who, id: string, by: RequestMeta) {
  const { row, content: saved, tool } = await load(deps, who, id);
  if (tool.key !== "twin" || !saved.process || row.status !== "ready") {
    throw new AppError("CONFLICT", "Este processo ainda não tem a primeira análise.");
  }
  const news = await timeline(deps, who.organizationId, saved.process.id);
  if (news.seen === saved.process.seen) return view(deps, row, saved, tool);
  const { claimed, content, release } = await claim(deps, row, saved, tool);
  try {
    const next: ToolContent = { ...content, tries: 0, process: { ...saved.process, ...news } };
    const { output } = await synthesize(deps, who, tool, next, []);
    next.output = output;
    next.history = [
      ...next.history,
      { at: new Date().toISOString(), text: firstLine(tool, output) },
    ].slice(-24);
    const done = await saveRecord(deps, claimed, next, { status: "ready" });
    await log(deps, who, id, "strategic_refresh", by, { tool: tool.key });
    return view(deps, done, next, tool);
  } catch (error) {
    await release();
    throw error;
  }
}

/* ─── Ver, listar e baixar ─── */

export function toolMarkdown(content: ToolContent, tool: StrategicTool): string | null {
  const { output, found, readings, facts } = content;
  if (!output) return null;
  const body = tool.sections.map((part) => {
    const value = output[part.key];
    if (!value) return "";
    if (part.type === "text")
      return section(part.title, String(value).replace(/^#{1,2} /gm, "### "));
    if (part.type === "list") return section(part.title, list(value as string[]));
    if (part.type === "table") {
      const rows = (value as string[][])
        .filter((row) => row.some(Boolean))
        .map((row) => part.columns!.map((_, i) => row[i] || "Não informado"));
      return section(
        part.title,
        rows.length ? table([...part.columns!], rows) : "Nada encontrado.",
      );
    }
    if (part.type === "mind") return section(part.title, figure("mapa", value));
    const nodes = [...(facts?.nodes ?? [])];
    const idOf = (label: string) => {
      const same = nodes.find((node) => node.label.toLowerCase() === label.toLowerCase());
      if (same) return same.id;
      nodes.push({ id: `x${nodes.length}`, label, kind: "Citado nos documentos" });
      return `x${nodes.length - 1}`;
    };
    const links = [
      ...(facts?.links ?? []),
      ...(value as Graph).links.map(([from, to, label]) => ({
        from: idOf(from),
        to: idOf(to),
        label,
      })),
    ];
    const shown = nodes.slice(0, 40);
    const ids = new Set(shown.map((node) => node.id));
    return section(
      part.title,
      shown.length > 1
        ? figure("grafo", {
            nodes: shown,
            links: links.filter((link) => ids.has(link.from) && ids.has(link.to)).slice(0, 80),
          })
        : "",
    );
  });
  return [
    known(tool, content)
      ? table(
          ["Informado", "Valor"],
          known(tool, content)
            .split("\n")
            .map((line) => {
              const at = line.indexOf(": ");
              return [line.slice(0, at), line.slice(at + 2)];
            }),
        )
      : "",
    tool.restricted
      ? `**Finalidade declarada:** ${content.purpose.replace(/\.$/, "")}. Os dados são de fontes públicas e dos documentos enviados. Indício não é prova de fraude.`
      : "",
    facts?.markdown ?? "",
    found && readings ? numbers(found.decisions, readings, found.searched) : "",
    ...body,
    section(
      "Método e limites",
      [
        found
          ? `Decisões de ${br(found.from)} a ${br(found.to)}. Fonte: ${[...new Set(found.decisions.map((item) => SOURCE_NAME[item.source]))].join(" e ")}. É uma amostra do que está público. A faixa de 95% usa o método de Wilson.`
          : "",
        content.documents.length
          ? `Documentos lidos: ${content.documents.map((item, i) => `[D${i + 1}] ${item.name}`).join("; ")}.`
          : "",
        tool.uses.includes("arquivo")
          ? "Este é um relatório técnico preliminar. Não substitui perícia oficial nem atesta autenticidade."
          : "",
        "Norma marcada com [conferir] não estava na nossa lista conferida. O advogado revisa tudo antes de usar. Não há promessa de resultado.",
      ]
        .filter(Boolean)
        .join("\n\n"),
    ),
    found && readings ? annex(found.decisions, readings) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function view(deps: ToolDeps, row: RecordRow, content: ToolContent, tool: StrategicTool) {
  const right = row.status === "insufficient" ? null : await access(deps, row, tool);
  return {
    ...summary(row),
    tool: tool.key,
    known: known(tool, content),
    caseText: content.caseText,
    documents: content.documents.map((item) => item.name),
    searched: content.found?.searched ?? 0,
    minimum: JUDGE_MINIMUM,
    allowed: right !== null,
    turns: content.turns,
    turnsLeft: MAX_TURNS - content.turns.length,
    stage: content.stage,
    history: content.history,
    process: content.process ? { id: content.process.id, number: content.process.number } : null,
    markdown: right?.open ? toolMarkdown(content, tool) : null,
  };
}
export type ToolView = Awaited<ReturnType<typeof view>>;

export async function getTool(deps: ToolDeps, who: Who, id: string, by: RequestMeta) {
  const { row, content, tool } = await load(deps, who, id);
  if (tool.restricted && content.output) {
    await log(deps, who, id, "patrimony_opened", by);
  }
  return view(deps, row, content, tool);
}

export async function listTools(deps: ToolDeps, who: Who) {
  const lists = await Promise.all(KINDS.map((kind) => listRecords(deps.hub.db, who, kind)));
  return lists.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export { load as loadTool };

/** Tabelas viram planilha; a primeira aba resume a análise. */
function sheetsOf(content: ToolContent, tool: StrategicTool) {
  const { output, found, readings } = content;
  const clean = (value: string) => value.replace(/\*\*/g, "");
  const tables = tool.sections.filter(
    (part) => part.type === "table" && (output?.[part.key] as string[][])?.length,
  );
  const texts = tool.sections.filter((part) => part.type === "text" || part.type === "list");
  const name = (value: string) => value.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
  return [
    {
      name: "Resumo",
      rows: [
        ["Parte", "Conteúdo"],
        ...texts.flatMap((part) => {
          const value = output?.[part.key];
          const items = Array.isArray(value) ? (value as string[]) : value ? [String(value)] : [];
          return items.map((item) => [part.title, clean(item).slice(0, 4_900)]);
        }),
      ],
    },
    ...tables.slice(0, 8).map((part) => ({
      name: name(part.title),
      rows: [
        [...part.columns!],
        ...(output![part.key] as string[][]).map((row) =>
          part.columns!.map((column, i) => {
            const value = clean(row[i] ?? "");
            const plain = value
              .replace(/R\$|\s/g, "")
              .replace(/\./g, "")
              .replace(",", ".");
            return column.includes("R$") && /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : value;
          }),
        ),
      ],
    })),
    ...(found && readings
      ? [
          {
            name: "Decisões",
            rows: [
              ["N", "Processo", "Tribunal", "Data", "Resultado", "O que decidiu", "Link"],
              ...found.decisions.map((item, i) => [
                i + 1,
                item.process,
                item.court,
                item.date,
                readings[i]?.outcome ?? "",
                readings[i]?.point ?? "",
                item.url ?? "",
              ]),
            ],
          },
        ]
      : []),
  ];
}

/** CSV tem uma aba só: as tabelas entram uma embaixo da outra, com o nome antes. */
const stacked = (sheets: ReturnType<typeof sheetsOf>) => ({
  name: "Tudo",
  rows: sheets.flatMap((sheet) => [[sheet.name], ...sheet.rows, []]),
});

export async function toolFile(
  deps: ToolDeps,
  who: Caller,
  id: string,
  format: "pdf" | "docx" | "xlsx" | "csv",
) {
  const { row, content, tool } = await load(deps, who, id);
  const markdown = (await access(deps, row, tool))?.open ? toolMarkdown(content, tool) : null;
  if (!markdown) throw new AppError("NOT_FOUND", "Este relatório ainda não foi escrito.");
  if (tool.restricted) await log(deps, who, id, "patrimony_exported", who.meta, { format });
  const sheets = sheetsOf(content, tool);
  const title = `${tool.name}${row.title === tool.name ? "" : `: ${row.title}`}`.slice(0, 120);
  return {
    data: await buildFile(
      format === "pdf" || format === "docx"
        ? { format, title, markdown, look: "report" }
        : { format, title, sheets: format === "csv" ? [stacked(sheets)] : sheets },
    ),
    mime: FILE_MIME[format],
    name: `${tool.key}-${row.id.slice(0, 8)}.${format}`,
  };
}
