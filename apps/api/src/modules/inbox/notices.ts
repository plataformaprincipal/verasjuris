/** Sino único: junta os avisos do sistema e os da rede. */
import type { SessionAccount } from "@verasjuris/auth";
import {
  chatMessages,
  chatParticipants,
  notifications,
  socialNotifications,
  type AppDatabase,
} from "@verasjuris/database";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";

const LINKS: Record<string, (id: string | null) => string> = {
  marketplace_order: (id) => `/app/marketplace/pedidos/${id}`,
  marketplace_engagement: (id) => `/app/marketplace/pedidos/${id}`,
  marketplace_request: () => "/app/marketplace?aba=orcamentos",
  marketplace_opportunity: () => "/app/marketplace?aba=atender",
  professional_service: () => "/app/marketplace?aba=atender",
  lawyer_profile: () => "/app/marketplace?aba=atender",
  social_group: (id) => `/explorar?grupo=${id}`,
  space: () => "/app/espacos",
  marketplace_partner: () => "/app/marketplace?aba=atender",
  partner_payout: () => "/app/marketplace?aba=ganhos",
  filing: (id) => `/app/extrajudicial/${id}`,
  filing_desk: (id) => `/admin/extrajudicial?pedido=${id}`,
  public_notice: () => "/app/leiloes/buscar",
  public_tender: () => "/app/oportunidades-publicas/buscar",
  auctioneer: () => "/app/leiloes/leiloeiro",
  legal_insight: () => "/app/entendimentos",
  partner_case: () => "/app/parceiro",
  chat_thread: (id) => `/app/mensagens?conversa=${id}`,
  social_report: () => "/explorar?aba=avisos",
  subscription: () => "/app/assinatura",
  assistant: () => "/app/juris-one/work",
  court_communication_monitor: () => "/app/intimacoes",
  inpi_rpi: () => "/app/inpi",
  hub_certificate: () => "/app/conexoes",
  assisted_request: (id) => `/app/assistido/pedido/${id}`,
  task: () => "/app/tarefas",
  deadline: () => "/app/prazos",
  calendar_event: () => "/app/agenda",
};

/** Endereço da tela do aviso. */
export const noticeHref = (type: string | null, id: string | null): string | null =>
  (type ? LINKS[type]?.(id) : null) ?? null;

async function unread(db: AppDatabase, me: string) {
  const [[system], [social], [chats]] = await Promise.all([
    db
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, me), isNull(notifications.readAt))),
    db
      .select({ n: count() })
      .from(socialNotifications)
      .where(and(eq(socialNotifications.userId, me), isNull(socialNotifications.readAt))),
    db
      .select({ n: count() })
      .from(chatParticipants)
      .where(
        and(
          eq(chatParticipants.userId, me),
          sql`exists (select 1 from ${chatMessages} m where m.thread_id = ${chatParticipants.threadId} and m.author_user_id is distinct from ${me} and (${chatParticipants.lastReadAt} is null or m.created_at > ${chatParticipants.lastReadAt}))`,
        ),
      ),
  ]);
  return { notices: (system?.n ?? 0) + (social?.n ?? 0), messages: chats?.n ?? 0 };
}

export const noticeCounts = (db: AppDatabase, account: SessionAccount) =>
  unread(db, account.user.id);

export async function listNotices(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  const [system, social, counts] = await Promise.all([
    db.query.notifications.findMany({
      where: eq(notifications.userId, me),
      orderBy: desc(notifications.createdAt),
      limit: 50,
    }),
    db.query.socialNotifications.findMany({
      where: eq(socialNotifications.userId, me),
      orderBy: desc(socialNotifications.createdAt),
      limit: 50,
    }),
    unread(db, me),
  ]);
  return {
    ...counts,
    items: [
      ...system.map((row) => ({
        id: row.id,
        title: row.title,
        message: row.message,
        href: LINKS[row.resourceType ?? ""]?.(row.resourceId) ?? null,
        read: Boolean(row.readAt),
        at: row.createdAt,
      })),
      ...social.map((row) => ({
        id: row.id,
        title: "Rede social",
        message: row.body,
        href: row.postId
          ? `/explorar?post=${row.postId}`
          : row.type.startsWith("connection")
            ? "/explorar?aba=pessoas"
            : row.actorUserId
              ? `/explorar?perfil=${row.actorUserId}`
              : null,
        read: Boolean(row.readAt),
        at: row.createdAt,
      })),
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, 60)
      .map((row) => ({ ...row, at: row.at.toISOString() })),
  };
}

export async function readNotices(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  const now = new Date();
  await db
    .update(notifications)
    .set({ readAt: now })
    .where(and(eq(notifications.userId, me), isNull(notifications.readAt)));
  await db
    .update(socialNotifications)
    .set({ readAt: now })
    .where(and(eq(socialNotifications.userId, me), isNull(socialNotifications.readAt)));
  return unread(db, me);
}
