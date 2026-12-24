import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  hubCertificates,
  notifications,
  organizationMembers,
  type AppDatabase,
} from "@verasjuris/database";
import { openCertificate, type SigningCertificate } from "@verasjuris/security/pdf-signing";
import { AppError } from "@verasjuris/types";
import { and, asc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { openSecret, sealSecret, type HubContext } from "./context.js";

/**
 * Cofre de certificados A1. O arquivo e a senha ficam cifrados juntos e só são abertos na
 * memória, no momento do uso. Só o dono usa, salvo quem ele autorizar.
 */
type Row = typeof hubCertificates.$inferSelect;
type Secret = { pfxBase64: string; password: string };

const DAY_MS = 86_400_000;

function serialize(row: Row, userId: string) {
  return {
    id: row.id,
    holderName: row.holderName,
    holderDocument: row.holderDocument,
    issuer: row.issuer,
    validTo: row.validTo.toISOString(),
    daysLeft: Math.floor((row.validTo.getTime() - Date.now()) / DAY_MS),
    own: row.ownerUserId === userId,
    allowedUserIds: row.ownerUserId === userId ? row.allowedUserIds : [],
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

const visibleTo = (organizationId: string, userId: string) =>
  and(
    eq(hubCertificates.organizationId, organizationId),
    or(
      eq(hubCertificates.ownerUserId, userId),
      sql`${hubCertificates.allowedUserIds} @> ${JSON.stringify([userId])}::jsonb`,
    ),
  );

/** "NOME:12345678901" → titular e documento mascarado. */
export function readHolder(subject: string): { name: string; document: string | null } {
  const [name = "", raw = ""] = subject.split(":");
  const digits = raw.replace(/\D/g, "");
  const document =
    digits.length === 11
      ? `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`
      : digits.length === 14
        ? `**.${digits.slice(2, 5)}.${digits.slice(5, 8)}/****-**`
        : null;
  return { name: name.trim().slice(0, 200) || "Titular não informado", document };
}

export async function listCertificates(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.read");
  const rows = await ctx.db.query.hubCertificates.findMany({
    where: visibleTo(organizationId, account.user.id),
    orderBy: asc(hubCertificates.validTo),
  });
  return { items: rows.map((row) => serialize(row, account.user.id)) };
}

export async function saveCertificate(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  input: Secret,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.manage");
  const { summary } = openCertificate(input.pfxBase64, input.password);
  const holder = readHolder(summary.subject);
  const values = {
    holderName: holder.name,
    holderDocument: holder.document,
    issuer: summary.issuer.slice(0, 200),
    validTo: new Date(summary.validTo),
    secretReference: await sealSecret(ctx, {
      pfxBase64: input.pfxBase64,
      password: input.password,
    } satisfies Secret),
    updatedAt: new Date(),
  };
  const [row] = await ctx.db
    .insert(hubCertificates)
    .values({
      organizationId,
      ownerUserId: account.user.id,
      serialNumber: summary.serialNumber,
      ...values,
    })
    .onConflictDoUpdate({
      target: [
        hubCertificates.organizationId,
        hubCertificates.ownerUserId,
        hubCertificates.serialNumber,
      ],
      set: values,
    })
    .returning();
  await audit(ctx, account, organizationId, "saved", row!.id, meta);
  return { certificate: serialize(row!, account.user.id) };
}

export async function shareCertificate(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  allowedUserIds: string[],
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.manage");
  await assertMembers(ctx.db, organizationId, allowedUserIds);
  const [row] = await ctx.db
    .update(hubCertificates)
    .set({ allowedUserIds, updatedAt: new Date() })
    .where(ownedBy(organizationId, account.user.id, id))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Certificado não encontrado.");
  await audit(ctx, account, organizationId, "shared", id, meta, { people: allowedUserIds.length });
  return { certificate: serialize(row, account.user.id) };
}

export async function removeCertificate(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.manage");
  const [row] = await ctx.db
    .delete(hubCertificates)
    .where(ownedBy(organizationId, account.user.id, id))
    .returning({ id: hubCertificates.id });
  if (!row) throw new AppError("NOT_FOUND", "Certificado não encontrado.");
  await audit(ctx, account, organizationId, "removed", id, meta);
  return { removed: true };
}

const ownedBy = (organizationId: string, userId: string, id: string) =>
  and(
    eq(hubCertificates.id, id),
    eq(hubCertificates.organizationId, organizationId),
    eq(hubCertificates.ownerUserId, userId),
  );

/** Abre o certificado para usar agora. Confere dono, autorização e validade. */
export async function useCertificate(
  ctx: HubContext,
  organizationId: string,
  userId: string,
  id: string,
): Promise<Secret & { certificate: SigningCertificate }> {
  const row = await ctx.db.query.hubCertificates.findFirst({
    where: and(eq(hubCertificates.id, id), visibleTo(organizationId, userId)),
  });
  if (!row) {
    throw new AppError(
      "NOT_FOUND",
      "Certificado não encontrado ou sem autorização do titular para o seu usuário.",
    );
  }
  const secret = await openSecret<Secret>(ctx, row.secretReference);
  const certificate = openCertificate(secret.pfxBase64, secret.password);
  await ctx.db
    .update(hubCertificates)
    .set({ lastUsedAt: new Date() })
    .where(eq(hubCertificates.id, id));
  return { ...secret, certificate };
}

export async function assertMembers(
  db: AppDatabase,
  organizationId: string,
  userIds: string[],
): Promise<void> {
  if (userIds.length === 0) return;
  const rows = await db
    .selectDistinct({ userId: organizationMembers.userId })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        inArray(organizationMembers.userId, userIds),
      ),
    );
  if (rows.length !== new Set(userIds).size) {
    throw new AppError("VALIDATION_ERROR", "Escolha só pessoas desta organização.");
  }
}

const NOTICES = [30, 7, 1];

/** Rotina diária: avisa o titular quando faltam 30, 7 e 1 dia. */
export async function notifyExpiringCertificates(db: AppDatabase): Promise<number> {
  const now = Date.now();
  const rows = await db.query.hubCertificates.findMany({
    where: and(
      gt(hubCertificates.validTo, new Date(now)),
      lt(hubCertificates.validTo, new Date(now + 31 * DAY_MS)),
    ),
  });
  let sent = 0;
  for (const row of rows) {
    const left = Math.ceil((row.validTo.getTime() - now) / DAY_MS);
    const notice = NOTICES.filter((days) => left <= days).at(-1);
    if (!notice || (row.expiryNoticeDays !== null && row.expiryNoticeDays <= notice)) continue;
    await db.insert(notifications).values({
      organizationId: row.organizationId,
      userId: row.ownerUserId,
      type: "integration.certificate_expiring",
      title: `Seu certificado digital vence em ${left} dia(s)`,
      message: `${row.holderName}. Renove com a certificadora e envie o novo arquivo em Minhas conexões.`,
      resourceType: "hub_certificate",
      resourceId: row.id,
    });
    await db
      .update(hubCertificates)
      .set({ expiryNoticeDays: notice })
      .where(eq(hubCertificates.id, row.id));
    sent += 1;
  }
  return sent;
}

async function audit(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  action: string,
  id: string,
  meta: RequestMeta,
  after: Record<string, unknown> = {},
) {
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId,
    action: `integration_hub.certificate_${action}`,
    resourceType: "hub_certificate",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after,
  });
}
