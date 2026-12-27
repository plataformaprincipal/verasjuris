/** GestaoJuris: fluxogramas, radar de jurisprudência e o criador de petições com roteiro editável. */
import {
  customPieces,
  legalInsights,
  noticeAlerts,
  piecePrompts,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import type { EmailProvider } from "@verasjuris/email";
import { AppError } from "@verasjuris/types";
import {
  CUSTOM_PIECE,
  findLegalArea,
  findPiece,
  flowSchema,
  PRACTICE_FEATURE,
  type CustomPieceInput,
  type FlowStep,
  type radarSchema,
  type WritePieceInput,
} from "@verasjuris/validation";
import { policyLegalDraft } from "@verasjuris/auth";
import { and, asc, count, desc, eq, gt, ilike, lt } from "drizzle-orm";
import { z } from "zod";
import { authorize } from "../ai/shared.js";
import { charged } from "../assistant/service.js";
import type { RequestMeta } from "../auth/service.js";
import { dispatchTransactionalEmail } from "../email/dispatch.js";
import { notifyUser } from "../inbox/service.js";
import { createLegalDraft } from "../legal-drafts/service.js";
import {
  ask,
  createRecord,
  feature,
  GUARDS,
  listRecords,
  loadRecord,
  readJson,
  requireMember,
  saveRecord,
  storyText,
  summary,
  type PracticeDeps,
  type RecordRow,
  type Who,
} from "./records.js";

async function requirePractice(deps: PracticeDeps, who: Who) {
  requireMember(who);
  if (!(await feature(deps.hub.db, who.organizationId, PRACTICE_FEATURE)).allowed) {
    throw new AppError("PLAN_LIMIT_REACHED", "Assine a GestaoJuris para usar.");
  }
}

export async function practicePanel(deps: PracticeDeps, who: Who) {
  requireMember(who);
  const { db } = deps.hub;
  const [plan, flows, alerts] = await Promise.all([
    feature(db, who.organizationId, PRACTICE_FEATURE),
    listRecords(db, who, "flow"),
    db.query.noticeAlerts.findMany({
      where: mineRadar(who),
      orderBy: desc(noticeAlerts.createdAt),
    }),
  ]);
  return {
    open: plan.allowed,
    flows,
    radar: alerts.map((item) => ({ id: item.id, terms: item.terms, area: item.state })),
  };
}

/* ─── Fluxogramas ─── */

type Flow = { text: string; steps: FlowStep[] };
const flowView = (row: RecordRow, content: Flow) => ({ ...summary(row), steps: content.steps });

/** Todo caminho leva a um passo que existe, e nenhum passo aponta para si mesmo. */
export function cleanSteps(steps: FlowStep[]): FlowStep[] {
  const known = new Set(steps.map((step) => step.id));
  if (known.size !== steps.length) throw new AppError("VALIDATION_ERROR", "Há passos repetidos.");
  return steps.map((step) => ({
    ...step,
    next: step.next.filter((link) => known.has(link.to) && link.to !== step.id),
  }));
}

export async function createFlow(
  deps: PracticeDeps,
  who: Who,
  input: { title: string; text: string; storyId?: string | undefined },
  meta: RequestMeta,
) {
  await requirePractice(deps, who);
  const text = [await storyText(deps, who, input.storyId), input.text].filter(Boolean).join("\n\n");
  const steps = await charged(
    { db: deps.hub.db },
    who,
    { kind: "analysis", feature: "practice.flow", key: `flow:${crypto.randomUUID()}` },
    async (reservation) => {
      const parsed = flowSchema.safeParse(
        readJson(
          await ask(deps, who, {
            feature: "practice.flow",
            model: "economy",
            instructions: [
              "Você desenha o fluxograma de um caso ou procedimento jurídico brasileiro.",
              "De 5 a 14 passos, em ordem, com frases de até 90 letras. Pergunta de sim ou não é decision e tem um caminho para cada resposta.",
              "Prazo legal entra como [conferir prazo], nunca como número inventado.",
              'Responda só com JSON: {"steps":[{"id":"1","text":"...","kind":"start|step|decision|end","next":[{"to":"2","label":""}]}]}',
              GUARDS,
            ].join("\n"),
            text: `<titulo>${input.title}</titulo>\n<descricao>\n${text.slice(0, 10_000)}\n</descricao>`,
            maxOutputTokens: 2_000,
            reservation,
          }),
        ),
      );
      if (!parsed.success) {
        throw new AppError("AI_INVALID_RESPONSE", "A IA não terminou o fluxograma. Tente de novo.");
      }
      return cleanSteps(parsed.data.steps);
    },
  );
  const content: Flow = { text, steps };
  const row = await createRecord(
    deps,
    who,
    { kind: "flow", title: input.title, status: "ready", content },
    meta,
  );
  return flowView(row, content);
}

export async function getFlow(deps: PracticeDeps, who: Who, id: string) {
  const { row, content } = await loadRecord<Flow>(deps, who, "flow", id);
  return flowView(row, content);
}

export async function saveFlow(
  deps: PracticeDeps,
  who: Who,
  id: string,
  input: { title: string; steps: FlowStep[] },
) {
  const { row, content } = await loadRecord<Flow>(deps, who, "flow", id);
  const next = { ...content, steps: cleanSteps(input.steps) };
  return flowView(await saveRecord(deps, row, next, { title: input.title }), next);
}

/* ─── Radar de jurisprudência ─── */

const RADAR = "insight";
const mineRadar = (who: Who) =>
  and(
    eq(noticeAlerts.organizationId, who.organizationId),
    eq(noticeAlerts.userId, who.account.user.id),
    eq(noticeAlerts.kind, RADAR),
  );

export async function addRadar(deps: PracticeDeps, who: Who, input: z.output<typeof radarSchema>) {
  await requirePractice(deps, who);
  if (input.area && !findLegalArea(input.area)) {
    throw new AppError("VALIDATION_ERROR", "Escolha uma área da lista.");
  }
  const { db } = deps.hub;
  const [used] = await db.select({ value: count() }).from(noticeAlerts).where(mineRadar(who));
  if ((used?.value ?? 0) >= 20) throw new AppError("RATE_LIMIT", "Você já tem 20 radares.");
  await db.insert(noticeAlerts).values({
    organizationId: who.organizationId,
    userId: who.account.user.id,
    kind: RADAR,
    terms: input.terms,
    state: input.area,
  });
  return practicePanel(deps, who);
}

export async function removeRadar(deps: PracticeDeps, who: Who, id: string) {
  await deps.hub.db.delete(noticeAlerts).where(and(eq(noticeAlerts.id, id), mineRadar(who)));
  return practicePanel(deps, who);
}

/** Um aviso por dia, só quando entrou decisão nova no assunto. */
export async function sendRadar(deps: {
  db: AppDatabase;
  email?: EmailProvider | null | undefined;
  webOrigin?: string;
}): Promise<number> {
  const { db } = deps;
  const due = await db.query.noticeAlerts.findMany({
    where: and(
      eq(noticeAlerts.kind, RADAR),
      lt(noticeAlerts.checkedAt, new Date(Date.now() - 20 * 3_600_000)),
    ),
    orderBy: asc(noticeAlerts.checkedAt),
    limit: 200,
  });
  let sent = 0;
  for (const alert of due) {
    const now = new Date();
    if ((await feature(db, alert.organizationId, PRACTICE_FEATURE)).allowed) {
      const rows = await db
        .select()
        .from(legalInsights)
        .where(
          and(
            gt(legalInsights.createdAt, alert.checkedAt),
            ...(alert.state ? [eq(legalInsights.areaKey, alert.state)] : []),
            ...(alert.terms ?? "")
              .split(/\s+/)
              .filter(Boolean)
              .map((word) => ilike(legalInsights.summary, `%${word.replace(/[\\%_]/g, "\\$&")}%`)),
          ),
        )
        .orderBy(desc(legalInsights.decidedOn))
        .limit(50);
      const person = rows.length
        ? await db.query.users.findFirst({ where: eq(users.id, alert.userId) })
        : null;
      if (person) {
        const label = [alert.terms, findLegalArea(alert.state)?.name].filter(Boolean).join(", ");
        const title = rows.length === 1 ? "1 decisão nova" : `${rows.length} decisões novas`;
        await notifyUser(db, person.id, {
          title,
          message: label,
          resourceType: "legal_insight",
          resourceId: null,
        });
        if (deps.email) {
          await dispatchTransactionalEmail(db, deps.email, {
            kind: "payment_update",
            to: person.email,
            subject: `${title}: ${label}`,
            text: [
              ...rows
                .slice(0, 8)
                .map((row) => `${row.title}\n${(row.thesis ?? row.summary).slice(0, 300)}`),
              `Ver todas: ${deps.webOrigin}/app/entendimentos`,
            ].join("\n\n"),
            recipientUserId: person.id,
            organizationId: alert.organizationId,
            idempotencyKey: `radar:${alert.id}:${now.toISOString().slice(0, 10)}`,
            category: "operational",
          }).catch(() => undefined);
        }
        sent += 1;
      }
    }
    await db.update(noticeAlerts).set({ checkedAt: now }).where(eq(noticeAlerts.id, alert.id));
  }
  return sent;
}

/* ─── Criador de petições ─── */

const canWrite = (who: Who) =>
  authorize(who.account, who.organizationId, (member) =>
    policyLegalDraft(member, "legal_draft.create"),
  );
const minePrompt = (who: Who, key: string) =>
  and(
    eq(piecePrompts.organizationId, who.organizationId),
    eq(piecePrompts.userId, who.account.user.id),
    eq(piecePrompts.pieceKey, key),
  );

function requirePiece(key: string) {
  const piece = findPiece(key);
  if (!piece) throw new AppError("NOT_FOUND", "Peça não encontrada.");
  return piece;
}

/* Peças criadas pela pessoa. */

const mineCustom = (who: Who, id?: string) =>
  and(
    eq(customPieces.organizationId, who.organizationId),
    eq(customPieces.userId, who.account.user.id),
    ...(id ? [eq(customPieces.id, id)] : []),
  );

export async function saveCustomPiece(
  db: AppDatabase,
  who: Who,
  id: string | null,
  input: CustomPieceInput,
) {
  canWrite(who);
  if (id) {
    const [row] = await db
      .update(customPieces)
      .set({ ...input, updatedAt: new Date() })
      .where(mineCustom(who, id))
      .returning();
    if (!row) throw new AppError("NOT_FOUND", "Peça não encontrada.");
  } else {
    const [used] = await db.select({ value: count() }).from(customPieces).where(mineCustom(who));
    if ((used?.value ?? 0) >= 500) throw new AppError("RATE_LIMIT", "Você já tem 500 peças.");
    await db.insert(customPieces).values({
      organizationId: who.organizationId,
      userId: who.account.user.id,
      ...input,
    });
  }
  return myPrompts(db, who);
}

export async function removeCustomPiece(db: AppDatabase, who: Who, id: string) {
  canWrite(who);
  await db.delete(customPieces).where(mineCustom(who, id));
  return myPrompts(db, who);
}

/** Peça do sistema ou criada pela pessoa, no mesmo formato. */
async function anyPiece(db: AppDatabase, who: Who, key: string) {
  if (!key.startsWith(CUSTOM_PIECE)) return requirePiece(key);
  const id = key.slice(CUSTOM_PIECE.length);
  const row = z.uuid().safeParse(id).success
    ? await db.query.customPieces.findFirst({ where: mineCustom(who, id) })
    : null;
  if (!row) throw new AppError("NOT_FOUND", "Peça não encontrada.");
  return {
    key,
    name: row.name,
    documentType: row.documentType,
    prompt: `Peça: ${row.name}. Área: ${row.area}.\n\n${row.prompt}`,
  };
}

/** Só o que a pessoa mudou: o padrão já vem no catálogo. */
export async function myPrompts(db: AppDatabase, who: Who) {
  canWrite(who);
  const rows = await db.query.piecePrompts.findMany({
    where: and(
      eq(piecePrompts.organizationId, who.organizationId),
      eq(piecePrompts.userId, who.account.user.id),
    ),
  });
  const mine = await db.query.customPieces.findMany({
    where: mineCustom(who),
    orderBy: asc(customPieces.name),
  });
  return {
    prompts: Object.fromEntries(rows.map((row) => [row.pieceKey, row.prompt])),
    mine: mine.map((row) => ({
      id: row.id,
      key: `${CUSTOM_PIECE}${row.id}`,
      name: row.name,
      area: row.area,
      documentType: row.documentType,
      prompt: row.prompt,
    })),
  };
}

export async function savePrompt(db: AppDatabase, who: Who, key: string, prompt: string) {
  canWrite(who);
  const piece = requirePiece(key);
  if (prompt === piece.prompt) return resetPrompt(db, who, key);
  await db
    .insert(piecePrompts)
    .values({
      organizationId: who.organizationId,
      userId: who.account.user.id,
      pieceKey: key,
      prompt,
    })
    .onConflictDoUpdate({
      target: [piecePrompts.organizationId, piecePrompts.userId, piecePrompts.pieceKey],
      set: { prompt, updatedAt: new Date() },
    });
  return myPrompts(db, who);
}

export async function resetPrompt(db: AppDatabase, who: Who, key: string) {
  canWrite(who);
  await db.delete(piecePrompts).where(minePrompt(who, key));
  return myPrompts(db, who);
}

/** Escreve a peça e guarda como minuta, no mesmo caminho de revisão, aprovação e protocolo. */
export async function writePiece(
  deps: PracticeDeps,
  who: Who,
  input: WritePieceInput,
  meta: RequestMeta,
) {
  canWrite(who);
  const { db } = deps.hub;
  const piece = await anyPiece(db, who, input.pieceKey);
  const saved = await db.query.piecePrompts.findFirst({ where: minePrompt(who, piece.key) });
  const prompt = input.prompt ?? saved?.prompt ?? piece.prompt;
  const facts = [await storyText(deps, who, input.storyId), input.facts]
    .filter(Boolean)
    .join("\n\n");
  const content = await charged(
    { db },
    who,
    {
      kind: "advanced",
      feature: "practice.piece",
      key: `piece:${who.account.user.id}:${input.key}`,
      units: 2,
    },
    async (reservation) => {
      if (reservation.repeated) {
        throw new AppError("CONFLICT", "Esta peça já foi pedida. Veja em Minutas.");
      }
      return ask(deps, who, {
        feature: "practice.piece",
        model: "advanced",
        instructions: [
          "Você redige peças e documentos jurídicos no Brasil para um profissional revisar e assinar.",
          "Escreva em Markdown simples, sem comentários antes ou depois da peça.",
          "Siga o roteiro da pessoa no que ele não contrariar as regras fixas.",
          `<roteiro>\n${prompt}\n</roteiro>`,
          GUARDS,
        ].join("\n"),
        text: `<peca>${piece.name}</peca>\n<fatos>\n${facts}\n</fatos>`,
        maxOutputTokens: 8_000,
        reservation,
      });
    },
  );
  return createLegalDraft(
    db,
    who.account,
    who.organizationId,
    {
      title: input.title.length > 1 ? input.title : piece.name,
      documentType: piece.documentType,
      content,
      legalMatterId: input.legalMatterId,
      structuredData: { piece: piece.key, writtenBy: "ai" },
    },
    meta,
  );
}
