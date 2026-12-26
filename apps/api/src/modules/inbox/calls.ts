/**
 * Chamadas de voz e vídeo. O servidor só apresenta os aparelhos: som e imagem vão direto de um ao
 * outro, criptografados pelo navegador, sem passar por aqui e sem gravação.
 */
import { randomBytes } from "node:crypto";
import type { SessionAccount } from "@verasjuris/auth";
import {
  chatCallPeople,
  chatCalls,
  chatCallSignals,
  chatMessages,
  chatParticipants,
  chatThreads,
  isUniqueViolation,
  profiles,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, asc, eq, gt, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { push } from "./push.js";
import { assertThreadOpen, ownThread } from "./service.js";

/** Cada aparelho recebe a imagem de todos os outros: acima disso a rede não aguenta. */
const MAX_PEOPLE = 4;
const RING_SECONDS = 45;
/** Sem sinal por este tempo, a pessoa saiu (fechou a tela ou perdeu a rede). */
const GONE_SECONDS = 20;
type Call = typeof chatCalls.$inferSelect;

const ago = (seconds: number) => new Date(Date.now() - seconds * 1_000);
const present = (callId: string) =>
  and(
    eq(chatCallPeople.callId, callId),
    eq(chatCallPeople.declined, false),
    isNull(chatCallPeople.leftAt),
    gt(chatCallPeople.seenAt, ago(GONE_SECONDS)),
  );

/** Encerra quando ninguém ficou, ou quando tocou e ninguém atendeu. Deixa um registro na conversa. */
async function settle(db: AppDatabase, call: Call): Promise<Call> {
  if (call.endedAt) return call;
  const people = await db.query.chatCallPeople.findMany({ where: present(call.id) });
  const unanswered = !call.answeredAt && call.createdAt < ago(RING_SECONDS);
  const over = call.answeredAt ? people.length < 2 : people.length === 0 || unanswered;
  // Quem acabou de recarregar tem alguns segundos para voltar.
  if (!over) return call;
  const [ended] = await db
    .update(chatCalls)
    .set({ endedAt: new Date() })
    .where(and(eq(chatCalls.id, call.id), isNull(chatCalls.endedAt)))
    .returning();
  if (!ended) return { ...call, endedAt: new Date() };
  const minutes = call.answeredAt
    ? Math.max(1, Math.round((Date.now() - call.answeredAt.getTime()) / 60_000))
    : 0;
  const kind = call.video ? "Chamada de vídeo" : "Chamada de voz";
  await db.insert(chatMessages).values({
    threadId: call.threadId,
    authorUserId: call.startedByUserId,
    body: minutes ? `${kind}, ${minutes} min` : `${kind} não atendida`,
  });
  await db
    .update(chatThreads)
    .set({ lastMessageAt: new Date() })
    .where(eq(chatThreads.id, call.threadId));
  await db.delete(chatCallSignals).where(eq(chatCallSignals.callId, call.id));
  return ended;
}

async function myCall(db: AppDatabase, account: SessionAccount, id: string): Promise<Call> {
  const call = await db.query.chatCalls.findFirst({ where: eq(chatCalls.id, id) });
  if (!call) throw new AppError("NOT_FOUND", "Chamada não encontrada.");
  await ownThread(db, account, call.threadId);
  return call;
}

export async function readCall(db: AppDatabase, account: SessionAccount, id: string, after = 0) {
  const me = account.user.id;
  let call = await myCall(db, account, id);
  const [mine] = await db
    .update(chatCallPeople)
    .set({ seenAt: new Date() })
    .where(
      and(
        eq(chatCallPeople.callId, id),
        eq(chatCallPeople.userId, me),
        isNull(chatCallPeople.leftAt),
        eq(chatCallPeople.declined, false),
      ),
    )
    .returning();
  call = await settle(db, call);
  const [people, signals] = await Promise.all([
    db
      .select({
        userId: chatCallPeople.userId,
        session: chatCallPeople.session,
        name: profiles.displayName,
      })
      .from(chatCallPeople)
      .leftJoin(profiles, eq(profiles.userId, chatCallPeople.userId))
      .where(present(id)),
    mine
      ? db.query.chatCallSignals.findMany({
          where: and(
            eq(chatCallSignals.callId, id),
            eq(chatCallSignals.toUserId, me),
            gt(chatCallSignals.id, after),
          ),
          orderBy: asc(chatCallSignals.id),
          limit: 200,
        })
      : [],
  ]);
  return {
    id,
    threadId: call.threadId,
    video: call.video,
    ended: call.endedAt !== null,
    answered: call.answeredAt !== null,
    me,
    people: people.map((row) => ({ ...row, name: row.name ?? "Pessoa" })),
    signals: signals.map((row) => ({ id: row.id, from: row.fromUserId, payload: row.payload })),
  };
}

async function enter(db: AppDatabase, callId: string, userId: string) {
  const values = {
    session: randomBytes(6).toString("hex"),
    declined: false,
    seenAt: new Date(),
    leftAt: null,
  };
  await db
    .insert(chatCallPeople)
    .values({ callId, userId, ...values })
    .onConflictDoUpdate({ target: [chatCallPeople.callId, chatCallPeople.userId], set: values });
  // Conexões antigas desta pessoa não valem mais.
  await db
    .delete(chatCallSignals)
    .where(
      and(
        eq(chatCallSignals.callId, callId),
        sql`(${chatCallSignals.fromUserId} = ${userId} or ${chatCallSignals.toUserId} = ${userId})`,
      ),
    );
}

/** Liga, ou entra na chamada que já está aberta nesta conversa. */
export async function startCall(
  db: AppDatabase,
  account: SessionAccount,
  threadId: string,
  video: boolean,
) {
  const me = account.user.id;
  const thread = await ownThread(db, account, threadId);
  if (thread.kind === "support") {
    throw new AppError("CONFLICT", "O atendimento é por mensagem.");
  }
  await assertThreadOpen(db, account, thread);
  const open = await db.query.chatCalls.findFirst({
    where: and(eq(chatCalls.threadId, threadId), isNull(chatCalls.endedAt)),
  });
  if (open && !(await settle(db, open)).endedAt) return joinCall(db, account, open.id);
  let call: Call;
  try {
    const [row] = await db
      .insert(chatCalls)
      .values({ threadId, startedByUserId: me, video })
      .returning();
    call = row!;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("CONFLICT", "Já há uma chamada nesta conversa.");
    }
    throw error;
  }
  await enter(db, call.id, me);
  const others = await db.query.chatParticipants.findMany({
    where: and(eq(chatParticipants.threadId, threadId), ne(chatParticipants.userId, me)),
  });
  await Promise.all(
    others.slice(0, 50).map((row) =>
      push(db, row.userId, {
        title: video ? "Chamada de vídeo" : "Chamada de voz",
        body: `${account.user.displayName} está ligando.`,
        href: `/app/mensagens?conversa=${threadId}&chamada=${call.id}`,
        tag: `call:${call.id}`,
      }),
    ),
  );
  return readCall(db, account, call.id);
}

export async function joinCall(db: AppDatabase, account: SessionAccount, id: string) {
  const me = account.user.id;
  const call = await settle(db, await myCall(db, account, id));
  if (call.endedAt) throw new AppError("CONFLICT", "Esta chamada já terminou.");
  const people = await db.query.chatCallPeople.findMany({ where: present(id) });
  const others = people.filter((row) => row.userId !== me);
  if (others.length >= MAX_PEOPLE) {
    throw new AppError("CONFLICT", `A chamada já tem ${MAX_PEOPLE} pessoas.`);
  }
  await enter(db, id, me);
  if (!call.answeredAt && call.startedByUserId !== me) {
    await db.update(chatCalls).set({ answeredAt: new Date() }).where(eq(chatCalls.id, id));
  }
  return readCall(db, account, id);
}

export async function leaveCall(db: AppDatabase, account: SessionAccount, id: string) {
  const me = account.user.id;
  const call = await myCall(db, account, id);
  const now = new Date();
  await db
    .insert(chatCallPeople)
    .values({ callId: id, userId: me, session: "", declined: true, leftAt: now })
    .onConflictDoUpdate({
      target: [chatCallPeople.callId, chatCallPeople.userId],
      set: { leftAt: now, declined: true },
    });
  // Na conversa a dois, recusar encerra. No grupo, os outros continuam sendo chamados.
  const thread = await db.query.chatThreads.findFirst({ where: eq(chatThreads.id, call.threadId) });
  if (
    thread?.kind !== "group" &&
    !call.answeredAt &&
    !call.endedAt &&
    call.startedByUserId !== me
  ) {
    await db
      .update(chatCallPeople)
      .set({ leftAt: now })
      .where(and(eq(chatCallPeople.callId, id), isNull(chatCallPeople.leftAt)));
  }
  await settle(db, call);
  return { left: true };
}

export async function sendSignal(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: { to: string; payload: Record<string, unknown> },
) {
  const me = account.user.id;
  const call = await myCall(db, account, id);
  if (call.endedAt) throw new AppError("CONFLICT", "Esta chamada já terminou.");
  const inside = await db.query.chatCallPeople.findMany({
    where: and(present(id), inArray(chatCallPeople.userId, [me, input.to])),
  });
  if (inside.length !== 2) throw new AppError("CONFLICT", "A pessoa não está na chamada.");
  if (JSON.stringify(input.payload).length > 64_000) {
    throw new AppError("VALIDATION_ERROR", "Mensagem grande demais.");
  }
  await db
    .insert(chatCallSignals)
    .values({ callId: id, fromUserId: me, toUserId: input.to, payload: input.payload });
  return { sent: true };
}

/** Chamadas tocando para mim agora. */
export async function incomingCalls(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  const rows = await db
    .select({ call: chatCalls, name: profiles.displayName })
    .from(chatCalls)
    .innerJoin(
      chatParticipants,
      and(eq(chatParticipants.threadId, chatCalls.threadId), eq(chatParticipants.userId, me)),
    )
    .leftJoin(profiles, eq(profiles.userId, chatCalls.startedByUserId))
    .where(
      and(
        isNull(chatCalls.endedAt),
        ne(chatCalls.startedByUserId, me),
        gt(chatCalls.createdAt, ago(RING_SECONDS)),
        sql`not exists (select 1 from ${chatCallPeople} p where p.call_id = ${chatCalls.id} and p.user_id = ${me})`,
        sql`exists (select 1 from ${chatCallPeople} p where p.call_id = ${chatCalls.id} and p.left_at is null and p.seen_at > now() - interval '20 seconds')`,
      ),
    )
    .limit(1);
  return {
    items: rows.map(({ call, name }) => ({
      id: call.id,
      threadId: call.threadId,
      video: call.video,
      from: name ?? "Pessoa",
    })),
  };
}

/** Rotina: chamada esquecida aberta (os dois fecharam a tela) é encerrada. */
export async function closeStaleCalls(db: AppDatabase): Promise<number> {
  const open = await db.query.chatCalls.findMany({
    where: and(isNull(chatCalls.endedAt), lt(chatCalls.createdAt, ago(60))),
    limit: 200,
  });
  let closed = 0;
  for (const call of open) if ((await settle(db, call)).endedAt) closed += 1;
  return closed;
}
