/** Itens sob proposta: a pessoa pede, a administração define preço e limites, a pessoa paga na loja. */
import { recordAudit } from "@verasjuris/audit";
import { policyPaymentIntent, type SessionAccount } from "@verasjuris/auth";
import {
  commerceProposals,
  monetizationProducts,
  organizations,
  platformStaff,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  INTERVAL_TEXT,
  PROPOSAL_LIMITS,
  proposalIntervalsFor,
  proposalLimitsFor,
  type RequestProposalInput,
  type SendProposalInput,
} from "@verasjuris/validation";
import { and, count, desc, eq, inArray, like, ne, or, sql } from "drizzle-orm";
import { authorize } from "../ai/shared.js";
import type { RequestMeta } from "../auth/service.js";
import { dispatchTransactionalEmail } from "../email/dispatch.js";
import { FILING_SKU } from "../filings/service.js";
import { notifyUser } from "../inbox/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import type { StoreDeps } from "./service.js";

type Proposal = typeof commerceProposals.$inferSelect;

const productNames = async (db: AppDatabase, skus: string[]) =>
  new Map(
    (skus.length
      ? await db.query.monetizationProducts.findMany({
          where: inArray(monetizationProducts.key, skus),
          columns: { key: true, name: true },
        })
      : []
    ).map((item) => [item.key, item.name]),
  );

const view = (row: Proposal, name: string) => ({
  id: row.id,
  sku: row.skuCode,
  name,
  /** Vencida sem aceite não pode mais ser paga. */
  status:
    row.status === "sent" && row.validUntil && row.validUntil < new Date() ? "expired" : row.status,
  need: row.need,
  amountCents: row.amountCents,
  interval: row.interval,
  limits: row.limits,
  conditions: row.conditions,
  validUntil: row.validUntil?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

export async function listMyProposals(db: AppDatabase, organizationId: string) {
  const rows = await db.query.commerceProposals.findMany({
    where: and(
      eq(commerceProposals.organizationId, organizationId),
      ne(commerceProposals.skuCode, FILING_SKU),
    ),
    orderBy: desc(commerceProposals.createdAt),
    limit: 20,
  });
  const names = await productNames(db, [...new Set(rows.map((row) => row.skuCode))]);
  return rows.map((row) => view(row, names.get(row.skuCode) ?? row.skuCode));
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function mail(
  deps: StoreDeps,
  input: {
    to: { id: string; email: string };
    organizationId: string | null;
    subject: string;
    text: string;
    key: string;
  },
) {
  if (!deps.email) return;
  await dispatchTransactionalEmail(deps.db, deps.email, {
    kind: "payment_update",
    to: input.to.email,
    subject: input.subject,
    text: input.text,
    recipientUserId: input.to.id,
    organizationId: input.organizationId,
    idempotencyKey: input.key,
    category: "operational",
  }).catch(() => undefined);
}

export async function requestProposal(
  deps: StoreDeps,
  account: SessionAccount,
  organizationId: string,
  input: RequestProposalInput,
  meta: RequestMeta,
) {
  authorize(account, organizationId, (m) => policyPaymentIntent(m, "finance.payment.read"));
  const { db } = deps;
  const product = await db.query.monetizationProducts.findFirst({
    where: and(
      eq(monetizationProducts.key, input.sku),
      eq(monetizationProducts.active, true),
      eq(monetizationProducts.homologationStatus, "homologated"),
    ),
  });
  if (product?.metadataJson.requiresProposal !== true || input.sku === FILING_SKU) {
    throw new AppError("CONFLICT", "Este item não é contratado por proposta.");
  }
  const [open] = await db
    .select({ value: count() })
    .from(commerceProposals)
    .where(
      and(
        eq(commerceProposals.organizationId, organizationId),
        eq(commerceProposals.status, "requested"),
      ),
    );
  if ((open?.value ?? 0) >= 5) {
    throw new AppError("RATE_LIMIT", "Você já tem 5 pedidos aguardando resposta.");
  }
  const [row] = await db
    .insert(commerceProposals)
    .values({
      organizationId,
      requestedByUserId: account.user.id,
      skuCode: input.sku,
      need: input.need,
    })
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId,
    action: "store.proposal_requested",
    resourceType: "commerce_proposal",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { sku: input.sku },
  });
  const staff = await db
    .select({ id: users.id, email: users.email })
    .from(platformStaff)
    .innerJoin(users, eq(users.id, platformStaff.userId))
    .where(
      and(
        eq(platformStaff.status, "active"),
        or(eq(platformStaff.roleKey, "SUPER_ADMIN"), like(platformStaff.roleKey, "%FINANCE%")),
      ),
    );
  for (const person of staff) {
    await notifyUser(db, person.id, {
      title: "Novo pedido de proposta",
      message: product.name,
      resourceType: "commerce_proposal",
      resourceId: row!.id,
    });
    await mail(deps, {
      to: person,
      organizationId: null,
      subject: `Pedido de proposta: ${product.name}`,
      text: `Há um pedido novo esperando preço e condições.\n\n${deps.webOrigin}/admin/propostas`,
      key: `proposal_requested:${row!.id}:${person.id}`,
    });
  }
  return { items: await listMyProposals(db, organizationId) };
}

export async function cancelProposal(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  authorize(account, organizationId, (m) => policyPaymentIntent(m, "finance.payment.read"));
  await db
    .update(commerceProposals)
    .set({ status: "cancelled", decidedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(commerceProposals.id, id),
        eq(commerceProposals.organizationId, organizationId),
        inArray(commerceProposals.status, ["requested", "sent"]),
      ),
    );
  return { items: await listMyProposals(db, organizationId) };
}

/** Proposta que a organização pode pagar agora. */
export async function payableProposal(
  db: AppDatabase,
  organizationId: string,
  id: string,
  sku: string,
) {
  const row = await db.query.commerceProposals.findFirst({
    where: and(eq(commerceProposals.id, id), eq(commerceProposals.organizationId, organizationId)),
  });
  if (
    !row ||
    row.skuCode !== sku ||
    row.status !== "sent" ||
    !row.amountCents ||
    !row.interval ||
    (row.validUntil && row.validUntil < new Date())
  ) {
    throw new AppError("CONFLICT", "Esta proposta não vale mais. Peça uma nova. Nada foi cobrado.");
  }
  return { ...row, amountCents: row.amountCents, interval: row.interval };
}

/* ─── Administração ─── */

export async function adminProposals(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.finance.read");
  const rows = await db
    .select({ proposal: commerceProposals, organization: organizations.name, email: users.email })
    .from(commerceProposals)
    .innerJoin(organizations, eq(organizations.id, commerceProposals.organizationId))
    .leftJoin(users, eq(users.id, commerceProposals.requestedByUserId))
    .where(ne(commerceProposals.skuCode, FILING_SKU))
    .orderBy(
      sql`case ${commerceProposals.status} when 'requested' then 0 when 'sent' then 1 else 2 end`,
      desc(commerceProposals.createdAt),
    )
    .limit(200);
  const names = await productNames(db, [...new Set(rows.map((row) => row.proposal.skuCode))]);
  return {
    items: rows.map((row) => ({
      ...view(row.proposal, names.get(row.proposal.skuCode) ?? row.proposal.skuCode),
      organizationId: row.proposal.organizationId,
      organization: row.organization,
      email: row.email,
    })),
  };
}

export async function answerProposal(
  deps: StoreDeps,
  account: SessionAccount,
  id: string,
  input: SendProposalInput | null,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const { db } = deps;
  const now = new Date();
  const asked = await db.query.commerceProposals.findFirst({ where: eq(commerceProposals.id, id) });
  if (!asked) throw new AppError("NOT_FOUND", "Pedido não encontrado.");
  if (input) {
    if (!proposalIntervalsFor(asked.skuCode).includes(input.interval)) {
      throw new AppError("VALIDATION_ERROR", "Esta forma de cobrança não vale para este item.");
    }
    const missing = proposalLimitsFor(asked.skuCode).filter(
      (key) => input.limits[key] === undefined,
    );
    if (missing.length) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Falta informar: ${missing.map((key) => PROPOSAL_LIMITS[key]).join(", ")}.`,
      );
    }
  }
  const [row] = await db
    .update(commerceProposals)
    .set(
      input
        ? {
            status: "sent",
            amountCents: input.amountCents,
            interval: input.interval,
            limits: input.limits,
            conditions: input.conditions,
            validUntil: new Date(now.getTime() + input.validDays * 86_400_000),
            sentAt: now,
            updatedAt: now,
          }
        : { status: "declined", decidedAt: now, updatedAt: now },
    )
    .where(
      and(eq(commerceProposals.id, id), inArray(commerceProposals.status, ["requested", "sent"])),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este pedido já foi encerrado.");
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: row.organizationId,
    action: input ? "platform.proposal_sent" : "platform.proposal_declined",
    resourceType: "commerce_proposal",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: input ? { amountCents: input.amountCents, interval: input.interval } : {},
  });
  const buyer = row.requestedByUserId
    ? await db.query.users.findFirst({ where: eq(users.id, row.requestedByUserId) })
    : null;
  if (buyer) {
    const name = (await productNames(db, [row.skuCode])).get(row.skuCode) ?? row.skuCode;
    const title = input ? "Sua proposta chegou" : "Pedido de proposta encerrado";
    await notifyUser(db, buyer.id, {
      title,
      message: name,
      resourceType: "subscription",
      resourceId: null,
    });
    await mail(deps, {
      to: buyer,
      organizationId: row.organizationId,
      subject: `${title}: ${name}`,
      text: input
        ? `Preparamos a proposta de ${name}: ${money(input.amountCents)} ${INTERVAL_TEXT[input.interval]}. Ela vale por ${input.validDays} dias.\n\nVeja as condições e contrate: ${deps.webOrigin}/app/assinatura`
        : `Não conseguimos atender ao pedido de ${name} agora. Se quiser conversar, abra um atendimento: ${deps.webOrigin}/app/atendimento`,
      key: `proposal_answer:${id}:${now.getTime()}`,
    });
  }
  return adminProposals(db, account);
}
