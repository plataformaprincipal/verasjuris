/** Rotinas do agente. Lê e prepara; o que altera dados vira proposta e espera a pessoa. */
import { findSession, revokeSession } from "@verasjuris/auth";
import { assistantSchedules, notifications, sessions } from "@verasjuris/database";
import { generateSessionToken } from "@verasjuris/security";
import { AppError } from "@verasjuris/types";
import type { AssistantCadence } from "@verasjuris/validation";
import { and, asc, eq, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { asUser } from "./routes.js";
import { ownedModules } from "./specialists.js";
import { nextRun, sendMessage, type AssistantDeps } from "./service.js";

export async function runDueSchedules(
  app: FastifyInstance,
  deps: AssistantDeps,
  options: { deadlineAt: number; limit?: number },
): Promise<{ ran: number; failed: number }> {
  const { db } = deps;
  const due = await db.query.assistantSchedules.findMany({
    where: and(eq(assistantSchedules.active, true), lte(assistantSchedules.nextRunAt, new Date())),
    orderBy: asc(assistantSchedules.nextRunAt),
    limit: options.limit ?? 20,
  });
  let ran = 0;
  let failed = 0;
  for (const schedule of due) {
    if (Date.now() > options.deadlineAt) break;
    const scheduledFor = schedule.nextRunAt;
    // Avança antes de rodar: se a função cair, a rotina não repete em laço.
    const [claimed] = await db
      .update(assistantSchedules)
      .set({
        nextRunAt: nextRun(schedule.cadence as AssistantCadence, schedule.hour),
        lastRunAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(eq(assistantSchedules.id, schedule.id), eq(assistantSchedules.nextRunAt, scheduledFor)),
      )
      .returning();
    if (!claimed) continue;

    const { token, hash } = generateSessionToken();
    const [session] = await db
      .insert(sessions)
      .values({
        userId: schedule.userId,
        tokenHash: hash,
        expiresAt: new Date(Date.now() + 5 * 60_000),
        userAgent: "VerasJuris: rotina agendada",
      })
      .returning({ id: sessions.id });
    let error: string | null = null;
    let conversationId = schedule.conversationId;
    try {
      const account = await findSession(db, token);
      if (!account) throw new AppError("AUTHENTICATION_ERROR", "Conta sem acesso.");
      const agent = (await ownedModules(db, schedule.organizationId)).includes("AI_AGENT");
      const reply = await sendMessage(
        deps,
        {
          account,
          organizationId: schedule.organizationId,
          meta: { requestId: `schedule:${schedule.id}`, ip: null, userAgent: null },
          api: asUser(app, token),
        },
        {
          content: `Rotina "${schedule.title}": ${schedule.prompt}`,
          documentIds: [],
          ...(agent ? { specialist: "AI_AGENT" } : {}),
          advanced: false,
          webSearch: true,
          locale: "pt-BR",
          idempotencyKey: `rotina-${schedule.id}-${scheduledFor.getTime()}`,
        },
      );
      conversationId = reply.conversationId;
      ran += 1;
    } catch (cause) {
      failed += 1;
      error = cause instanceof AppError ? cause.message : "A rotina não foi concluída.";
    } finally {
      await revokeSession(db, session!.id);
    }
    await db
      .update(assistantSchedules)
      .set({ lastError: error, conversationId, updatedAt: new Date() })
      .where(eq(assistantSchedules.id, schedule.id));
    await db.insert(notifications).values({
      userId: schedule.userId,
      organizationId: schedule.organizationId,
      type: "assistant",
      title: error ? `Rotina não concluída: ${schedule.title}` : `Rotina pronta: ${schedule.title}`,
      message: error ?? "Abra o assistente para ver o resultado.",
      resourceType: "assistant",
      resourceId: conversationId,
    });
  }
  return { ran, failed };
}
