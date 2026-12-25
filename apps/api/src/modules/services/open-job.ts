/** Abre o trabalho no mesmo instante em que o pagamento é confirmado. */
import {
  chatMessages,
  chatParticipants,
  chatThreads,
  notifications,
  organizationMembers,
  platformStaff,
  serviceJobs,
  type AppDatabase,
  type commerceOrderItems,
  type commerceOrders,
} from "@verasjuris/database";
import { SERVICE_TEMPLATES } from "@verasjuris/validation";
import { and, eq, like, or } from "drizzle-orm";

type Tx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

export async function openJob(
  tx: Tx,
  order: typeof commerceOrders.$inferSelect,
  item: typeof commerceOrderItems.$inferSelect,
  input: { first: boolean; sessions: number | null },
): Promise<void> {
  // Assinatura abre um trabalho só na contratação; a revisão repete a cada pagamento.
  if (!input.first && item.skuCode !== "SRV_REVISAO_OPERACIONAL") return;
  const template = SERVICE_TEMPLATES[item.skuCode]!;
  const title = String(item.metadataJson.name ?? item.skuCode);
  const now = new Date();
  const [thread] = await tx
    .insert(chatThreads)
    .values({
      kind: "support",
      audience: "client",
      subject: title,
      status: "waiting_user",
      createdByUserId: order.userId,
    })
    .returning();
  await tx.insert(chatParticipants).values({ threadId: thread!.id, userId: order.userId });
  await tx.insert(chatMessages).values({
    threadId: thread!.id,
    authorUserId: null,
    fromTeam: true,
    body: `Recebemos o pagamento de ${title}. ${template.sessions > 0 ? "Sugira horários para o encontro em Serviços e conte" : "Conte"} por aqui o que precisamos saber para começar.`,
    attachments: [],
  });
  await tx
    .insert(serviceJobs)
    .values({
      organizationId: order.organizationId,
      orderId: order.id,
      buyerUserId: order.userId,
      skuCode: item.skuCode,
      title,
      steps: template.steps.map((label, index) => ({ key: `s${index + 1}`, label, doneAt: null })),
      sessionsIncluded: (input.sessions ?? template.sessions) * item.quantity,
      threadId: thread!.id,
      dueAt: new Date(now.getTime() + template.days * 86_400_000),
    })
    .onConflictDoNothing();
  const staff = await tx.query.platformStaff.findMany({
    where: and(
      eq(platformStaff.status, "active"),
      or(eq(platformStaff.roleKey, "SUPER_ADMIN"), like(platformStaff.roleKey, "%SUPPORT%")),
    ),
    columns: { userId: true },
  });
  for (const { userId } of staff) {
    const member = await tx.query.organizationMembers.findFirst({
      where: and(eq(organizationMembers.userId, userId), eq(organizationMembers.status, "active")),
    });
    if (!member) continue;
    await tx.insert(notifications).values({
      userId,
      organizationId: member.organizationId,
      type: "message",
      title: "Serviço novo para fazer",
      message: title,
      resourceType: "service_job",
      resourceId: null,
    });
  }
}
