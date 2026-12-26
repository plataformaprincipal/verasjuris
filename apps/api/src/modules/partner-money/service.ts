/**
 * Dinheiro do marketplace. A plataforma recebe do cliente, segura até a conclusão e a administração
 * faz o repasse por fora (Pix), registrando aqui. Nenhuma transferência sai sozinha.
 */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  marketplaceCoupons,
  marketplaceDisputes,
  marketplaceEngagementEvents,
  marketplaceEngagements,
  marketplaceProposals,
  marketplaceRequests,
  marketplaceServiceCategories,
  partnerEarnings,
  partnerPayoutAccounts,
  partnerPayouts,
  paymentIntents,
  payments,
  professionalServices,
  profiles,
  refunds,
  type AppDatabase,
} from "@verasjuris/database";
import type { SecretReferenceCodec } from "@verasjuris/security";
import { AppError } from "@verasjuris/types";
import type {
  CommercialSettings,
  CouponInput,
  PartnerPayoutInput,
  PayoutAccountInput,
} from "@verasjuris/validation";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { notifyUser } from "../inbox/service.js";
import { attachMedia } from "../media/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { commercialSettings } from "../platform-admin/settings.js";
import { refundIntent, type StoreDeps } from "../store/service.js";

type DbTx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

const REACHED = ["active", "waiting_client", "waiting_provider", "delivered", "completed"];

/** CPF ou CNPJ de quem paga: informado agora, da conta ou do cadastro de cobrança. */
export async function payerDocument(
  db: AppDatabase,
  userId: string,
  _organizationId: string,
  given?: string,
): Promise<string> {
  if (given) {
    // Guarda no perfil só quando ainda não havia, para a próxima compra não perguntar de novo.
    if (given.length === 11) {
      await db
        .update(profiles)
        .set({ cpfNormalized: given })
        .where(and(eq(profiles.userId, userId), isNull(profiles.cpfNormalized)))
        .catch(() => undefined);
    }
    return given;
  }
  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.userId, userId),
    columns: { cpfNormalized: true },
  });
  if (!profile?.cpfNormalized) {
    throw new AppError("VALIDATION_ERROR", "Informe o CPF ou o CNPJ de quem vai pagar.", [
      { path: "payerDocument", message: "Obrigatório para emitir a cobrança." },
    ]);
  }
  return profile.cpfNormalized;
}

/* ─── Cupons ─── */

type Line = { professionalServiceId: string; amountCents: number };

/** Aplica o cupom nos itens. Serviço de advocacia fica de fora: desconto é vedado pela OAB. */
export async function applyCoupon(db: AppDatabase, code: string, lines: Line[]) {
  const coupon = await db.query.marketplaceCoupons.findFirst({
    where: and(eq(marketplaceCoupons.code, code), eq(marketplaceCoupons.active, true)),
  });
  if (
    !coupon ||
    (coupon.validUntil && coupon.validUntil < new Date()) ||
    (coupon.maxUses !== null && coupon.used >= coupon.maxUses)
  ) {
    throw new AppError("VALIDATION_ERROR", "Este cupom não vale mais.", [
      { path: "couponCode", message: "Confira o código." },
    ]);
  }
  const services = await db
    .select({ id: professionalServices.id, regulated: marketplaceServiceCategories.regulated })
    .from(professionalServices)
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, professionalServices.categoryId),
    )
    .where(
      inArray(
        professionalServices.id,
        lines.map((line) => line.professionalServiceId),
      ),
    );
  const open = lines.filter(
    (line) => services.find((item) => item.id === line.professionalServiceId)?.regulated === false,
  );
  const base = open.reduce((sum, line) => sum + line.amountCents, 0);
  if (!base) {
    throw new AppError("VALIDATION_ERROR", "Cupom não se aplica a serviço de advocacia.", [
      { path: "couponCode", message: "Retire o cupom para continuar." },
    ]);
  }
  if (base < coupon.minCents) {
    throw new AppError("VALIDATION_ERROR", "O valor mínimo deste cupom não foi atingido.", [
      { path: "couponCode", message: "Valor mínimo não atingido." },
    ]);
  }
  const total = Math.min(
    base - open.length,
    coupon.percent ? Math.floor((base * coupon.percent) / 100) : (coupon.amountCents ?? 0),
  );
  let left = total;
  open.forEach((line, i) => {
    const part = i === open.length - 1 ? left : Math.floor((total * line.amountCents) / base);
    line.amountCents -= part;
    left -= part;
  });
  return { code: coupon.code, discountCents: total };
}

export async function useCoupon(tx: DbTx, code: string): Promise<void> {
  const [row] = await tx
    .update(marketplaceCoupons)
    .set({ used: sql`${marketplaceCoupons.used} + 1` })
    .where(
      and(
        eq(marketplaceCoupons.code, code),
        or(
          isNull(marketplaceCoupons.maxUses),
          sql`${marketplaceCoupons.used} < ${marketplaceCoupons.maxUses}`,
        ),
      ),
    )
    .returning({ id: marketplaceCoupons.id });
  if (!row) throw new AppError("CONFLICT", "Este cupom acabou de esgotar.");
}

/* ─── Ganhos do parceiro ─── */

const DIGITAL = new Set(["modelos_digitais", "cursos_materiais"]);
const APPRAISAL = new Set(["avaliacao", "despachante"]);

/** Honorário de advogado nunca tem comissão, mesmo com a cobrança ligada. */
export function commissionBps(
  settings: Pick<
    CommercialSettings,
    | "partnerCommissionEnabled"
    | "partnerCommissionBps"
    | "digitalCommissionBps"
    | "appraisalCommissionBps"
  >,
  category: { category: string; regulated: boolean },
): number {
  if (!settings.partnerCommissionEnabled || category.regulated) return 0;
  if (DIGITAL.has(category.category)) return settings.digitalCommissionBps;
  if (APPRAISAL.has(category.category)) return settings.appraisalCommissionBps;
  return settings.partnerCommissionBps;
}

/**
 * Recalcula o ganho de uma contratação pelo que aconteceu de fato: pagamento, devolução, disputa e
 * conclusão. Pode rodar quantas vezes for preciso; ganho já repassado não muda sozinho.
 */
export async function syncEarning(db: AppDatabase, engagementId: string): Promise<void> {
  const [row] = await db
    .select({
      engagement: marketplaceEngagements,
      gross: marketplaceProposals.amountCents,
      category: marketplaceServiceCategories.key,
      regulated: marketplaceServiceCategories.regulated,
    })
    .from(marketplaceEngagements)
    .innerJoin(marketplaceProposals, eq(marketplaceProposals.id, marketplaceEngagements.proposalId))
    .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceProposals.requestId))
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, marketplaceRequests.categoryId),
    )
    .where(eq(marketplaceEngagements.id, engagementId));
  if (!row) return;
  const intent = await db.query.paymentIntents.findFirst({
    where: and(
      eq(paymentIntents.referenceType, "marketplace_engagement"),
      eq(paymentIntents.referenceId, engagementId),
    ),
  });
  const payment = intent
    ? await db.query.payments.findFirst({
        where: and(
          eq(payments.paymentIntentId, intent.id),
          inArray(payments.status, ["confirmed", "partially_refunded", "refunded", "disputed"]),
        ),
      })
    : null;
  // Pagamento combinado por fora não passa pela plataforma, então não gera repasse.
  if (!payment || payment.providerKey === "manual") return;
  const [returned, disputes, settings, existing] = await Promise.all([
    db.query.refunds.findMany({
      where: and(
        eq(refunds.paymentId, payment.id),
        inArray(refunds.status, ["confirmed", "processing"]),
      ),
    }),
    db.query.marketplaceDisputes.findMany({
      where: and(
        eq(marketplaceDisputes.engagementId, engagementId),
        inArray(marketplaceDisputes.status, [
          "open",
          "under_review",
          "waiting_client",
          "waiting_provider",
          "mediation",
        ]),
      ),
    }),
    commercialSettings(db),
    db.query.partnerEarnings.findFirst({ where: eq(partnerEarnings.engagementId, engagementId) }),
  ]);
  if (existing?.status === "paid") return;
  const gross = payment.amountCents;
  const net = Number((payment.metadata as Record<string, unknown> | null)?.netCents ?? gross);
  const feeCents = Math.max(0, gross - net);
  const refundedCents = returned.reduce((sum, item) => sum + item.amountCents, 0);
  const kept = Math.max(0, gross - refundedCents);
  // A comissão vale a do dia da venda: mudar a taxa depois não altera venda antiga.
  const commissionCents = existing
    ? Math.min(existing.commissionCents, kept)
    : Math.floor((kept * commissionBps(settings, row)) / 10_000);
  const { status: stage } = row.engagement;
  const status =
    kept === 0
      ? "refunded"
      : disputes.length || payment.status === "disputed" || stage === "disputed"
        ? "disputed"
        : stage === "completed"
          ? "available"
          : "held";
  const values = {
    paymentIntentId: intent!.id,
    partnerUserId: row.engagement.professionalProfileId,
    grossCents: gross,
    feeCents,
    commissionCents,
    refundedCents,
    netCents: Math.max(0, kept - feeCents - commissionCents),
    status,
    availableAt: status === "available" ? (existing?.availableAt ?? new Date()) : null,
    updatedAt: new Date(),
  };
  await db
    .insert(partnerEarnings)
    .values({ engagementId, ...values })
    .onConflictDoUpdate({
      target: partnerEarnings.engagementId,
      set: values,
      setWhere: ne(partnerEarnings.status, "paid"),
    });
}

/** Rotina: atualiza o que ainda não foi repassado, caso algum aviso tenha se perdido. */
export async function syncOpenEarnings(db: AppDatabase): Promise<number> {
  const rows = await db
    .select({ id: marketplaceEngagements.id })
    .from(marketplaceEngagements)
    .leftJoin(partnerEarnings, eq(partnerEarnings.engagementId, marketplaceEngagements.id))
    .where(
      and(
        inArray(marketplaceEngagements.status, [
          ...REACHED,
          "cancelled",
          "disputed",
        ] as (typeof marketplaceEngagements.$inferSelect)["status"][]),
        or(
          isNull(partnerEarnings.id),
          and(
            inArray(partnerEarnings.status, ["held", "available", "disputed"]),
            lt(partnerEarnings.updatedAt, new Date(Date.now() - 6 * 3_600_000)),
          ),
        ),
      ),
    )
    .orderBy(desc(marketplaceEngagements.updatedAt))
    .limit(200);
  for (const row of rows) await syncEarning(db, row.id);
  return rows.length;
}

const earningRows = (db: AppDatabase) =>
  db
    .select({
      earning: partnerEarnings,
      title: marketplaceRequests.title,
      partner: profiles.displayName,
    })
    .from(partnerEarnings)
    .innerJoin(marketplaceEngagements, eq(marketplaceEngagements.id, partnerEarnings.engagementId))
    .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceEngagements.requestId))
    .leftJoin(profiles, eq(profiles.userId, partnerEarnings.partnerUserId));

const earningView = (row: Awaited<ReturnType<typeof earningRows>>[number]) => ({
  id: row.earning.id,
  engagementId: row.earning.engagementId,
  partnerUserId: row.earning.partnerUserId,
  partner: row.partner ?? "Conta encerrada",
  title: row.title,
  grossCents: row.earning.grossCents,
  feeCents: row.earning.feeCents,
  commissionCents: row.earning.commissionCents,
  refundedCents: row.earning.refundedCents,
  netCents: row.earning.netCents,
  status: row.earning.status,
  availableAt: row.earning.availableAt?.toISOString() ?? null,
  createdAt: row.earning.createdAt.toISOString(),
});
const payoutView = (row: typeof partnerPayouts.$inferSelect) => ({
  id: row.id,
  partnerUserId: row.partnerUserId,
  amountCents: row.amountCents,
  method: row.method,
  reference: row.reference,
  note: row.note,
  receiptMediaId: row.receiptMediaId,
  paidAt: row.paidAt.toISOString(),
});
const totalOf = (items: Array<{ status: string; netCents: number }>, status: string) =>
  items.filter((item) => item.status === status).reduce((sum, item) => sum + item.netCents, 0);

export async function partnerSummary(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  const [rows, payouts, payoutAccount] = await Promise.all([
    earningRows(db)
      .where(eq(partnerEarnings.partnerUserId, me))
      .orderBy(desc(partnerEarnings.createdAt))
      .limit(300),
    db.query.partnerPayouts.findMany({
      where: eq(partnerPayouts.partnerUserId, me),
      orderBy: desc(partnerPayouts.paidAt),
      limit: 100,
    }),
    db.query.partnerPayoutAccounts.findFirst({ where: eq(partnerPayoutAccounts.userId, me) }),
  ]);
  const items = rows.map(earningView);
  return {
    heldCents: totalOf(items, "held"),
    availableCents: totalOf(items, "available"),
    disputedCents: totalOf(items, "disputed"),
    paidCents: payouts.reduce((sum, item) => sum + item.amountCents, 0),
    items,
    payouts: payouts.map(payoutView),
    account: payoutAccount
      ? {
          holderName: payoutAccount.holderName,
          pixKeyType: payoutAccount.pixKeyType,
          lastDigits: payoutAccount.lastDigits,
        }
      : null,
  };
}

export async function savePayoutAccount(
  db: AppDatabase,
  secrets: SecretReferenceCodec,
  account: SessionAccount,
  input: PayoutAccountInput,
  meta: RequestMeta,
) {
  const row = {
    holderName: input.holderName,
    pixKeyType: input.pixKeyType,
    secretReference: await secrets.encryptToReference(input.pixKey),
    lastDigits: input.pixKey.slice(-4),
    updatedAt: new Date(),
  };
  await db
    .insert(partnerPayoutAccounts)
    .values({ userId: account.user.id, ...row })
    .onConflictDoUpdate({ target: partnerPayoutAccounts.userId, set: row });
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "partner.payout_account_saved",
    resourceType: "partner_payout_account",
    resourceId: account.user.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { pixKeyType: input.pixKeyType },
  });
  return partnerSummary(db, account);
}

/* ─── Administração ─── */

export async function adminPartnerMoney(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.finance.read");
  const [rows, payouts, accounts] = await Promise.all([
    earningRows(db).orderBy(desc(partnerEarnings.createdAt)).limit(1_000),
    db.query.partnerPayouts.findMany({ orderBy: desc(partnerPayouts.paidAt), limit: 200 }),
    db.query.partnerPayoutAccounts.findMany(),
  ]);
  const items = rows.map(earningView);
  const names = new Map(items.map((item) => [item.partnerUserId, item.partner]));
  const people = [...new Set(items.map((item) => item.partnerUserId))].map((id) => {
    const own = items.filter((item) => item.partnerUserId === id);
    const saved = accounts.find((item) => item.userId === id);
    return {
      partnerUserId: id,
      name: names.get(id)!,
      heldCents: totalOf(own, "held"),
      availableCents: totalOf(own, "available"),
      disputedCents: totalOf(own, "disputed"),
      paidCents: totalOf(own, "paid"),
      account: saved
        ? {
            holderName: saved.holderName,
            pixKeyType: saved.pixKeyType,
            lastDigits: saved.lastDigits,
          }
        : null,
    };
  });
  const sum = (key: "grossCents" | "feeCents" | "commissionCents" | "refundedCents") =>
    items.reduce((total, item) => total + item[key], 0);
  return {
    totals: {
      grossCents: sum("grossCents"),
      feeCents: sum("feeCents"),
      commissionCents: sum("commissionCents"),
      refundedCents: sum("refundedCents"),
      heldCents: totalOf(items, "held"),
      availableCents: totalOf(items, "available"),
      disputedCents: totalOf(items, "disputed"),
      paidCents: totalOf(items, "paid"),
    },
    partners: people.sort((a, b) => b.availableCents - a.availableCents),
    items,
    payouts: payouts.map((row) => ({
      ...payoutView(row),
      partner: names.get(row.partnerUserId) ?? "Parceiro",
    })),
  };
}

/** Mostra a chave Pix para fazer o repasse. Cada abertura fica na auditoria. */
export async function revealPayoutAccount(
  db: AppDatabase,
  secrets: SecretReferenceCodec,
  account: SessionAccount,
  partnerUserId: string,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const saved = await db.query.partnerPayoutAccounts.findFirst({
    where: eq(partnerPayoutAccounts.userId, partnerUserId),
  });
  if (!saved) throw new AppError("NOT_FOUND", "O parceiro ainda não informou a chave Pix.");
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "platform.payout_account_viewed",
    resourceType: "partner_payout_account",
    resourceId: partnerUserId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  return {
    holderName: saved.holderName,
    pixKeyType: saved.pixKeyType,
    pixKey: await secrets.decryptFromReference(saved.secretReference),
  };
}

/** Registra um repasse que a administração já fez no banco. */
export async function createPayout(
  db: AppDatabase,
  account: SessionAccount,
  input: PartnerPayoutInput,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const ids = [...new Set(input.earningIds)];
  const payout = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(partnerEarnings)
      .where(inArray(partnerEarnings.id, ids))
      .for("update");
    if (
      rows.length !== ids.length ||
      rows.some((row) => row.status !== "available" || row.partnerUserId !== input.partnerUserId)
    ) {
      throw new AppError("CONFLICT", "Uma das vendas não está liberada para repasse. Recarregue.");
    }
    const amountCents = rows.reduce((sum, row) => sum + row.netCents, 0);
    if (amountCents <= 0) throw new AppError("CONFLICT", "Não há valor a repassar.");
    const [created] = await tx
      .insert(partnerPayouts)
      .values({
        partnerUserId: input.partnerUserId,
        amountCents,
        reference: input.reference,
        note: input.note ?? null,
        paidAt: new Date(`${input.paidAt}T12:00:00-03:00`),
        paidByUserId: account.user.id,
      })
      .returning();
    await tx
      .update(partnerEarnings)
      .set({ status: "paid", payoutId: created!.id, updatedAt: new Date() })
      .where(inArray(partnerEarnings.id, ids));
    return created!;
  });
  if (input.receiptMediaId) {
    await attachMedia(db, account.user.id, [input.receiptMediaId], "receipt", payout.id);
    await db
      .update(partnerPayouts)
      .set({ receiptMediaId: input.receiptMediaId })
      .where(eq(partnerPayouts.id, payout.id));
  }
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "platform.partner_payout_registered",
    resourceType: "partner_payout",
    resourceId: payout.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { partnerUserId: input.partnerUserId, amountCents: payout.amountCents, earnings: ids },
  });
  await notifyUser(db, input.partnerUserId, {
    title: "Repasse feito",
    message: "Confira o valor e o comprovante em Meus ganhos.",
    resourceType: "partner_payout",
    resourceId: payout.id,
  });
  return adminPartnerMoney(db, account);
}

/** Devolve ao cliente o valor de uma contratação, inteiro ou em parte. */
export async function refundEngagement(
  deps: StoreDeps,
  account: SessionAccount,
  engagementId: string,
  input: { amountCents?: number; reason: string },
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.finance.refund");
  const { db } = deps;
  const [engagement, intent, earning] = await Promise.all([
    db.query.marketplaceEngagements.findFirst({
      where: eq(marketplaceEngagements.id, engagementId),
    }),
    db.query.paymentIntents.findFirst({
      where: and(
        eq(paymentIntents.referenceType, "marketplace_engagement"),
        eq(paymentIntents.referenceId, engagementId),
      ),
    }),
    db.query.partnerEarnings.findFirst({ where: eq(partnerEarnings.engagementId, engagementId) }),
  ]);
  if (!engagement?.organizationId || !intent) {
    throw new AppError("NOT_FOUND", "Contratação sem cobrança pela plataforma.");
  }
  if (earning?.status === "paid") {
    throw new AppError(
      "CONFLICT",
      "O valor já foi repassado ao parceiro. Combine a devolução com ele antes de estornar no Asaas.",
    );
  }
  const refund = await refundIntent(deps, {
    paymentIntentId: intent.id,
    organizationId: engagement.organizationId,
    ...input,
    actorUserId: account.user.id,
  });
  await db
    .update(marketplaceEngagements)
    .set({
      financialStatus: refund.whole ? "refunded" : "partially_refunded",
      ...(refund.whole && engagement.status !== "completed"
        ? { status: "cancelled" as const }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(marketplaceEngagements.id, engagementId));
  await db.insert(marketplaceEngagementEvents).values({
    engagementId,
    organizationId: engagement.organizationId,
    actorUserId: account.user.id,
    eventType: "refunded",
    fromStatus: engagement.status,
    toStatus: refund.whole ? "cancelled" : engagement.status,
    reason: input.reason,
    amountCents: refund.amountCents,
  });
  await syncEarning(db, engagementId);
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: engagement.organizationId,
    action: "platform.marketplace_refunded",
    resourceType: "marketplace_engagement",
    resourceId: engagementId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { amountCents: refund.amountCents, reason: input.reason },
  });
}

export async function listCoupons(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.marketplace.moderate");
  const rows = await db.query.marketplaceCoupons.findMany({
    orderBy: [desc(marketplaceCoupons.active), asc(marketplaceCoupons.code)],
  });
  return {
    items: rows.map((row) => ({
      ...row,
      validUntil: row.validUntil?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function saveCoupon(db: AppDatabase, account: SessionAccount, input: CouponInput) {
  requirePlatformPermission(account, "platform.marketplace.moderate");
  const { validUntil, ...rest } = input;
  await db
    .insert(marketplaceCoupons)
    .values({
      ...rest,
      validUntil: validUntil ? new Date(`${validUntil}T23:59:59-03:00`) : null,
      createdByUserId: account.user.id,
    })
    .onConflictDoNothing();
  return listCoupons(db, account);
}

export async function toggleCoupon(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  active: boolean,
) {
  requirePlatformPermission(account, "platform.marketplace.moderate");
  await db.update(marketplaceCoupons).set({ active }).where(eq(marketplaceCoupons.id, id));
  return listCoupons(db, account);
}
