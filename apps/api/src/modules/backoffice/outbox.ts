/** Avisa outros sistemas quando uma lista muda. O que falha volta para a fila. */
import { createHmac } from "node:crypto";
import {
  backofficeConnections,
  backofficeOutbox,
  type BackofficeFieldRow,
  type backofficeRecords,
} from "@verasjuris/database";
import { and, asc, eq, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { openSecret, type HubContext } from "../integration-hub/context.js";
import type { List } from "./access.js";
import { send } from "./http.js";

type Event = "created" | "updated" | "archived";
const VERB: Record<Event, string> = {
  created: "Novo registro",
  updated: "Registro alterado",
  archived: "Registro arquivado",
};
const RETRY_MINUTES = [5, 15, 60, 360, 1_440];
type Secret = { url: string; signing?: string };
export type OutPayload = {
  event: Event | "test";
  list: string;
  record: { id: string; title: string; fields: Record<string, unknown> };
  at: string;
};

const readable = (field: BackofficeFieldRow, value: unknown) =>
  field.type === "money" && typeof value === "number" ? value / 100 : (value ?? null);

/** Entrega um aviso no formato que cada destino entende. */
export async function deliver(
  ctx: HubContext,
  connection: typeof backofficeConnections.$inferSelect,
  payload: OutPayload,
  timeoutMs = 10_000,
): Promise<void> {
  const secret = await openSecret<Secret>(ctx, connection.secretReference!);
  const text =
    payload.event === "test"
      ? `VerasJuris ligado a este canal. Os avisos de ${payload.list} chegam aqui.`
      : `${VERB[payload.event]} em ${payload.list}: ${payload.record.title}`;
  // Menções no texto não podem chamar o canal inteiro.
  const safe = text.replace(/[<>]/g, "").replace(/@/g, "@\u200b");
  const body = JSON.stringify(
    connection.provider === "slack"
      ? { text: safe }
      : connection.provider === "discord"
        ? { content: safe.slice(0, 1_900), allowed_mentions: { parse: [] } }
        : connection.provider === "teams"
          ? {
              type: "message",
              attachments: [
                {
                  contentType: "application/vnd.microsoft.card.adaptive",
                  content: {
                    type: "AdaptiveCard",
                    version: "1.4",
                    body: [{ type: "TextBlock", text: safe, wrap: true }],
                  },
                },
              ],
            }
          : payload,
  );
  const now = Math.floor(Date.now() / 1_000);
  await send(
    ctx,
    connection.name,
    secret.url,
    {
      method: "POST",
      timeoutMs,
      headers: {
        "content-type": "application/json",
        ...(secret.signing
          ? {
              "x-verasjuris-signature": `t=${now},v1=${createHmac("sha256", secret.signing).update(`${now}.${body}`).digest("hex")}`,
            }
          : {}),
      },
      body,
    },
    [secret.url],
  );
}

export async function announce(
  ctx: HubContext,
  list: List,
  event: Event,
  row: typeof backofficeRecords.$inferSelect,
): Promise<void> {
  const targets = await ctx.db.query.backofficeConnections.findMany({
    where: and(
      eq(backofficeConnections.areaKey, list.areaKey),
      inArray(backofficeConnections.provider, ["slack", "discord", "teams", "webhook_out"]),
      ne(backofficeConnections.status, "paused"),
      or(isNull(backofficeConnections.listId), eq(backofficeConnections.listId, list.id)),
    ),
  });
  if (targets.length === 0) return;
  const payload: OutPayload = {
    event,
    list: list.name,
    record: {
      id: row.id,
      title: String(row.values[list.fields[0]?.key ?? ""] ?? "Sem nome").slice(0, 200),
      fields: Object.fromEntries(
        list.fields.map((field) => [field.label, readable(field, row.values[field.key])]),
      ),
    },
    at: new Date().toISOString(),
  };
  await ctx.db
    .insert(backofficeOutbox)
    .values(targets.map((target) => ({ connectionId: target.id, payload })));
}

export async function flushOutbox(ctx: HubContext, deadlineAt: number) {
  const due = await ctx.db
    .select({ item: backofficeOutbox, connection: backofficeConnections })
    .from(backofficeOutbox)
    .innerJoin(backofficeConnections, eq(backofficeConnections.id, backofficeOutbox.connectionId))
    .where(lte(backofficeOutbox.nextAt, new Date()))
    .orderBy(asc(backofficeOutbox.createdAt))
    .limit(200);
  let sent = 0;
  let failed = 0;
  for (const { item, connection } of due) {
    if (Date.now() > deadlineAt) break;
    // Reserva antes de enviar: duas rotinas ao mesmo tempo não repetem o aviso.
    const [claimed] = await ctx.db
      .update(backofficeOutbox)
      .set({
        attempts: item.attempts + 1,
        nextAt: new Date(Date.now() + (RETRY_MINUTES[item.attempts] ?? 1_440) * 60_000),
      })
      .where(and(eq(backofficeOutbox.id, item.id), eq(backofficeOutbox.attempts, item.attempts)))
      .returning();
    if (!claimed) continue;
    try {
      if (connection.status !== "paused") {
        await deliver(ctx, connection, item.payload as OutPayload);
        await ctx.db
          .update(backofficeConnections)
          .set({ status: "active", lastOkAt: new Date(), lastError: null })
          .where(eq(backofficeConnections.id, connection.id));
      }
      await ctx.db.delete(backofficeOutbox).where(eq(backofficeOutbox.id, item.id));
      sent += 1;
    } catch (error) {
      failed += 1;
      await ctx.db
        .update(backofficeConnections)
        .set({
          status: "error",
          lastError: error instanceof Error ? error.message.slice(0, 400) : "Falha no envio.",
        })
        .where(eq(backofficeConnections.id, connection.id));
      if (claimed.attempts >= RETRY_MINUTES.length) {
        await ctx.db.delete(backofficeOutbox).where(eq(backofficeOutbox.id, item.id));
      }
    }
  }
  return { sent, failed };
}
