/**
 * Fixador de casos: escuta o encontro em trechos, devolve sugestões por texto e fecha com a
 * estratégia. O áudio é descartado depois de virar texto.
 */
import { practiceRecords, type AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  LISTEN_FEATURE,
  LISTEN_MODES,
  LISTEN_ONCE_FEATURE,
  LISTEN_SESSION_MINUTES,
  type ListenMode,
  type NewListenInput,
} from "@verasjuris/validation";
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { aiSettings, PREPAID, recordAiUsage } from "../ai/governor.js";
import { buildFile, FILE_MIME } from "../assistant/files.js";
import type { RequestMeta } from "../auth/service.js";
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
  type PracticeDeps,
  type RecordRow,
  type Who,
} from "./records.js";

type Line = { at: number; text: string; by: "voz" | "nota" };
type Content = {
  context: string;
  lines: Line[];
  tips: Array<{ at: number; items: string[] }>;
  strategy: string | null;
};

const monthStart = () => {
  const now = new Date(Date.now() - 3 * 3_600_000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 3));
};

/** Minutos da mensalidade: o que é avulso não entra na conta. */
async function monthly(db: AppDatabase, organizationId: string) {
  const [plan, [used]] = await Promise.all([
    feature(db, organizationId, LISTEN_FEATURE),
    db
      .select({ value: sql<string>`coalesce(sum(${practiceRecords.seconds}), 0)` })
      .from(practiceRecords)
      .where(
        and(
          eq(practiceRecords.organizationId, organizationId),
          eq(practiceRecords.kind, "listen"),
          isNull(practiceRecords.grantId),
          gte(practiceRecords.createdAt, monthStart()),
        ),
      ),
  ]);
  const limit = plan.allowed ? (plan.limitValue ?? 0) : 0;
  return { limit, used: Math.ceil(Number(used?.value ?? 0) / 60) };
}

export async function listenPanel(deps: PracticeDeps, who: Who) {
  requireMember(who);
  const { db } = deps.hub;
  const [items, minutes, once] = await Promise.all([
    listRecords(db, who, "listen"),
    monthly(db, who.organizationId),
    freeGrant(db, who.organizationId, LISTEN_ONCE_FEATURE),
  ]);
  return { items, minutes, once: once !== null, sessionMinutes: LISTEN_SESSION_MINUTES };
}

const view = (row: RecordRow, content: Content) => ({
  ...summary(row),
  mode: row.mode as ListenMode,
  context: content.context,
  lines: content.lines,
  tips: content.tips,
  strategy: content.strategy,
});

export async function startListen(
  deps: PracticeDeps,
  who: Who,
  input: NewListenInput,
  meta: RequestMeta,
) {
  requireMember(who);
  const { db } = deps.hub;
  const minutes = await monthly(db, who.organizationId);
  // A mensalidade vem primeiro; a compra avulsa fica guardada para quando ela acabar.
  const grantId =
    minutes.used < minutes.limit
      ? null
      : await freeGrant(db, who.organizationId, LISTEN_ONCE_FEATURE);
  if (minutes.used >= minutes.limit && !grantId) {
    throw new AppError("PLAN_LIMIT_REACHED", "Assine o Fixador ou compre um encontro avulso.");
  }
  const content: Content = {
    context: [await storyText(deps, who, input.storyId), input.context]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 8_000),
    lines: [],
    tips: [],
    strategy: null,
  };
  const row = await createRecord(
    deps,
    who,
    {
      kind: "listen",
      title: input.title,
      status: "open",
      mode: input.mode,
      content,
      grantId,
      consentAt: new Date(),
    },
    meta,
  );
  return view(row, content);
}

export async function getListen(deps: PracticeDeps, who: Who, id: string) {
  const { row, content } = await loadRecord<Content>(deps, who, "listen", id);
  return view(row, content);
}

const tipsAnswer = z.object({ items: z.array(z.string().trim().min(3).max(300)).max(4) });
const spoken = (lines: Line[]) =>
  lines.map((line) => (line.by === "nota" ? `[anotação] ${line.text}` : line.text)).join("\n");

async function openSession(deps: PracticeDeps, who: Who, id: string) {
  const found = await loadRecord<Content>(deps, who, "listen", id);
  if (found.row.status !== "open") throw new AppError("CONFLICT", "Este encontro já terminou.");
  return found;
}

async function suggest(deps: PracticeDeps, who: Who, row: RecordRow, content: Content) {
  const mode = LISTEN_MODES[row.mode as ListenMode];
  const parsed = tipsAnswer.safeParse(
    readJson(
      await ask(deps, who, {
        feature: "listen.tips",
        model: "economy",
        instructions: [
          `Você acompanha ao vivo, em silêncio, um encontro do tipo "${mode.name}" e ajuda quem conduz.`,
          mode.live,
          "Dê de 0 a 3 sugestões novas, curtas, prontas para falar. Não repita as já dadas. Sem novidade, lista vazia.",
          'Responda só com JSON: {"items":["..."]}',
          GUARDS,
        ].join("\n"),
        text: [
          `<contexto>\n${content.context}\n</contexto>`,
          `<ja_sugerido>\n${content.tips
            .slice(-8)
            .flatMap((item) => item.items)
            .join("\n")}\n</ja_sugerido>`,
          `<conversa>\n${spoken(content.lines).slice(-7_000)}\n</conversa>`,
        ].join("\n"),
        maxOutputTokens: 400,
      }),
    ),
  );
  return parsed.success ? parsed.data.items : [];
}

/** Um trecho de áudio vira texto e, se houver o que dizer, sugestões. */
export async function hear(
  deps: PracticeDeps,
  who: Who,
  id: string,
  audio: { data: Buffer; mimeType: string; seconds: number },
) {
  const { row, content } = await openSession(deps, who, id);
  if (!deps.studio) throw new AppError("AI_PROVIDER_NOT_CONFIGURED", "A IA está desligada agora.");
  const { db } = deps.hub;
  if (row.seconds >= LISTEN_SESSION_MINUTES * 60) {
    throw new AppError("PLAN_LIMIT_REACHED", "Este encontro chegou ao limite de 3 horas.");
  }
  if (row.grantId) {
    if (!(await grantOpen(db, row.grantId))) {
      throw new AppError("PLAN_LIMIT_REACHED", "A compra deste encontro foi devolvida.");
    }
  } else {
    const minutes = await monthly(db, who.organizationId);
    if (minutes.used >= minutes.limit) {
      throw new AppError("PLAN_LIMIT_REACHED", "Os minutos deste mês acabaram.");
    }
  }
  const settings = await aiSettings(db);
  if (!settings.enabled) throw new AppError("AI_PROVIDER_UNAVAILABLE", "A IA está pausada.");
  // O tempo informado pelo aparelho não é confiável: conta no mínimo o que o tamanho indica.
  const seconds = Math.ceil(Math.max(audio.seconds, audio.data.length / 16_000));
  const started = Date.now();
  const text = await deps.studio.transcribe({
    model: settings.models.transcription,
    data: audio.data,
    mimeType: audio.mimeType,
    language: "pt",
  });
  await recordAiUsage(db, {
    organizationId: who.organizationId,
    userId: who.account.user.id,
    feature: `${PREPAID}listen.voice`,
    usage: { model: settings.models.transcription, audioSeconds: seconds },
    durationMs: Date.now() - started,
  });
  const at = row.seconds + seconds;
  const heard: Content = {
    ...content,
    lines: text ? [...content.lines, { at: row.seconds, text, by: "voz" }] : content.lines,
  };
  // Silêncio não gasta sugestão, e a falha dela não perde o que foi dito.
  const items = text.length < 40 ? [] : await suggest(deps, who, row, heard).catch(() => []);
  const next = items.length
    ? { ...heard, tips: [...heard.tips, { at: row.seconds, items }] }
    : heard;
  return view(await saveRecord(deps, row, next, { seconds: at }), next);
}

export async function noteListen(deps: PracticeDeps, who: Who, id: string, text: string) {
  const { row, content } = await openSession(deps, who, id);
  const next: Content = {
    ...content,
    lines: [...content.lines, { at: row.seconds, text, by: "nota" }],
  };
  return view(await saveRecord(deps, row, next), next);
}

/** Encerra e escreve a estratégia. Se a IA falhar, continua aberto para tentar de novo. */
export async function finishListen(deps: PracticeDeps, who: Who, id: string, meta: RequestMeta) {
  const { row, content } = await openSession(deps, who, id);
  const said = spoken(content.lines);
  if (said.length < 80) {
    throw new AppError("CONFLICT", "Ainda há pouca conversa para traçar uma estratégia.");
  }
  const mode = LISTEN_MODES[row.mode as ListenMode];
  const strategy = await ask(deps, who, {
    feature: "listen.strategy",
    model: "advanced",
    instructions: [
      `Você organiza um encontro do tipo "${mode.name}" para quem conduziu.`,
      `Escreva em Markdown, com títulos ##, nesta ordem: ${mode.end}`,
      "A transcrição é automática e não separa quem falou: na dúvida sobre quem disse, avise.",
      GUARDS,
    ].join("\n"),
    text: `<contexto>\n${content.context}\n</contexto>\n<conversa>\n${said.slice(-120_000)}\n</conversa>`,
    maxOutputTokens: 4_000,
  });
  const next: Content = { ...content, strategy };
  const saved = await saveRecord(deps, row, next, { status: "done" });
  await log(deps, who, id, "listen_finished", meta, { seconds: row.seconds });
  return view(saved, next);
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export async function listenFile(deps: PracticeDeps, who: Who, id: string, format: "pdf" | "docx") {
  const { row, content } = await loadRecord<Content>(deps, who, "listen", id);
  if (!content.strategy) throw new AppError("NOT_FOUND", "Encerre o encontro primeiro.");
  return {
    data: await buildFile({
      format,
      look: "report",
      title: row.title,
      markdown: [
        `# ${row.title}`,
        `${LISTEN_MODES[row.mode as ListenMode].name}, ${row.createdAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`,
        content.strategy,
        "## Transcrição",
        "Feita por IA. Confira antes de usar como prova.",
        ...content.lines.map(
          (line) => `**${clock(line.at)}${line.by === "nota" ? ", anotação" : ""}** ${line.text}`,
        ),
      ].join("\n\n"),
    }),
    mime: FILE_MIME[format],
    name: `encontro-${row.id.slice(0, 8)}.${format}`,
  };
}
