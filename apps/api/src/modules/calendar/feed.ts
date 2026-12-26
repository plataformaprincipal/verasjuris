/** Agenda no formato iCalendar: Google Agenda, Apple e Outlook leem por um endereço secreto. */
import { createHash, randomBytes } from "node:crypto";
import type { SessionAccount } from "@verasjuris/auth";
import {
  calendarEvents,
  calendarFeeds,
  deadlines,
  organizationMembers,
  organizations,
  tasks,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, eq, gte, inArray, isNotNull, or } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const PAST = 60 * 86_400_000;

export async function feedState(db: AppDatabase, account: SessionAccount, organizationId: string) {
  requireOrganizationPermission(account, organizationId, "calendar.read");
  const row = await db.query.calendarFeeds.findFirst({
    where: and(
      eq(calendarFeeds.userId, account.user.id),
      eq(calendarFeeds.organizationId, organizationId),
    ),
  });
  return { on: Boolean(row) };
}

/** Endereço novo a cada pedido: o anterior para de valer. */
export async function createFeed(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  webOrigin: string,
) {
  requireOrganizationPermission(account, organizationId, "calendar.read");
  const token = randomBytes(32).toString("base64url");
  await db
    .insert(calendarFeeds)
    .values({ userId: account.user.id, organizationId, tokenHash: hash(token) })
    .onConflictDoUpdate({
      target: [calendarFeeds.userId, calendarFeeds.organizationId],
      set: { tokenHash: hash(token), createdAt: new Date() },
    });
  return { url: `${webOrigin}/api/v1/calendar/feed/${token}` };
}

export async function deleteFeed(db: AppDatabase, account: SessionAccount, organizationId: string) {
  await db
    .delete(calendarFeeds)
    .where(
      and(
        eq(calendarFeeds.userId, account.user.id),
        eq(calendarFeeds.organizationId, organizationId),
      ),
    );
  return { on: false };
}

const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");
const day = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })
    .format(date)
    .replaceAll("-", "");
const text = (value: string) => value.replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
/** O formato limita a linha a 75 bytes. */
function fold(line: string): string {
  const parts: string[] = [];
  let part = "";
  for (const char of line) {
    if (Buffer.byteLength(part + char) > 73) {
      parts.push(part);
      part = "";
    }
    part += char;
  }
  return [...parts, part].join("\r\n ");
}

export async function readFeed(db: AppDatabase, token: string): Promise<string> {
  const [row] = await db
    .select({ feed: calendarFeeds, organization: organizations.name })
    .from(calendarFeeds)
    .innerJoin(organizations, eq(organizations.id, calendarFeeds.organizationId))
    .innerJoin(users, eq(users.id, calendarFeeds.userId))
    .innerJoin(
      organizationMembers,
      and(
        eq(organizationMembers.userId, calendarFeeds.userId),
        eq(organizationMembers.organizationId, calendarFeeds.organizationId),
      ),
    )
    .where(
      and(
        eq(calendarFeeds.tokenHash, hash(token)),
        // Saiu da organização ou perdeu a conta: o endereço para de funcionar.
        eq(organizationMembers.status, "active"),
        eq(users.status, "active"),
        eq(organizations.status, "active"),
      ),
    );
  if (!row) throw new AppError("NOT_FOUND", "Agenda não encontrada.");
  const organizationId = row.feed.organizationId;
  const since = new Date(Date.now() - PAST);
  const [events, dues, todo] = await Promise.all([
    db.query.calendarEvents.findMany({
      where: and(
        eq(calendarEvents.organizationId, organizationId),
        gte(calendarEvents.endsAt, since),
      ),
      limit: 2_000,
    }),
    db.query.deadlines.findMany({
      where: and(
        eq(deadlines.organizationId, organizationId),
        inArray(deadlines.status, ["suggested", "pending_confirmation", "confirmed"]),
        or(gte(deadlines.confirmedDueAt, since), gte(deadlines.calculatedDueAt, since)),
      ),
      limit: 2_000,
    }),
    db.query.tasks.findMany({
      where: and(
        eq(tasks.organizationId, organizationId),
        inArray(tasks.status, ["todo", "in_progress", "waiting", "blocked"]),
        isNotNull(tasks.dueAt),
        gte(tasks.dueAt, since),
      ),
      limit: 2_000,
    }),
  ]);
  const entry = (id: string, updatedAt: Date, lines: string[]) => [
    "BEGIN:VEVENT",
    `UID:${id}@verasjuris.com`,
    `DTSTAMP:${stamp(updatedAt)}`,
    ...lines,
    "END:VEVENT",
  ];
  const wholeDay = (date: Date) => [
    `DTSTART;VALUE=DATE:${day(date)}`,
    `DTEND;VALUE=DATE:${day(new Date(date.getTime() + 86_400_000))}`,
  ];
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VerasJuris//Agenda//PT",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${text(`VerasJuris, ${row.organization}`)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    ...events.flatMap((event) =>
      entry(event.id, event.updatedAt, [
        ...(event.allDay
          ? wholeDay(event.startsAt)
          : [`DTSTART:${stamp(event.startsAt)}`, `DTEND:${stamp(event.endsAt)}`]),
        `SUMMARY:${text(event.title)}`,
        ...(event.locationText ? [`LOCATION:${text(event.locationText)}`] : []),
        ...(event.meetingUrl ? [`URL:${event.meetingUrl}`] : []),
        `STATUS:${event.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      ]),
    ),
    ...dues.flatMap((item) =>
      entry(item.id, item.updatedAt, [
        ...wholeDay((item.confirmedDueAt ?? item.calculatedDueAt)!),
        `SUMMARY:${text(`Prazo${item.status === "confirmed" ? "" : " a conferir"}: ${item.title}`)}`,
      ]),
    ),
    ...todo.flatMap((item) =>
      entry(item.id, item.updatedAt, [
        ...wholeDay(item.dueAt!),
        `SUMMARY:${text(`Tarefa: ${item.title}`)}`,
      ]),
    ),
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
