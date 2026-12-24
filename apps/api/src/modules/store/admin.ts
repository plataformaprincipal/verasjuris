/** Financeiro da plataforma: conferir o Asaas, abrir vendas, preços, pedidos e devoluções. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  commerceOrderItems,
  commerceOrders,
  commerceSubscriptions,
  commercialEntitlements,
  monetizationProducts,
  organizationCommercialGrants,
  organizations,
  paymentDisputes,
  paymentIntents,
  payments,
  paymentsHomologationApprovals,
  paymentWebhookEvents,
  productPrices,
  refunds,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  COMMERCIAL_VERSION,
  commercialSettingsSchema,
  type AdminProductInput,
  type CommercialSettings,
} from "@verasjuris/validation";
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import type { PaymentService } from "../finance/payment-service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { commercialSettings, writeSetting } from "../platform-admin/settings.js";
import { runDiagnostic, salesStatus } from "./sales.js";
import { activePrice, refundOrder, type StoreDeps } from "./service.js";

export type StoreAdminDeps = StoreDeps & { payments: PaymentService };

const webhookUrl = (deps: StoreDeps) => `${deps.webOrigin}/api/v1/webhooks/payments/asaas`;
const PAID = ["confirmed", "partially_refunded", "refunded"] as const;

const monthStart = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 3));
};

async function audit(
  db: AppDatabase,
  account: SessionAccount,
  action: string,
  meta: RequestMeta,
  after: Record<string, unknown>,
) {
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: null,
    action,
    resourceType: "platform_finance",
    resourceId: account.user.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after,
  });
}

export async function financeOverview(deps: StoreAdminDeps, account: SessionAccount) {
  requirePlatformPermission(account, "platform.finance.read");
  const { db } = deps;
  const since = monthStart();
  const [sales, settings, month, devolved, active, pending, disputes, failures] = await Promise.all(
    [
      salesStatus(deps),
      commercialSettings(db),
      db
        .select({
          gross: sql<string>`coalesce(sum(${payments.amountCents}), 0)`,
          net: sql<string>`coalesce(sum(coalesce((${payments.metadata} ->> 'netCents')::bigint, ${payments.amountCents})), 0)`,
          count: sql<string>`count(*)`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.providerKey, "asaas"),
            inArray(payments.status, [...PAID]),
            gte(payments.confirmedAt, since),
          ),
        ),
      db
        .select({ total: sql<string>`coalesce(sum(${refunds.amountCents}), 0)` })
        .from(refunds)
        .where(
          and(
            eq(refunds.providerKey, "asaas"),
            inArray(refunds.status, ["confirmed", "processing"]),
            gte(refunds.createdAt, since),
          ),
        ),
      db.query.commerceSubscriptions.findMany({
        where: eq(commerceSubscriptions.status, "active"),
        columns: { amountCents: true, interval: true },
      }),
      db
        .select({ count: sql<string>`count(*)` })
        .from(commerceOrders)
        .where(eq(commerceOrders.status, "pending_payment")),
      db
        .select({ count: sql<string>`count(*)` })
        .from(paymentDisputes)
        .where(inArray(paymentDisputes.status, ["open", "under_review"])),
      db
        .select({ count: sql<string>`count(*)` })
        .from(paymentWebhookEvents)
        .where(eq(paymentWebhookEvents.status, "failed")),
    ],
  );
  const gross = Number(month[0]?.gross ?? 0);
  const net = Number(month[0]?.net ?? 0);
  const refunded = Number(devolved[0]?.total ?? 0);
  return {
    sales: {
      configured: sales.configured,
      ready: sales.ready,
      approved: sales.approved,
      open: sales.open,
      diagnostic: sales.diagnostic,
      webhookUrl: webhookUrl(deps),
    },
    settings,
    month: {
      grossCents: gross,
      feesCents: gross - net,
      refundedCents: refunded,
      netCents: net - refunded,
      payments: Number(month[0]?.count ?? 0),
    },
    recurringCents: active.reduce(
      (sum, item) => sum + (item.interval === "yearly" ? item.amountCents / 12 : item.amountCents),
      0,
    ),
    activeSubscriptions: active.length,
    pendingOrders: Number(pending[0]?.count ?? 0),
    openDisputes: Number(disputes[0]?.count ?? 0),
    failedEvents: Number(failures[0]?.count ?? 0),
  };
}

export async function checkAsaas(
  deps: StoreAdminDeps,
  account: SessionAccount,
  input: { connectWebhook: boolean },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  if (!deps.asaas) {
    throw new AppError(
      "CONFLICT",
      "O Asaas não está ligado. Confira na Vercel: PAYMENT_PROVIDER=asaas, ASAAS_API_KEY e PAYMENTS_LIVE=1.",
    );
  }
  if (input.connectWebhook) {
    await deps.asaas.ensureWebhook({ url: webhookUrl(deps), email: account.user.email });
    await audit(deps.db, account, "platform.asaas_webhook_connected", meta, {});
  }
  await runDiagnostic(
    { db: deps.db, asaas: deps.asaas, webhookUrl: webhookUrl(deps) },
    account.user.id,
  );
  return financeOverview(deps, account);
}

/** Rotina agendada: confere de novo antes de fechar as vendas por uma falha passageira. */
export async function scheduledFinanceCheck(deps: StoreAdminDeps) {
  if (!deps.asaas) return { diagnostic: null, recovered: 0 };
  const run = () =>
    runDiagnostic({ db: deps.db, asaas: deps.asaas, webhookUrl: webhookUrl(deps) }, null);
  let diagnostic = await run();
  if (diagnostic && !diagnostic.ok) diagnostic = await run();
  return {
    diagnostic: diagnostic?.checks.map(({ key, ok, detail }) => ({ key, ok, detail })) ?? null,
    recovered: await reconcile(deps),
  };
}

export async function setSales(
  deps: StoreAdminDeps,
  account: SessionAccount,
  input: { open: boolean },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const { db } = deps;
  const status = await salesStatus(deps);
  if (input.open && !status.ready) {
    throw new AppError(
      "CONFLICT",
      "A conferência do Asaas ainda tem pendências. Resolva os itens marcados e confira de novo.",
    );
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(paymentsHomologationApprovals)
      .set({ supersededAt: now, updatedAt: now })
      .where(isNull(paymentsHomologationApprovals.supersededAt));
    await tx.insert(paymentsHomologationApprovals).values({
      decision: input.open ? "approved" : "revoked",
      reason: input.open ? "Vendas abertas pelo Admin" : "Vendas fechadas pelo Admin",
      approverUserId: account.user.id,
      checklistSnapshot: (status.diagnostic ?? {}) as Record<string, unknown>,
      validFrom: now,
      ...(input.open ? {} : { supersededAt: now }),
    });
  });
  await audit(db, account, input.open ? "platform.sales_opened" : "platform.sales_closed", meta, {
    environment: deps.asaas?.environment ?? null,
  });
  return financeOverview(deps, account);
}

export async function saveCommercialSettings(
  deps: StoreAdminDeps,
  account: SessionAccount,
  input: CommercialSettings,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const value = commercialSettingsSchema.parse(input);
  await writeSetting(deps.db, "commercial", value, account.user.id);
  await audit(deps.db, account, "platform.commercial_settings_saved", meta, value);
  return financeOverview(deps, account);
}

export async function listProducts(deps: StoreAdminDeps, account: SessionAccount) {
  requirePlatformPermission(account, "platform.commercial.read");
  const rows = await deps.db.query.monetizationProducts.findMany({
    where: eq(monetizationProducts.commercialVersion, COMMERCIAL_VERSION),
    with: { prices: true, commercialEntitlements: true },
    orderBy: [asc(monetizationProducts.commercialType), asc(monetizationProducts.name)],
  });
  const settings = await commercialSettings(deps.db);
  return {
    items: rows.map((row) => {
      const monthly = activePrice(row, "monthly");
      const price = monthly ?? activePrice(row, "one_time");
      return {
        sku: row.key,
        name: row.name,
        type: row.commercialType ?? "",
        description: row.description ?? "",
        active: row.active,
        status: row.homologationStatus,
        proposal: row.metadataJson.requiresProposal === true,
        monthlyCents: monthly,
        yearlyCents: activePrice(row, "yearly"),
        oneTimeCents: activePrice(row, "one_time"),
        creditsGranted: (row.metadataJson.creditsGranted as number | null) ?? null,
        limits: Object.fromEntries(
          row.commercialEntitlements
            .filter((item) => item.active && item.limitValue !== null)
            .map((item) => [item.featureKey, item.limitValue]),
        ),
        pixNetCents: price ? price - settings.pixFeeCents : null,
        cardNetCents: price
          ? price - Math.round((price * settings.cardFeeBps) / 10_000) - settings.cardFeeFixedCents
          : null,
      };
    }),
  };
}

/** Preço novo vale para compras novas. Quem já assina continua no preço contratado. */
export async function saveProduct(
  deps: StoreAdminDeps,
  account: SessionAccount,
  sku: string,
  input: AdminProductInput,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const { db } = deps;
  await db.transaction(async (tx) => {
    const row = await tx.query.monetizationProducts.findFirst({
      where: eq(monetizationProducts.key, sku),
      with: { prices: true },
    });
    if (!row) throw new AppError("NOT_FOUND", "Produto não encontrado.");
    const now = new Date();
    let version = row.prices.reduce((max, price) => Math.max(max, price.version), 0);
    for (const [interval, amountCents] of [
      ["monthly", input.monthlyCents],
      ["yearly", input.yearlyCents],
      ["one_time", input.oneTimeCents],
    ] as const) {
      if (amountCents === undefined || amountCents === activePrice(row, interval)) continue;
      await tx
        .update(productPrices)
        .set({ active: false, validTo: now })
        .where(
          and(
            eq(productPrices.productId, row.id),
            eq(productPrices.interval, interval),
            eq(productPrices.active, true),
          ),
        );
      version += 1;
      await tx
        .insert(productPrices)
        .values({ productId: row.id, amountCents, currency: "BRL", interval, version });
    }
    await tx
      .update(monetizationProducts)
      .set({
        ...(input.description ? { description: input.description } : {}),
        ...(input.active === undefined ? {} : { active: input.active }),
        metadataJson: {
          ...row.metadataJson,
          ...(input.creditsGranted ? { creditsGranted: input.creditsGranted } : {}),
          editedByAdmin: true,
        },
        updatedAt: now,
      })
      .where(eq(monetizationProducts.id, row.id));
    for (const [featureKey, limitValue] of Object.entries(input.limits ?? {})) {
      await tx
        .update(commercialEntitlements)
        .set({ limitValue, updatedAt: now })
        .where(
          and(
            eq(commercialEntitlements.skuCode, sku),
            eq(commercialEntitlements.featureKey, featureKey),
          ),
        );
    }
  });
  await audit(db, account, "platform.product_saved", meta, { sku, ...input });
  return listProducts(deps, account);
}

export async function listOrders(
  deps: StoreAdminDeps,
  account: SessionAccount,
  query: { status?: string; since?: Date; limit: number },
) {
  requirePlatformPermission(account, "platform.finance.read");
  const { db } = deps;
  const rows = await db
    .select({
      order: commerceOrders,
      organization: organizations.name,
      email: users.email,
      method: paymentIntents.paymentMethod,
      externalId: paymentIntents.externalIntentId,
      metadata: paymentIntents.metadata,
      paymentId: payments.id,
      netCents: sql<string | null>`${payments.metadata} ->> 'netCents'`,
    })
    .from(commerceOrders)
    .innerJoin(organizations, eq(organizations.id, commerceOrders.organizationId))
    .innerJoin(users, eq(users.id, commerceOrders.userId))
    .leftJoin(paymentIntents, eq(paymentIntents.id, commerceOrders.paymentIntentId))
    .leftJoin(
      payments,
      and(eq(payments.paymentIntentId, paymentIntents.id), inArray(payments.status, [...PAID])),
    )
    .where(
      and(
        ...(query.status ? [eq(commerceOrders.status, query.status)] : []),
        ...(query.since ? [gte(commerceOrders.createdAt, query.since)] : []),
      ),
    )
    .orderBy(desc(commerceOrders.createdAt))
    .limit(query.limit);
  if (rows.length === 0) return { items: [] };
  const ids = rows.map((row) => row.order.id);
  const paymentIds = rows.flatMap((row) => (row.paymentId ? [row.paymentId] : []));
  const [items, back] = await Promise.all([
    db.query.commerceOrderItems.findMany({ where: inArray(commerceOrderItems.orderId, ids) }),
    paymentIds.length
      ? db.query.refunds.findMany({ where: inArray(refunds.paymentId, paymentIds) })
      : [],
  ]);
  return {
    items: rows.map((row) => ({
      id: row.order.id,
      createdAt: row.order.createdAt.toISOString(),
      paidAt: row.order.fulfilledAt?.toISOString() ?? null,
      organization: row.organization,
      email: row.email,
      title: items
        .filter((item) => item.orderId === row.order.id)
        .map((item) => String(item.metadataJson.name ?? item.skuCode))
        .join(", "),
      status: row.order.status,
      method: row.method,
      totalCents: row.order.totalCents,
      netCents: row.netCents ? Number(row.netCents) : null,
      refundedCents: back
        .filter(
          (item) =>
            item.paymentId === row.paymentId && ["confirmed", "processing"].includes(item.status),
        )
        .reduce((sum, item) => sum + item.amountCents, 0),
      externalId: row.externalId,
      receiptUrl: (row.metadata as Record<string, string> | null)?.invoiceUrl ?? null,
      renewal: row.order.metadataJson.renewal === true,
    })),
  };
}

export async function adminRefund(
  deps: StoreAdminDeps,
  account: SessionAccount,
  orderId: string,
  input: { amountCents?: number; reason: string },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.finance.refund");
  const order = await deps.db.query.commerceOrders.findFirst({
    where: eq(commerceOrders.id, orderId),
  });
  if (!order) throw new AppError("NOT_FOUND", "Pedido não encontrado.");
  await refundOrder(deps, order, { ...input, actorUserId: account.user.id }, meta);
  return listOrders(deps, account, { limit: 100 });
}

/** Procura no Asaas pagamentos cujo aviso não chegou. */
export async function reconcile(deps: StoreAdminDeps): Promise<number> {
  const { db, asaas } = deps;
  if (!asaas) return 0;
  const waiting = await db.query.paymentIntents.findMany({
    where: and(
      eq(paymentIntents.providerKey, "asaas"),
      inArray(paymentIntents.status, ["requires_action", "processing", "created"]),
      lt(paymentIntents.createdAt, new Date(Date.now() - 10 * 60_000)),
      gte(paymentIntents.createdAt, new Date(Date.now() - 45 * 86_400_000)),
    ),
    orderBy: desc(paymentIntents.createdAt),
    limit: 40,
  });
  let recovered = 0;
  for (const intent of waiting) {
    if (!intent.externalIntentId || !intent.organizationId) continue;
    const found = await asaas.payment(intent.externalIntentId).catch(() => null);
    if (!found || !["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(found.status)) continue;
    await deps.payments.confirmPayment({
      paymentIntentId: intent.id,
      organizationId: intent.organizationId,
      amountCents: intent.amountCents,
      currency: intent.currency,
      providerKey: "asaas",
      externalPaymentId: intent.externalIntentId,
      creditReceivable: Boolean(intent.invoiceId),
      metadata: found.netCents ? { netCents: found.netCents } : undefined,
    });
    recovered += 1;
  }
  return recovered;
}

export async function reconcileNow(
  deps: StoreAdminDeps,
  account: SessionAccount,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const recovered = await reconcile(deps);
  await audit(deps.db, account, "platform.finance_reconciled", meta, { recovered });
  return { recovered, overview: await financeOverview(deps, account) };
}

const CSV_HEADER =
  "data;pago_em;cliente;email;item;status;forma;bruto;taxa;devolvido;liquido;id_asaas";
const csvCell = (value: string) =>
  // Aspas e prefixo evitam que a planilha execute texto como fórmula.
  `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;

export async function exportOrders(deps: StoreAdminDeps, account: SessionAccount, since: Date) {
  const { items } = await listOrders(deps, account, { since, limit: 5_000 });
  const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
  const lines = items.map((item) => {
    const paid = item.paidAt !== null;
    const net = paid ? (item.netCents ?? item.totalCents) : 0;
    return [
      item.createdAt.slice(0, 10),
      item.paidAt?.slice(0, 10) ?? "",
      csvCell(item.organization),
      csvCell(item.email),
      csvCell(item.title),
      item.status,
      item.method ?? "",
      money(item.totalCents),
      money(paid ? item.totalCents - net : 0),
      money(item.refundedCents),
      money(net - item.refundedCents),
      item.externalId ?? "",
    ].join(";");
  });
  return `\uFEFF${[CSV_HEADER, ...lines].join("\r\n")}\r\n`;
}

/** Cortesia: libera um produto sem cobrança, com prazo e registro de quem liberou. */
export async function grantCourtesy(
  deps: StoreAdminDeps,
  account: SessionAccount,
  input: { organizationId: string; sku: string; days: number },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const { db } = deps;
  const [organization, features] = await Promise.all([
    db.query.organizations.findFirst({ where: eq(organizations.id, input.organizationId) }),
    db.query.commercialEntitlements.findMany({
      where: and(
        eq(commercialEntitlements.skuCode, input.sku),
        eq(commercialEntitlements.active, true),
      ),
    }),
  ]);
  if (!organization || features.length === 0) {
    throw new AppError("NOT_FOUND", "Organização ou produto não encontrado.");
  }
  const expiresAt = new Date(Date.now() + input.days * 86_400_000);
  await db.insert(organizationCommercialGrants).values(
    features.map((feature) => ({
      organizationId: input.organizationId,
      skuCode: input.sku,
      featureKey: feature.featureKey,
      limitType: feature.limitType,
      limitValue: feature.limitValue,
      status: "active",
      active: true,
      expiresAt,
    })),
  );
  await audit(db, account, "platform.courtesy_granted", meta, input);
  return { expiresAt: expiresAt.toISOString() };
}
