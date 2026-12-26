/**
 * O que acontece quando o dinheiro entra, volta ou é contestado.
 * Tudo aqui pode rodar duas vezes sem efeito duplicado: o Asaas repete avisos.
 */
import type { PaymentWebhookEvent } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import {
  aiCreditTransactions,
  aiCreditWallets,
  commerceOrderItems,
  commerceOrders,
  commerceSubscriptions,
  commercialEntitlements,
  courseEnrollments,
  notifications,
  organizationCommercialGrants,
  paymentDisputes,
  paymentIntents,
  payments,
  serviceJobs,
  type AppDatabase,
} from "@verasjuris/database";
import { RENEWAL_GRACE_DAYS, SERVICE_TEMPLATES } from "@verasjuris/validation";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { settleFiling, unsettleFiling } from "../filings/service.js";
import { openJob } from "../services/open-job.js";

type Tx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
type Subscription = typeof commerceSubscriptions.$inferSelect;
type Order = typeof commerceOrders.$inferSelect;

const DAY = 86_400_000;
export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY);

/** Soma um mês ou um ano sem pular fevereiro: 31/01 vira 28/02. */
export function nextPeriod(from: Date, interval: string): Date {
  const months = { yearly: 12, quarterly: 3 }[interval] ?? 1;
  const next = new Date(from);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(from.getUTCDate(), last));
  return next;
}

export async function lockWallet(tx: Tx, organizationId: string) {
  await tx
    .insert(aiCreditWallets)
    .values({ organizationId, userId: null, currencyLabel: "credit", balanceCredits: 0 })
    .onConflictDoNothing();
  const [wallet] = await tx
    .select()
    .from(aiCreditWallets)
    .where(eq(aiCreditWallets.organizationId, organizationId))
    .limit(1)
    .for("update");
  return wallet!;
}

async function moveCredits(
  tx: Tx,
  input: {
    organizationId: string;
    type: "purchase" | "adjustment";
    credits: number;
    orderId: string;
    reason: string;
  },
): Promise<void> {
  const wallet = await lockWallet(tx, input.organizationId);
  const sign = input.type === "purchase" ? 1 : -1;
  const balance = Math.max(0, wallet.balanceCredits + sign * input.credits);
  const [created] = await tx
    .insert(aiCreditTransactions)
    .values({
      walletId: wallet.id,
      type: input.type,
      amountCredits: input.credits,
      balanceAfterCredits: balance,
      reason: input.reason,
      sourceType: "commerce_order",
      sourceId: input.orderId,
      idempotencyKey: `order:${input.orderId}:${input.type}`,
    })
    .onConflictDoNothing()
    .returning({ id: aiCreditTransactions.id });
  if (!created) return;
  await tx
    .update(aiCreditWallets)
    .set({ balanceCredits: balance, updatedAt: new Date() })
    .where(eq(aiCreditWallets.id, wallet.id));
}

/** Curso avulso: a matrícula é da pessoa que comprou. */
async function enrollBuyer(tx: Tx, order: Order, sku: string, paymentIntentId: string) {
  const hex = sku.slice("COURSE_".length).toLowerCase();
  const courseId = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  const values = {
    source: "purchase" as const,
    status: "active" as const,
    paymentIntentId,
    startedAt: new Date(),
    updatedAt: new Date(),
  };
  await tx
    .insert(courseEnrollments)
    .values({ courseId, userId: order.userId, ...values })
    .onConflictDoUpdate({
      target: [courseEnrollments.courseId, courseEnrollments.userId],
      set: values,
      // Quem já concluiu não perde a conclusão.
      setWhere: ne(courseEnrollments.status, "completed"),
    });
}

/** Libera o que foi comprado. Só é chamado com pagamento confirmado. */
export async function fulfillOrder(
  db: AppDatabase,
  input: { orderId: string; paymentIntentId: string },
): Promise<{ order: Order; subscription: Subscription | null; first: boolean } | null> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(commerceOrders)
      .where(eq(commerceOrders.id, input.orderId))
      .limit(1)
      .for("update");
    if (!order) return null;
    const subscription = order.subscriptionId
      ? ((await tx.query.commerceSubscriptions.findFirst({
          where: eq(commerceSubscriptions.id, order.subscriptionId),
        })) ?? null)
      : null;
    if (order.fulfilledAt) return { order, subscription, first: false };

    const now = new Date();
    const items = await tx.query.commerceOrderItems.findMany({
      where: eq(commerceOrderItems.orderId, order.id),
    });
    let current = subscription;
    if (subscription) {
      const running =
        subscription.currentPeriodEnd && subscription.currentPeriodEnd > now
          ? subscription.currentPeriodEnd
          : now;
      const renewing = subscription.currentPeriodStart !== null;
      const end = addDays(
        nextPeriod(running, subscription.interval),
        renewing ? 0 : subscription.bonusDays,
      );
      [current] = (await tx
        .update(commerceSubscriptions)
        .set({
          status: subscription.cancelAtPeriodEnd ? "cancelled" : "active",
          currentPeriodStart: running,
          currentPeriodEnd: end,
          updatedAt: now,
        })
        .where(eq(commerceSubscriptions.id, subscription.id))
        .returning()) as [Subscription];
      if (subscription.replacesSubscriptionId && !renewing) {
        await endSubscription(tx, subscription.replacesSubscriptionId, now);
      }
    }

    for (const item of items) {
      if (item.commercialType === "ai_credit_pack") {
        const credits = (item.creditsGranted ?? 0) * item.quantity;
        if (credits > 0) {
          await moveCredits(tx, {
            organizationId: order.organizationId,
            type: "purchase",
            credits,
            orderId: order.id,
            reason: `Compra de ${credits} créditos`,
          });
        }
        continue;
      }
      if (item.commercialType === "filing") {
        await settleFiling(tx, String(item.metadataJson.proposalId));
        continue;
      }
      if (item.commercialType === "course") {
        await enrollBuyer(tx, order, item.skuCode, input.paymentIntentId);
      }
      const agreed = (item.metadataJson.limits ?? {}) as Record<string, number>;
      const features = [
        ...(await tx.query.commercialEntitlements.findMany({
          where: and(
            eq(commercialEntitlements.skuCode, item.skuCode),
            eq(commercialEntitlements.active, true),
          ),
        })),
        ...Object.entries(agreed).map(([featureKey, limitValue]) => ({
          featureKey,
          limitValue,
          limitType:
            featureKey === "storage.gb"
              ? ("storage" as const)
              : featureKey.startsWith("ai.")
                ? ("credit" as const)
                : ("count" as const),
        })),
      ];
      if (SERVICE_TEMPLATES[item.skuCode]) {
        await openJob(tx, order, item, {
          first: order.metadataJson.renewal !== true,
          sessions:
            agreed["service.sessions"] ??
            features.find((feature) => feature.featureKey === "service.sessions")?.limitValue ??
            null,
        });
      }
      const expiresAt = current?.currentPeriodEnd
        ? addDays(current.currentPeriodEnd, RENEWAL_GRACE_DAYS)
        : null;
      for (const feature of features) {
        // O número de encontros fica no serviço, não é um limite da organização.
        if (feature.featureKey === "service.sessions") continue;
        await tx
          .insert(organizationCommercialGrants)
          .values({
            organizationId: order.organizationId,
            skuCode: item.skuCode,
            featureKey: feature.featureKey,
            limitType: feature.limitType,
            limitValue:
              feature.limitValue === null || feature.limitType === "boolean"
                ? feature.limitValue
                : feature.limitValue * item.quantity,
            sourceOrderId: order.id,
            sourcePaymentIntentId: input.paymentIntentId,
            status: "active",
            active: true,
            expiresAt,
          })
          .onConflictDoNothing();
      }
    }

    const [paid] = await tx
      .update(commerceOrders)
      .set({
        status: "paid",
        fulfilledAt: now,
        paymentIntentId: input.paymentIntentId,
        updatedAt: now,
      })
      .where(eq(commerceOrders.id, order.id))
      .returning();
    await tx.insert(notifications).values({
      userId: order.userId,
      organizationId: order.organizationId,
      type: "billing",
      title: "Pagamento confirmado",
      message: `${items.map((item) => String(item.metadataJson.name ?? item.skuCode)).join(", ")} já está liberado.`,
      resourceType: "subscription",
    });
    await recordAudit(tx, {
      actorUserId: order.userId,
      organizationId: order.organizationId,
      action: "store.order_paid",
      resourceType: "commerce_order",
      resourceId: order.id,
      source: "system",
      after: { skus: items.map((item) => item.skuCode), totalCents: order.totalCents },
    });
    return { order: paid!, subscription: current, first: true };
  });
}

async function endSubscription(tx: Tx, id: string, now: Date): Promise<void> {
  await tx
    .update(commerceSubscriptions)
    .set({ status: "cancelled", cancelledAt: now, currentPeriodEnd: now, updatedAt: now })
    .where(eq(commerceSubscriptions.id, id));
  await tx
    .update(organizationCommercialGrants)
    .set({ status: "revoked", active: false, updatedAt: now })
    .where(
      inArray(
        organizationCommercialGrants.sourceOrderId,
        tx
          .select({ id: commerceOrders.id })
          .from(commerceOrders)
          .where(eq(commerceOrders.subscriptionId, id)),
      ),
    );
}

/** Dinheiro devolvido por inteiro: o acesso daquela compra termina na hora. */
export async function revokeOrder(
  db: AppDatabase,
  orderId: string,
  status: "refunded" | "disputed",
): Promise<void> {
  await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(commerceOrders)
      .where(eq(commerceOrders.id, orderId))
      .limit(1)
      .for("update");
    if (!order || order.status === "refunded" || order.status === status) return;
    const now = new Date();
    const items = await tx.query.commerceOrderItems.findMany({
      where: eq(commerceOrderItems.orderId, order.id),
    });
    const credits = items
      .filter((item) => item.commercialType === "ai_credit_pack")
      .reduce((sum, item) => sum + (item.creditsGranted ?? 0) * item.quantity, 0);
    if (credits > 0 && order.fulfilledAt) {
      await moveCredits(tx, {
        organizationId: order.organizationId,
        type: "adjustment",
        credits,
        orderId: order.id,
        reason: status === "refunded" ? "Compra reembolsada" : "Compra contestada",
      });
    }
    await tx
      .update(organizationCommercialGrants)
      .set({ status: "revoked", active: false, updatedAt: now })
      .where(eq(organizationCommercialGrants.sourceOrderId, order.id));
    await tx
      .update(serviceJobs)
      .set({ status: "cancelled", updatedAt: now })
      .where(and(eq(serviceJobs.orderId, order.id), ne(serviceJobs.status, "accepted")));
    for (const item of items) {
      if (item.commercialType === "filing") {
        await unsettleFiling(tx, String(item.metadataJson.proposalId));
      }
    }
    if (items.some((item) => item.commercialType === "course") && order.paymentIntentId) {
      await tx
        .update(courseEnrollments)
        .set({ status: "cancelled", updatedAt: now })
        .where(eq(courseEnrollments.paymentIntentId, order.paymentIntentId));
    }
    if (order.subscriptionId) await endSubscription(tx, order.subscriptionId, now);
    await tx
      .update(commerceOrders)
      .set({ status, ...(status === "refunded" ? { refundedAt: now } : {}), updatedAt: now })
      .where(eq(commerceOrders.id, order.id));
    await recordAudit(tx, {
      actorUserId: null,
      organizationId: order.organizationId,
      action: `store.order_${status}`,
      resourceType: "commerce_order",
      resourceId: order.id,
      source: "system",
      after: { totalCents: order.totalCents, credits },
    });
  });
}

/**
 * Acha a compra de um aviso que não bate com nenhuma cobrança conhecida: renovação de
 * assinatura, ou primeira cobrança cujo número não chegou a ser gravado.
 */
export async function intentForStoreEvent(
  db: AppDatabase,
  event: PaymentWebhookEvent,
  providerKey: string,
): Promise<typeof paymentIntents.$inferSelect | null> {
  if (!event.externalPaymentId) return null;
  if (event.externalInstallmentId) {
    const parcel = await db.query.paymentIntents.findFirst({
      where: and(
        eq(paymentIntents.providerKey, providerKey),
        sql`${paymentIntents.metadata} ->> 'installmentId' = ${event.externalInstallmentId}`,
      ),
    });
    if (parcel) return parcel;
  }
  const subscription = event.externalSubscriptionId
    ? await db.query.commerceSubscriptions.findFirst({
        where: eq(commerceSubscriptions.externalSubscriptionId, event.externalSubscriptionId),
      })
    : null;

  const orderId =
    event.externalReference?.match(/^order:([0-9a-f-]{36})$/)?.[1] ?? event.externalReference ?? "";
  const pending = subscription
    ? await db.query.commerceOrders.findFirst({
        where: and(
          eq(commerceOrders.subscriptionId, subscription.id),
          eq(commerceOrders.status, "pending_payment"),
        ),
      })
    : /^[0-9a-f-]{36}$/.test(orderId)
      ? await db.query.commerceOrders.findFirst({ where: eq(commerceOrders.id, orderId) })
      : null;
  if (pending?.paymentIntentId) {
    const intent = await db.query.paymentIntents.findFirst({
      where: eq(paymentIntents.id, pending.paymentIntentId),
    });
    if (intent && !intent.externalIntentId) {
      const [linked] = await db
        .update(paymentIntents)
        .set({ externalIntentId: event.externalPaymentId, updatedAt: new Date() })
        .where(eq(paymentIntents.id, intent.id))
        .returning();
      return linked!;
    }
  }
  if (!subscription) return null;

  // Renovação: o pedido nasce do aviso, com os mesmos itens da assinatura.
  return db.transaction(async (tx) => {
    const key = `renewal:${event.externalPaymentId}`;
    const existing = await tx.query.paymentIntents.findFirst({
      where: and(
        eq(paymentIntents.organizationId, subscription.organizationId),
        eq(paymentIntents.idempotencyKey, key),
      ),
    });
    if (existing) return existing;
    const amountCents = event.amountCents || subscription.amountCents;
    const original = await tx.query.commerceOrders.findFirst({
      where: eq(commerceOrders.subscriptionId, subscription.id),
      orderBy: (table, { asc }) => [asc(table.createdAt)],
    });
    const items = original
      ? await tx.query.commerceOrderItems.findMany({
          where: eq(commerceOrderItems.orderId, original.id),
        })
      : [];
    const [order] = await tx
      .insert(commerceOrders)
      .values({
        organizationId: subscription.organizationId,
        userId: subscription.userId,
        subscriptionId: subscription.id,
        status: "pending_payment",
        totalCents: amountCents,
        idempotencyKey: key,
        commercialVersion: original?.commercialVersion ?? null,
        metadataJson: { renewal: true, dueDate: event.dueDate ?? null },
      })
      .returning();
    for (const item of items) {
      await tx.insert(commerceOrderItems).values({
        orderId: order!.id,
        organizationId: item.organizationId,
        skuCode: item.skuCode,
        productId: item.productId,
        commercialType: item.commercialType,
        quantity: item.quantity,
        unitAmountCents: item.unitAmountCents,
        lineTotalCents: item.lineTotalCents,
        creditsGranted: item.creditsGranted,
        metadataJson: item.metadataJson,
      });
    }
    const [intent] = await tx
      .insert(paymentIntents)
      .values({
        organizationId: subscription.organizationId,
        payerType: "organization",
        payerId: subscription.organizationId,
        referenceType: "commerce_order",
        referenceId: order!.id,
        amountCents,
        currency: "BRL",
        paymentMethod: subscription.paymentMethod as "pix",
        status: "requires_action",
        providerKey,
        externalIntentId: event.externalPaymentId,
        idempotencyKey: key,
        metadata: { renewal: true },
      })
      .returning();
    await tx
      .update(commerceOrders)
      .set({ paymentIntentId: intent!.id })
      .where(eq(commerceOrders.id, order!.id));
    return intent!;
  });
}

/** Vencida, cancelada ou contestada. Devolve verdadeiro quando o aviso já foi tratado aqui. */
export async function applyStoreEvent(
  db: AppDatabase,
  intent: typeof paymentIntents.$inferSelect,
  event: PaymentWebhookEvent,
): Promise<boolean> {
  if (intent.referenceType !== "commerce_order" || !intent.referenceId) return false;
  const order = await db.query.commerceOrders.findFirst({
    where: eq(commerceOrders.id, intent.referenceId),
  });
  if (!order) return false;
  const now = new Date();
  const unpaid = order.status === "pending_payment";

  if (event.type === "payment.overdue" || event.type === "payment.failed") {
    if (unpaid && order.subscriptionId) {
      await db
        .update(commerceSubscriptions)
        .set({ status: "past_due", updatedAt: now })
        .where(
          and(
            eq(commerceSubscriptions.id, order.subscriptionId),
            eq(commerceSubscriptions.status, "active"),
          ),
        );
    }
    if (unpaid) {
      await db.insert(notifications).values({
        userId: order.userId,
        organizationId: order.organizationId,
        type: "billing",
        title:
          event.type === "payment.overdue" ? "Pagamento não identificado" : "Cartão não aprovado",
        message: "Abra sua assinatura para pagar de novo e manter o acesso.",
        resourceType: "subscription",
      });
    }
    return true;
  }
  if (event.type === "payment.cancelled") {
    if (unpaid) {
      await db
        .update(commerceOrders)
        .set({ status: "cancelled", updatedAt: now })
        .where(eq(commerceOrders.id, order.id));
      await db
        .update(paymentIntents)
        .set({ status: "cancelled", updatedAt: now })
        .where(eq(paymentIntents.id, intent.id));
    }
    return true;
  }
  if (event.type === "payment.chargeback") {
    const payment = await db.query.payments.findFirst({
      where: and(eq(payments.paymentIntentId, intent.id), eq(payments.status, "confirmed")),
    });
    if (payment) {
      const open = await db.query.paymentDisputes.findFirst({
        where: eq(paymentDisputes.paymentId, payment.id),
      });
      if (!open) {
        await db.insert(paymentDisputes).values({
          paymentId: payment.id,
          organizationId: payment.organizationId,
          disputeType: "chargeback",
          status: "open",
          providerKey: payment.providerKey,
          externalDisputeId: event.externalPaymentId ?? null,
          amountCents: payment.amountCents,
          reason: "Contestação aberta pelo titular do cartão",
        });
      }
    }
    await revokeOrder(db, order.id, "disputed");
    return true;
  }
  return false;
}
