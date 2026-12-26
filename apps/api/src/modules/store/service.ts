/**
 * Loja da plataforma: planos, módulos, adicionais e créditos.
 * O preço vem sempre do banco e o acesso só nasce com pagamento confirmado pelo Asaas.
 */
import type { AsaasCommerce, StoreCharge, StorePaymentMethod } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import { policyPaymentIntent, type SessionAccount } from "@verasjuris/auth";
import {
  aiCreditWallets,
  billingCustomers,
  commerceOrderItems,
  commerceProposals,
  commerceOrders,
  commerceSubscriptions,
  monetizationProducts,
  paymentIntents,
  payments,
  profiles,
  refunds,
  serviceJobs,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import type { EmailProvider } from "@verasjuris/email";
import { AppError } from "@verasjuris/types";
import {
  COMMERCIAL_VERSION,
  JUDGE_SKU,
  PETITION_SKU,
  STUDY_INSTITUTION_MIN,
  WITHDRAWAL_DAYS,
  isValidCnpj,
  type StoreOrderInput,
} from "@verasjuris/validation";
import { and, desc, eq, gt, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { authorize } from "../ai/shared.js";
import type { RequestMeta } from "../auth/service.js";
import { ensureCommercialCatalogSeeded } from "../commerce/catalog-sync.js";
import { dispatchTransactionalEmail } from "../email/dispatch.js";
import { commercialSettings } from "../platform-admin/settings.js";
import { addDays, revokeOrder, type fulfillOrder } from "./fulfillment.js";
import { listMyProposals, payableProposal } from "./proposals.js";
import { afterFilingPaid, filingDelivered } from "../filings/service.js";
import { coverage } from "../strategic/sources.js";
import { insightsReady } from "../study/insights.js";
import { statisticsAvailable } from "./statistics-check.js";
import { courseDiscount } from "../study/service.js";
import { planUsage } from "./quota.js";
import { salesStatus } from "./sales.js";

export type StoreDeps = {
  db: AppDatabase;
  asaas: AsaasCommerce | null;
  email: EmailProvider | null;
  webOrigin: string;
};

const SELLABLE = new Set([
  "plan",
  "addon",
  "ai_module",
  "marketplace_fee",
  "case_kit",
  "study",
  "course",
  "filing",
  "practice",
  "strategic",
  "ai_credit_pack",
  "service",
  "api_package",
  "white_label",
  "enterprise",
]);
/** Só um por organização: contratar outro troca o atual. */
const EXCLUSIVE = new Set(["plan", "api_package"]);

/** Data de hoje no fuso de Brasília, que é o que vale para vencimento. */
const brazilDate = (offsetDays = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    addDays(new Date(), offsetDays),
  );

const canBuy = (account: SessionAccount, organizationId: string) =>
  authorize(account, organizationId, (m) => policyPaymentIntent(m, "finance.payment.read"));

type Product = NonNullable<Awaited<ReturnType<typeof loadProducts>>[number]>;

export async function loadProducts(db: AppDatabase, sku?: string) {
  await ensureCommercialCatalogSeeded(db);
  const rows = await db.query.monetizationProducts.findMany({
    where: and(
      eq(monetizationProducts.commercialVersion, COMMERCIAL_VERSION),
      eq(monetizationProducts.active, true),
      eq(monetizationProducts.public, true),
      ...(sku ? [eq(monetizationProducts.key, sku)] : []),
    ),
    with: { prices: true, commercialEntitlements: true },
  });
  const [statistics, insights, judges] = await Promise.all([
    statisticsAvailable(db),
    insightsReady(db),
    coverage(db).then((known) => Object.values(known).some((item) => item.ok)),
  ]);
  if (statistics && insights && judges) return rows;
  // Só vende o que tem conteúdo de verdade por trás agora.
  return rows.map((row) =>
    (!statistics && row.key === "AI_JURIMETRIA") ||
    (!judges && [JUDGE_SKU, PETITION_SKU].includes(row.key)) ||
    (!insights && row.commercialType === "study")
      ? { ...row, homologationStatus: "partial" as const }
      : row,
  );
}

export const activePrice = (product: Pick<Product, "prices">, interval: string) =>
  product.prices
    .filter((price) => price.active && price.interval === interval)
    .sort((a, b) => b.version - a.version)[0]?.amountCents ?? null;

function productView(product: Product, open: boolean) {
  const meta = product.metadataJson;
  const homologated = product.homologationStatus === "homologated";
  const free = activePrice(product, "monthly") === 0 && meta.requiresProposal !== true;
  return {
    sku: product.key,
    name: product.name,
    description: product.description ?? "",
    type: product.commercialType ?? "",
    target: product.planTarget,
    monthlyCents: activePrice(product, "monthly"),
    yearlyCents: activePrice(product, "yearly"),
    oneTimeCents: activePrice(product, "one_time"),
    credits: typeof meta.creditsGranted === "number" ? meta.creditsGranted : null,
    proposal: meta.requiresProposal === true,
    sortOrder: typeof meta.sortOrder === "number" ? meta.sortOrder : 999,
    limits: product.commercialEntitlements
      .filter((item) => item.active)
      .map((item) => ({ key: item.featureKey, type: item.limitType, value: item.limitValue })),
    free,
    available: homologated && !free && meta.requiresProposal !== true,
    canBuy: open && homologated && !free && meta.requiresProposal !== true,
  };
}

export async function publicStore(deps: Pick<StoreDeps, "db" | "asaas">) {
  const [products, sales, settings] = await Promise.all([
    loadProducts(deps.db),
    salesStatus(deps),
    commercialSettings(deps.db),
  ]);
  return {
    open: sales.open,
    refundPolicy: settings.refundPolicy,
    withdrawalDays: WITHDRAWAL_DAYS,
    maxInstallments: settings.maxInstallments,
    minInstallmentCents: settings.minInstallmentCents,
    boletoEnabled: settings.boletoEnabled,
    products: products
      .filter((item) => SELLABLE.has(item.commercialType ?? ""))
      .map((item) => productView(item, sales.open))
      .sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

function orderView(
  order: typeof commerceOrders.$inferSelect,
  items: (typeof commerceOrderItems.$inferSelect)[],
  intent: typeof paymentIntents.$inferSelect | null | undefined,
) {
  const meta = (intent?.metadata ?? {}) as Record<string, string | undefined>;
  const waiting = order.status === "pending_payment";
  return {
    id: order.id,
    title: items.map((item) => String(item.metadataJson.name ?? item.skuCode)).join(", "),
    status: order.status,
    totalCents: order.totalCents,
    paymentMethod: intent?.paymentMethod ?? null,
    renewal: order.metadataJson.renewal === true,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.fulfilledAt?.toISOString() ?? null,
    refundedAt: order.refundedAt?.toISOString() ?? null,
    pixCode: waiting ? (meta.pixCode ?? null) : null,
    pixImage: waiting ? (meta.pixImage ?? null) : null,
    /** Pagar enquanto espera; depois, é o comprovante emitido pelo Asaas. */
    invoiceUrl: meta.invoiceUrl ?? null,
    canWithdraw: canWithdraw(order),
  };
}

const canWithdraw = (order: typeof commerceOrders.$inferSelect) =>
  order.status === "paid" &&
  order.metadataJson.renewal !== true &&
  order.fulfilledAt !== null &&
  addDays(order.fulfilledAt, WITHDRAWAL_DAYS) > new Date();

async function orderRows(db: AppDatabase, rows: (typeof commerceOrders.$inferSelect)[]) {
  if (rows.length === 0) return [];
  const [items, intents] = await Promise.all([
    db.query.commerceOrderItems.findMany({
      where: inArray(
        commerceOrderItems.orderId,
        rows.map((row) => row.id),
      ),
    }),
    db.query.paymentIntents.findMany({
      where: and(
        eq(paymentIntents.referenceType, "commerce_order"),
        inArray(
          paymentIntents.referenceId,
          rows.map((row) => row.id),
        ),
      ),
    }),
  ]);
  return rows.map((row) =>
    orderView(
      row,
      items.filter((item) => item.orderId === row.id),
      intents.find((item) => item.referenceId === row.id),
    ),
  );
}

/** Assinaturas que ainda dão acesso, inclusive as canceladas com período pago. */
const liveSubscriptions = (db: AppDatabase, organizationId: string) =>
  db.query.commerceSubscriptions.findMany({
    where: and(
      eq(commerceSubscriptions.organizationId, organizationId),
      isNotNull(commerceSubscriptions.currentPeriodEnd),
      or(
        inArray(commerceSubscriptions.status, ["active", "past_due"]),
        gt(commerceSubscriptions.currentPeriodEnd, new Date()),
      ),
    ),
    orderBy: desc(commerceSubscriptions.createdAt),
  });

export async function myStore(deps: StoreDeps, account: SessionAccount, organizationId: string) {
  canBuy(account, organizationId);
  const [store, user, customer, live, orders, wallet, names, usage, proposals] = await Promise.all([
    publicStore(deps),
    deps.db.query.profiles.findFirst({
      where: eq(profiles.userId, account.user.id),
      columns: { cpfNormalized: true },
    }),
    deps.db.query.billingCustomers.findFirst({
      where: eq(billingCustomers.organizationId, organizationId),
    }),
    liveSubscriptions(deps.db, organizationId),
    deps.db.query.commerceOrders.findMany({
      where: eq(commerceOrders.organizationId, organizationId),
      orderBy: desc(commerceOrders.createdAt),
      limit: 50,
    }),
    deps.db.query.aiCreditWallets.findFirst({
      where: eq(aiCreditWallets.organizationId, organizationId),
    }),
    loadProducts(deps.db),
    planUsage(deps.db, organizationId),
    listMyProposals(deps.db, organizationId),
  ]);
  const nameOf = new Map(names.map((item) => [item.key, item.name]));
  return {
    ...store,
    payer: {
      name: customer?.name ?? account.user.displayName,
      documentLast4: customer?.documentLast4 ?? user?.cpfNormalized?.slice(-4) ?? null,
    },
    subscriptions: live.map((item) => ({
      id: item.id,
      sku: item.skuCode,
      name: nameOf.get(item.skuCode) ?? item.skuCode,
      type: item.commercialType,
      quantity: item.quantity,
      interval: item.interval,
      amountCents: item.amountCents,
      paymentMethod: item.paymentMethod,
      status: item.status,
      periodEnd: item.currentPeriodEnd?.toISOString() ?? null,
      cancelAtPeriodEnd: item.cancelAtPeriodEnd,
    })),
    usage,
    proposals,
    creditBalance: wallet?.balanceCredits ?? 0,
    orders: await orderRows(deps.db, orders),
  };
}

/** Quanto do plano atual ainda não foi usado, convertido em dias do plano novo. */
export function bonusDays(
  current: { amountCents: number; interval: string; currentPeriodEnd: Date | null } | null,
  next: { amountCents: number; interval: string },
  now = new Date(),
): number {
  if (!current?.currentPeriodEnd || next.amountCents <= 0) return 0;
  const left = (current.currentPeriodEnd.getTime() - now.getTime()) / 86_400_000;
  if (left <= 0) return 0;
  const days = (interval: string) => ({ yearly: 365, quarterly: 91 })[interval] ?? 30;
  const value = (left * current.amountCents) / days(current.interval);
  return Math.min(730, Math.floor(value / (next.amountCents / days(next.interval))));
}

async function ensureCustomer(
  deps: StoreDeps,
  asaas: AsaasCommerce,
  account: SessionAccount,
  organizationId: string,
  input: StoreOrderInput,
): Promise<string> {
  const { db } = deps;
  const saved = await db.query.billingCustomers.findFirst({
    where: eq(billingCustomers.organizationId, organizationId),
  });
  let document = input.payerDocument;
  if (!document) {
    if (saved) return saved.externalCustomerId;
    const user = await db.query.profiles.findFirst({
      where: eq(profiles.userId, account.user.id),
      columns: { cpfNormalized: true },
    });
    document = user?.cpfNormalized ?? "";
  }
  if (!document) {
    throw new AppError("VALIDATION_ERROR", "Informe o CPF ou o CNPJ de quem vai pagar.", [
      { path: "payerDocument", message: "Obrigatório para emitir a cobrança." },
    ]);
  }
  const externalCustomerId = await asaas.ensureCustomer({
    name: input.payerName,
    email: account.user.email,
    cpfCnpj: document,
    reference: organizationId,
  });
  const row = {
    externalCustomerId,
    name: input.payerName,
    documentKind: isValidCnpj(document) ? "cnpj" : "cpf",
    documentLast4: document.slice(-4),
    updatedAt: new Date(),
  };
  await db
    .insert(billingCustomers)
    .values({ organizationId, ...row })
    .onConflictDoUpdate({ target: billingCustomers.organizationId, set: row });
  return externalCustomerId;
}

export async function createOrder(
  deps: StoreDeps,
  account: SessionAccount,
  organizationId: string,
  input: StoreOrderInput,
  meta: RequestMeta,
) {
  canBuy(account, organizationId);
  const { db } = deps;
  const repeated = await db.query.commerceOrders.findFirst({
    where: and(
      eq(commerceOrders.organizationId, organizationId),
      eq(commerceOrders.idempotencyKey, input.idempotencyKey),
    ),
  });
  if (repeated) return (await orderRows(db, [repeated]))[0]!;

  const sales = await salesStatus(deps);
  if (!sales.open || !deps.asaas) {
    throw new AppError(
      "CONFLICT",
      "As vendas ainda não foram abertas. Nada foi cobrado. Use o plano gratuito por enquanto.",
    );
  }
  const asaas = deps.asaas;
  const settings = await commercialSettings(db);
  const [product] = await loadProducts(db, input.sku);
  const view = product ? productView(product, true) : null;
  const proposal = input.proposalId
    ? await payableProposal(db, organizationId, input.proposalId, input.sku)
    : null;
  if (!product || !view || (view.proposal ? !proposal : !view.canBuy)) {
    throw new AppError("CONFLICT", "Este item não está à venda no momento. Nada foi cobrado.");
  }
  const type = product.commercialType ?? "";
  const recurring = input.interval !== "one_time";
  if (proposal && proposal.interval !== input.interval) {
    throw new AppError("VALIDATION_ERROR", "O período não é o da proposta.");
  }
  const unit = proposal ? proposal.amountCents : activePrice(product, input.interval);
  if (!unit) throw new AppError("VALIDATION_ERROR", "Este item não tem preço para o período.");
  const countable =
    !proposal &&
    (["addon", "ai_credit_pack"].includes(type) ||
      ["SRV_TREINAMENTO", "STUDY_ENT_AREA", "STUDY_INSTITUICAO"].includes(input.sku));
  const quantity = countable ? input.quantity : 1;
  if (input.sku === "STUDY_INSTITUICAO" && quantity < STUDY_INSTITUTION_MIN) {
    throw new AppError("VALIDATION_ERROR", `O mínimo é ${STUDY_INSTITUTION_MIN} alunos.`);
  }
  if (input.sku !== "STUDY_INSTITUICAO" && quantity > 50) {
    throw new AppError("VALIDATION_ERROR", "O máximo é 50 por compra.");
  }
  const discountBps =
    type === "course" ? await courseDiscount(db, organizationId, account.user.id, input.sku) : 0;
  const totalCents = Math.round((unit * quantity * (10_000 - discountBps)) / 10_000);
  if (input.paymentMethod === "boleto" && !settings.boletoEnabled) {
    throw new AppError("VALIDATION_ERROR", "Escolha Pix ou cartão.");
  }
  if (
    input.installments > 1 &&
    (recurring ||
      input.paymentMethod !== "credit_card" ||
      input.installments > settings.maxInstallments ||
      totalCents / input.installments < settings.minInstallmentCents)
  ) {
    throw new AppError("VALIDATION_ERROR", "Parcelamento indisponível para esta compra.");
  }

  const live = recurring ? await liveSubscriptions(db, organizationId) : [];
  const current =
    live.find((item) =>
      EXCLUSIVE.has(type) ? item.commercialType === type : item.skuCode === input.sku,
    ) ?? null;
  if (current && !EXCLUSIVE.has(type) && !current.cancelAtPeriodEnd && !proposal) {
    throw new AppError("CONFLICT", "Este item já está ativo na sua assinatura.");
  }
  if (
    current &&
    current.skuCode === input.sku &&
    current.interval === input.interval &&
    !current.cancelAtPeriodEnd &&
    current.status === "active" &&
    !proposal
  ) {
    throw new AppError("CONFLICT", "Você já assina este plano.");
  }

  const title = proposal && type === "filing" ? proposal.need : product.name;
  const customerId = await ensureCustomer(deps, asaas, account, organizationId, input);
  const { order, intent, subscription } = await db.transaction(async (tx) => {
    const [subscription] = recurring
      ? await tx
          .insert(commerceSubscriptions)
          .values({
            organizationId,
            userId: account.user.id,
            skuCode: input.sku,
            commercialType: type,
            quantity,
            interval: input.interval,
            amountCents: totalCents,
            paymentMethod: input.paymentMethod,
            bonusDays: bonusDays(current, { amountCents: totalCents, interval: input.interval }),
            replacesSubscriptionId: current?.id ?? null,
          })
          .returning()
      : [];
    const [order] = await tx
      .insert(commerceOrders)
      .values({
        organizationId,
        userId: account.user.id,
        subscriptionId: subscription?.id ?? null,
        totalCents,
        idempotencyKey: input.idempotencyKey,
        commercialVersion: COMMERCIAL_VERSION,
        metadataJson: {
          interval: input.interval,
          termsAcceptedAt: new Date().toISOString(),
          refundPolicy: settings.refundPolicy,
        },
      })
      .returning();
    await tx.insert(commerceOrderItems).values({
      orderId: order!.id,
      organizationId,
      skuCode: input.sku,
      productId: product.id,
      commercialType: type,
      quantity,
      unitAmountCents: unit,
      lineTotalCents: totalCents,
      creditsGranted: view.credits,
      metadataJson: {
        name: title,
        interval: input.interval,
        // Limites combinados: seguem com a assinatura em cada renovação.
        ...(proposal ? { proposalId: proposal.id, limits: proposal.limits } : {}),
      },
    });
    const [intent] = await tx
      .insert(paymentIntents)
      .values({
        organizationId,
        payerType: "organization",
        payerId: organizationId,
        referenceType: "commerce_order",
        referenceId: order!.id,
        amountCents: totalCents,
        currency: "BRL",
        paymentMethod: input.paymentMethod,
        status: "created",
        providerKey: "asaas",
        idempotencyKey: `store:${input.idempotencyKey}`,
        metadata: {},
      })
      .returning();
    await tx
      .update(commerceOrders)
      .set({ paymentIntentId: intent!.id })
      .where(eq(commerceOrders.id, order!.id));
    return { order: order!, intent: intent!, subscription: subscription ?? null };
  });

  const request = {
    customerId,
    method: input.paymentMethod as StorePaymentMethod,
    amountCents: totalCents,
    description: `VerasJuris: ${title}${quantity > 1 ? ` (${quantity})` : ""}`,
    reference: `order:${order.id}`,
  };
  try {
    let charge: StoreCharge | null;
    if (subscription) {
      const created = await asaas.subscribe({
        ...request,
        interval: input.interval as "monthly" | "quarterly" | "yearly",
        nextDueDate: brazilDate(1),
      });
      await db
        .update(commerceSubscriptions)
        .set({ externalSubscriptionId: created.subscriptionId, updatedAt: new Date() })
        .where(eq(commerceSubscriptions.id, subscription.id));
      charge = created.charge;
    } else {
      charge = await asaas.charge({
        ...request,
        installments: input.installments,
        dueDate: brazilDate(1),
      });
    }
    if (charge) await saveCharge(db, intent.id, charge);
  } catch (error) {
    const now = new Date();
    await db
      .update(commerceOrders)
      .set({ status: "failed", updatedAt: now })
      .where(and(eq(commerceOrders.id, order.id), ne(commerceOrders.status, "paid")));
    await db
      .update(paymentIntents)
      .set({ status: "failed", updatedAt: now })
      .where(eq(paymentIntents.id, intent.id));
    throw error;
  }
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId,
    action: "store.order_created",
    resourceType: "commerce_order",
    resourceId: order.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { sku: input.sku, totalCents, method: input.paymentMethod, termsAccepted: true },
  });
  return getOrder(deps, account, organizationId, order.id);
}

async function saveCharge(db: AppDatabase, intentId: string, charge: StoreCharge): Promise<void> {
  await db
    .update(paymentIntents)
    .set({
      externalIntentId: charge.paymentId,
      status: "requires_action",
      metadata: {
        invoiceUrl: charge.invoiceUrl,
        pixCode: charge.pixCode,
        pixImage: charge.pixImage,
        installmentId: charge.installmentId,
      },
      updatedAt: new Date(),
    })
    .where(and(eq(paymentIntents.id, intentId), ne(paymentIntents.status, "confirmed")));
}

async function loadOrder(db: AppDatabase, organizationId: string, id: string) {
  const order = await db.query.commerceOrders.findFirst({
    where: and(eq(commerceOrders.id, id), eq(commerceOrders.organizationId, organizationId)),
  });
  if (!order) throw new AppError("NOT_FOUND", "Pedido não encontrado.");
  return order;
}

export async function getOrder(
  deps: StoreDeps,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  canBuy(account, organizationId);
  const order = await loadOrder(deps.db, organizationId, id);
  // A cobrança da assinatura às vezes sai segundos depois: busca de novo quando a tela pergunta.
  if (order.status === "pending_payment" && deps.asaas && order.paymentIntentId) {
    const intent = await deps.db.query.paymentIntents.findFirst({
      where: eq(paymentIntents.id, order.paymentIntentId),
    });
    const details = (intent?.metadata ?? {}) as Record<string, unknown>;
    if (intent && !details.invoiceUrl && order.subscriptionId) {
      const subscription = await deps.db.query.commerceSubscriptions.findFirst({
        where: eq(commerceSubscriptions.id, order.subscriptionId),
      });
      if (subscription?.externalSubscriptionId && order.metadataJson.renewal !== true) {
        const charge = await deps.asaas
          .firstCharge(
            subscription.externalSubscriptionId,
            subscription.paymentMethod as StorePaymentMethod,
          )
          .catch(() => null);
        if (charge) await saveCharge(deps.db, intent.id, charge);
      }
    }
  }
  return (await orderRows(deps.db, [order]))[0]!;
}

/** Sem nova cobrança; o acesso segue até o fim do período pago. */
export async function cancelSubscription(
  deps: StoreDeps,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  canBuy(account, organizationId);
  const subscription = await deps.db.query.commerceSubscriptions.findFirst({
    where: and(
      eq(commerceSubscriptions.id, id),
      eq(commerceSubscriptions.organizationId, organizationId),
    ),
  });
  if (!subscription) throw new AppError("NOT_FOUND", "Assinatura não encontrada.");
  if (!subscription.cancelAtPeriodEnd && subscription.status !== "cancelled") {
    if (subscription.externalSubscriptionId) {
      if (!deps.asaas) {
        throw new AppError("CONFLICT", "O Asaas não está ligado. Fale com o atendimento.");
      }
      await deps.asaas.cancelSubscription(subscription.externalSubscriptionId);
    }
    const now = new Date();
    await deps.db
      .update(commerceSubscriptions)
      .set({ cancelAtPeriodEnd: true, status: "cancelled", cancelledAt: now, updatedAt: now })
      .where(eq(commerceSubscriptions.id, id));
    await recordAudit(deps.db, {
      actorUserId: account.user.id,
      organizationId,
      action: "store.subscription_cancelled",
      resourceType: "commerce_subscription",
      resourceId: id,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
      after: { accessUntil: subscription.currentPeriodEnd?.toISOString() ?? null },
    });
  }
  return myStore(deps, account, organizationId);
}

async function proposalIds(db: AppDatabase, orderId: string): Promise<string[]> {
  const items = await db.query.commerceOrderItems.findMany({
    where: eq(commerceOrderItems.orderId, orderId),
  });
  return items.flatMap((item) =>
    typeof item.metadataJson.proposalId === "string" ? [item.metadataJson.proposalId] : [],
  );
}

/** Desistência em 7 dias (CDC, art. 49): devolve tudo e encerra o acesso. */
export async function withdrawOrder(
  deps: StoreDeps,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  canBuy(account, organizationId);
  const order = await loadOrder(deps.db, organizationId, id);
  if (!canWithdraw(order)) {
    throw new AppError(
      "CONFLICT",
      `O prazo de ${WITHDRAWAL_DAYS} dias para desistir desta compra já passou. Fale com o atendimento.`,
    );
  }
  const delivered = await deps.db.query.serviceJobs.findFirst({
    where: and(
      eq(serviceJobs.orderId, order.id),
      inArray(serviceJobs.status, ["delivered", "accepted"]),
    ),
  });
  if (delivered || (await filingDelivered(deps.db, await proposalIds(deps.db, order.id)))) {
    throw new AppError(
      "CONFLICT",
      "Este serviço já foi entregue. Fale com o atendimento para resolver o que faltou.",
    );
  }
  await refundOrder(
    deps,
    order,
    { reason: "Desistência em 7 dias", actorUserId: account.user.id },
    meta,
  );
  return myStore(deps, account, organizationId);
}

/** Devolve pelo Asaas. Total encerra o acesso; parcial mantém. */
/** Devolve no Asaas o dinheiro de uma cobrança paga, inteiro ou em parte. */
export async function refundIntent(
  deps: StoreDeps,
  input: {
    paymentIntentId: string | null;
    organizationId: string;
    amountCents?: number;
    reason: string;
    actorUserId: string;
  },
): Promise<{ amountCents: number; whole: boolean }> {
  const { db, asaas } = deps;
  if (!asaas) throw new AppError("CONFLICT", "O Asaas não está ligado. Nada foi devolvido.");
  const payment = input.paymentIntentId
    ? await db.query.payments.findFirst({
        where: and(
          eq(payments.paymentIntentId, input.paymentIntentId),
          inArray(payments.status, ["confirmed", "partially_refunded"]),
        ),
      })
    : null;
  if (!payment?.externalPaymentId) {
    throw new AppError("CONFLICT", "Este pedido não tem pagamento confirmado para devolver.");
  }
  const intent = await db.query.paymentIntents.findFirst({
    where: eq(paymentIntents.id, payment.paymentIntentId),
  });
  // Reserva antes de chamar o Asaas, para dois cliques não devolverem duas vezes.
  const refund = await db.transaction(async (tx) => {
    await tx.select().from(payments).where(eq(payments.id, payment.id)).for("update");
    const previous = await tx.query.refunds.findMany({ where: eq(refunds.paymentId, payment.id) });
    const used = previous
      .filter((item) => ["confirmed", "processing"].includes(item.status))
      .reduce((sum, item) => sum + item.amountCents, 0);
    const amountCents = input.amountCents ?? payment.amountCents - used;
    if (amountCents <= 0 || used + amountCents > payment.amountCents) {
      throw new AppError("CONFLICT", "O valor passa do que ainda pode ser devolvido.");
    }
    const [row] = await tx
      .insert(refunds)
      .values({
        paymentId: payment.id,
        organizationId: input.organizationId,
        amountCents,
        currency: "BRL",
        refundType: amountCents === payment.amountCents ? "full" : "partial",
        status: "processing",
        providerKey: "asaas",
        reason: input.reason,
        requestedByUserId: input.actorUserId,
      })
      .returning();
    return { ...row!, whole: used + amountCents === payment.amountCents };
  });
  const installmentId = (intent?.metadata as Record<string, unknown> | null)?.installmentId;
  if (!refund.whole && typeof installmentId === "string") {
    await db.delete(refunds).where(eq(refunds.id, refund.id));
    throw new AppError("VALIDATION_ERROR", "Compra parcelada só pode ser devolvida por inteiro.");
  }
  try {
    await asaas.refund({
      paymentId: payment.externalPaymentId,
      installmentId: typeof installmentId === "string" ? installmentId : null,
      ...(refund.whole && refund.amountCents === payment.amountCents
        ? {}
        : { amountCents: refund.amountCents }),
    });
  } catch (error) {
    await db
      .update(refunds)
      .set({ status: "failed", failedAt: new Date(), updatedAt: new Date() })
      .where(eq(refunds.id, refund.id));
    throw error;
  }
  return { amountCents: refund.amountCents, whole: refund.whole };
}

export async function refundOrder(
  deps: StoreDeps,
  order: typeof commerceOrders.$inferSelect,
  input: { amountCents?: number; reason: string; actorUserId: string },
  meta: RequestMeta,
): Promise<void> {
  const { db, asaas } = deps;
  const refund = await refundIntent(deps, {
    ...input,
    paymentIntentId: order.paymentIntentId,
    organizationId: order.organizationId,
  });
  await recordAudit(db, {
    actorUserId: input.actorUserId,
    organizationId: order.organizationId,
    action: "store.refund_requested",
    resourceType: "commerce_order",
    resourceId: order.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { amountCents: refund.amountCents, reason: input.reason },
  });
  if (refund.whole) {
    if (order.subscriptionId) {
      const subscription = await db.query.commerceSubscriptions.findFirst({
        where: eq(commerceSubscriptions.id, order.subscriptionId),
      });
      if (subscription?.externalSubscriptionId) {
        await asaas?.cancelSubscription(subscription.externalSubscriptionId);
      }
    }
    await revokeOrder(db, order.id, "refunded");
  }
}

/** Depois da primeira confirmação: encerra o plano trocado, ajusta o próximo vencimento e avisa. */
export async function onOrderPaid(
  deps: StoreDeps,
  done: NonNullable<Awaited<ReturnType<typeof fulfillOrder>>>,
): Promise<void> {
  const { db, asaas } = deps;
  const { order, subscription } = done;
  await db
    .update(commerceProposals)
    .set({ status: "accepted", decidedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(commerceProposals.status, "sent"),
        inArray(
          commerceProposals.id,
          db
            .select({
              id: sql<string>`(${commerceOrderItems.metadataJson} ->> 'proposalId')::uuid`,
            })
            .from(commerceOrderItems)
            .where(eq(commerceOrderItems.orderId, order.id)),
        ),
      ),
    );
  if (asaas && subscription && order.metadataJson.renewal !== true) {
    if (subscription.replacesSubscriptionId) {
      const old = await db.query.commerceSubscriptions.findFirst({
        where: eq(commerceSubscriptions.id, subscription.replacesSubscriptionId),
      });
      if (old?.externalSubscriptionId) await asaas.cancelSubscription(old.externalSubscriptionId);
    }
    if (
      subscription.bonusDays > 0 &&
      subscription.externalSubscriptionId &&
      subscription.currentPeriodEnd
    ) {
      await asaas.moveNextDueDate(
        subscription.externalSubscriptionId,
        subscription.currentPeriodEnd.toISOString().slice(0, 10),
      );
    }
  }
  for (const id of await proposalIds(db, order.id)) await afterFilingPaid(deps, id);
  const buyer = await db.query.users.findFirst({ where: eq(users.id, order.userId) });
  if (!deps.email || !buyer) return;
  const [view] = await orderRows(db, [order]);
  const money = (order.totalCents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  await dispatchTransactionalEmail(db, deps.email, {
    kind: "payment_update",
    to: buyer.email,
    subject: "Pagamento confirmado",
    text: [
      `Recebemos ${money} referente a ${view!.title}. O acesso já está liberado.`,
      ...(subscription?.currentPeriodEnd
        ? [`Período pago até ${subscription.currentPeriodEnd.toLocaleDateString("pt-BR")}.`]
        : []),
      `Comprovante, cancelamento e histórico: ${deps.webOrigin}/app/assinatura`,
    ].join("\n\n"),
    recipientUserId: buyer.id,
    organizationId: order.organizationId,
    idempotencyKey: `store_order_paid:${order.id}`,
    category: "operational",
  }).catch(() => undefined);
}
