/** Avisos para o sistema do cliente. Nascem da trilha de auditoria, então nenhum módulo é esquecido. */
import {
  apiWebhookDeliveries,
  auditEvents,
  organizationCommercialGrants,
  publicApiWebhookEndpoints,
} from "@verasjuris/database";
import type { ApiEvent } from "@verasjuris/validation";
import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { openSecret, type HubContext } from "../integration-hub/context.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

const EVENT_OF: Record<string, ApiEvent> = {
  "crm.client_created": "client.created",
  "crm.client_updated": "client.updated",
  "matter.created": "matter.created",
  "matter.updated": "matter.updated",
  "judicial_process.created": "process.created",
  "judicial_process.updated": "process.updated",
  "judicial_process.movement_added": "process.updated",
  "judicial_process.datajud_synced": "process.updated",
  "deadline.created": "deadline.created",
  "deadline.confirmed": "deadline.confirmed",
  "deadline.completed": "deadline.completed",
  "task.created": "task.created",
  "task.updated": "task.updated",
  "document.created": "document.created",
};
const CURSOR = "api_events";
/** Espera entre tentativas, em minutos. Depois da última, o aviso é dado como perdido. */
const RETRY = [1, 5, 30, 120, 720];
const MAX_FAILURES = 30;

export const signWebhook = (secret: string, at: number, body: string) =>
  `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;

/** Transforma o que aconteceu desde a última rodada em avisos na fila. */
async function enqueue(ctx: HubContext): Promise<number> {
  const { db } = ctx;
  const now = new Date();
  const endpoints = await db
    .selectDistinct({ endpoint: publicApiWebhookEndpoints })
    .from(publicApiWebhookEndpoints)
    .innerJoin(
      organizationCommercialGrants,
      and(
        eq(organizationCommercialGrants.organizationId, publicApiWebhookEndpoints.organizationId),
        eq(organizationCommercialGrants.featureKey, "api.webhooks"),
        eq(organizationCommercialGrants.status, "active"),
        eq(organizationCommercialGrants.active, true),
        or(
          isNull(organizationCommercialGrants.expiresAt),
          gt(organizationCommercialGrants.expiresAt, now),
        ),
      ),
    )
    .where(eq(publicApiWebhookEndpoints.active, true));
  const saved = (await readSetting(db, CURSOR))?.value.at;
  const from = typeof saved === "string" ? new Date(saved) : new Date(now.getTime() - 300_000);
  let created = 0;
  let reached = now;
  if (endpoints.length) {
    const events = await db.query.auditEvents.findMany({
      where: and(
        // Volta dois minutos: uma gravação demorada aparece com hora antiga. A fila não repete.
        gte(auditEvents.occurredAt, new Date(from.getTime() - 120_000)),
        inArray(auditEvents.action, Object.keys(EVENT_OF)),
        inArray(auditEvents.organizationId, [
          ...new Set(endpoints.map(({ endpoint }) => endpoint.organizationId)),
        ]),
      ),
      orderBy: asc(auditEvents.occurredAt),
      limit: 2_000,
    });
    const rows = events.flatMap((event) => {
      const name = EVENT_OF[event.action]!;
      return endpoints
        .filter(
          ({ endpoint }) =>
            endpoint.organizationId === event.organizationId &&
            endpoint.events.includes(name) &&
            event.occurredAt >= endpoint.createdAt,
        )
        .map(({ endpoint }) => ({
          endpointId: endpoint.id,
          sourceId: event.id,
          event: name,
          // Só o tipo e o id: o conteúdo é buscado na API, com a chave e as permissões do cliente.
          payload: {
            id: event.id,
            event: name,
            occurredAt: event.occurredAt.toISOString(),
            data: { id: event.resourceId },
          },
        }));
    });
    for (let i = 0; i < rows.length; i += 500) {
      const added = await db
        .insert(apiWebhookDeliveries)
        .values(rows.slice(i, i + 500))
        .onConflictDoNothing()
        .returning({ id: apiWebhookDeliveries.id });
      created += added.length;
    }
    if (events.length === 2_000) reached = events.at(-1)!.occurredAt;
  }
  await writeSetting(db, CURSOR, { at: reached.toISOString() }, null);
  return created;
}

export async function deliverWebhooks(
  ctx: HubContext,
  options: { deadlineAt: number },
): Promise<{ queued: number; sent: number; failed: number }> {
  const { db } = ctx;
  const queued = await enqueue(ctx);
  const due = await db
    .select({ delivery: apiWebhookDeliveries, endpoint: publicApiWebhookEndpoints })
    .from(apiWebhookDeliveries)
    .innerJoin(
      publicApiWebhookEndpoints,
      eq(publicApiWebhookEndpoints.id, apiWebhookDeliveries.endpointId),
    )
    .where(
      and(
        eq(apiWebhookDeliveries.status, "pending"),
        eq(publicApiWebhookEndpoints.active, true),
        lte(apiWebhookDeliveries.nextAttemptAt, new Date()),
      ),
    )
    .orderBy(asc(apiWebhookDeliveries.nextAttemptAt))
    .limit(200);
  let sent = 0;
  let failed = 0;
  const secrets = new Map<string, string>();
  const send = async ({ delivery, endpoint }: (typeof due)[number]) => {
    if (Date.now() > options.deadlineAt) return;
    // Reserva a tentativa antes de enviar: duas rodadas ao mesmo tempo não mandam em dobro.
    const [claimed] = await db
      .update(apiWebhookDeliveries)
      .set({
        attempts: delivery.attempts + 1,
        nextAttemptAt: new Date(Date.now() + (RETRY[delivery.attempts] ?? 720) * 60_000),
      })
      .where(
        and(
          eq(apiWebhookDeliveries.id, delivery.id),
          eq(apiWebhookDeliveries.status, "pending"),
          eq(apiWebhookDeliveries.attempts, delivery.attempts),
        ),
      )
      .returning();
    if (!claimed) return;
    if (!secrets.has(endpoint.id)) {
      secrets.set(endpoint.id, await openSecret<string>(ctx, endpoint.secretReference));
    }
    const body = JSON.stringify(delivery.payload);
    const at = Math.floor(Date.now() / 1_000);
    const status = await ctx
      .transport({
        method: "POST",
        url: endpoint.url,
        headers: {
          "content-type": "application/json",
          "user-agent": "VerasJuris-Webhook/1",
          "x-verasjuris-event": delivery.event,
          "x-verasjuris-signature": signWebhook(secrets.get(endpoint.id)!, at, body),
        },
        body,
        timeoutMs: 10_000,
      })
      .then((response) => response.status)
      .catch(() => null);
    const ok = status !== null && status >= 200 && status < 300;
    const last = claimed.attempts >= RETRY.length + 1;
    await db
      .update(apiWebhookDeliveries)
      .set({ responseStatus: status, status: ok ? "sent" : last ? "failed" : "pending" })
      .where(eq(apiWebhookDeliveries.id, delivery.id));
    await db
      .update(publicApiWebhookEndpoints)
      .set(
        ok
          ? { failures: 0, lastDeliveryAt: new Date() }
          : {
              failures: sql`${publicApiWebhookEndpoints.failures} + 1`,
              active: sql`${publicApiWebhookEndpoints.failures} + 1 < ${MAX_FAILURES}`,
            },
      )
      .where(eq(publicApiWebhookEndpoints.id, endpoint.id));
    if (ok) sent += 1;
    else failed += 1;
  };
  for (let i = 0; i < due.length; i += 10) await Promise.all(due.slice(i, i + 10).map(send));
  await db
    .delete(apiWebhookDeliveries)
    .where(lt(apiWebhookDeliveries.createdAt, new Date(Date.now() - 30 * 86_400_000)));
  return { queued, sent, failed };
}
