/** Suporte Crítico: a urgência insiste até alguém responder, e o cumprimento fica medido. */
import type { SessionAccount } from "@verasjuris/auth";
import { chatThreads, organizationMembers } from "@verasjuris/database";
import { and, eq, gte, isNull, ne } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import { alertTeam, type TeamDeps } from "../corporate/team.js";
import type { AppDatabase } from "@verasjuris/database";
import { clock } from "./service.js";

/** Metade do prazo, no prazo e depois a cada 30 minutos, até 10 avisos. */
const MAX_ALERTS = 10;
const nextAlertAt = (createdAt: Date, dueAt: Date, sent: number) =>
  sent === 0
    ? (createdAt.getTime() + dueAt.getTime()) / 2
    : dueAt.getTime() + (sent - 1) * 30 * 60_000;

export async function escalateUrgent(deps: TeamDeps, now = new Date()): Promise<number> {
  const waiting = await deps.db.query.chatThreads.findMany({
    where: and(
      eq(chatThreads.urgent, true),
      isNull(chatThreads.firstResponseAt),
      ne(chatThreads.status, "closed"),
    ),
  });
  let sent = 0;
  for (const thread of waiting) {
    const { dueAt, alertsSent } = thread;
    if (!dueAt || alertsSent >= MAX_ALERTS) continue;
    if (now.getTime() < nextAlertAt(thread.createdAt, dueAt, alertsSent)) continue;
    const [claimed] = await deps.db
      .update(chatThreads)
      .set({ alertsSent: alertsSent + 1 })
      .where(and(eq(chatThreads.id, thread.id), eq(chatThreads.alertsSent, alertsSent)))
      .returning();
    if (!claimed) continue;
    const late = now > dueAt;
    await alertTeam(deps, {
      title: late ? "URGENTE: prazo de resposta vencido" : "URGENTE: ninguém respondeu ainda",
      message: `Uma urgência do Suporte Crítico ${late ? "venceu" : "vence"} em ${clock(dueAt)}.`,
      path: "/admin/suporte",
      key: `urgent:${thread.id}:${alertsSent + 1}`,
      email: true,
    });
    sent += 1;
  }
  return sent;
}

export async function urgentReport(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "enterprise.read");
  const rows = await db
    .select({ thread: chatThreads })
    .from(chatThreads)
    .innerJoin(
      organizationMembers,
      and(
        eq(organizationMembers.userId, chatThreads.createdByUserId),
        eq(organizationMembers.organizationId, organizationId),
      ),
    )
    .where(
      and(
        eq(chatThreads.urgent, true),
        gte(chatThreads.createdAt, new Date(Date.now() - 90 * 86_400_000)),
      ),
    );
  const answered = rows.flatMap(({ thread }) => (thread.firstResponseAt ? [thread] : []));
  const minutes = answered.map((row) =>
    Math.round((row.firstResponseAt!.getTime() - row.createdAt.getTime()) / 60_000),
  );
  return {
    days: 90,
    total: rows.length,
    onTime: answered.filter((row) => row.dueAt && row.firstResponseAt! <= row.dueAt).length,
    averageMinutes: minutes.length
      ? Math.round(minutes.reduce((sum, value) => sum + value, 0) / minutes.length)
      : null,
  };
}
