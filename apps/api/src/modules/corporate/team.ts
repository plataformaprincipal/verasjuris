/** Aviso para a equipe do VerasJuris: no sistema e, quando não pode esperar, por e-mail. */
import { platformStaff, users, type AppDatabase } from "@verasjuris/database";
import type { EmailProvider } from "@verasjuris/email";
import { and, eq, like, or } from "drizzle-orm";
import { dispatchTransactionalEmail } from "../email/dispatch.js";
import { notifyUser } from "../inbox/service.js";

export type TeamDeps = { db: AppDatabase; email?: EmailProvider; webOrigin?: string };

export async function alertTeam(
  deps: TeamDeps,
  alert: { title: string; message: string; path: string; key: string; email?: boolean },
): Promise<void> {
  const people = await deps.db
    .select({ id: users.id, email: users.email })
    .from(platformStaff)
    .innerJoin(users, eq(users.id, platformStaff.userId))
    .where(
      and(
        eq(platformStaff.status, "active"),
        or(eq(platformStaff.roleKey, "SUPER_ADMIN"), like(platformStaff.roleKey, "%SUPPORT%")),
      ),
    );
  for (const person of people) {
    await notifyUser(deps.db, person.id, {
      title: alert.title,
      message: alert.message,
      resourceType: "platform_alert",
      resourceId: null,
    });
    if (!alert.email || !deps.email) continue;
    await dispatchTransactionalEmail(deps.db, deps.email, {
      kind: "engagement_update",
      to: person.email,
      subject: alert.title,
      text: `${alert.message}\n\n${deps.webOrigin ?? ""}${alert.path}`,
      recipientUserId: person.id,
      idempotencyKey: `${alert.key}:${person.id}`,
      category: "operational",
    }).catch(() => undefined);
  }
}
