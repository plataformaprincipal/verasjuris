import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  assistedDeadlines,
  assistedRequests,
  documents,
  documentVersions,
  lawyerProfiles,
  notifications,
  organizationMembers,
  partnerAccounts,
  partnerCases,
  partnerProgram,
  profiles,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import type { StorageProvider } from "@verasjuris/storage";
import { AppError } from "@verasjuris/types";
import type {
  callLawyerSchema,
  fileAssistedRequestSchema,
  partnerApplicationSchema,
  partnerProgramSchema,
  reviewPartnerSchema,
} from "@verasjuris/validation";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { requireOrganizationPermission } from "../auth/routes.js";
import { requireLegalRouting } from "../marketplace/routing.js";
import type { RequestMeta } from "../auth/service.js";
import type { DocumentModuleDeps } from "../documents/service.js";
import { processDocumentUpload, type UploadedFilePayload } from "../documents/upload.js";
import { alertTeam } from "../corporate/team.js";
import { notifyUser } from "../inbox/service.js";
import { assertQuota } from "../store/quota.js";
import { registerProtocol } from "./service.js";
import { openSecret, type HubContext } from "../integration-hub/context.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";

type Partner = typeof partnerAccounts.$inferSelect;
type Case = typeof partnerCases.$inferSelect;

async function audit(
  db: AppDatabase,
  account: SessionAccount,
  action: string,
  resourceId: string,
  meta: RequestMeta,
  organizationId: string | null = null,
  after: Record<string, unknown> = {},
) {
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId,
    action: `partner.${action}`,
    resourceType: "partner",
    resourceId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after,
  });
}

/** Aviso no sino da pessoa. Quem não tem organização ativa vê ao abrir o painel. */
async function notify(db: AppDatabase, userId: string, title: string, message: string, id: string) {
  const member = await db.query.organizationMembers.findFirst({
    where: eq(organizationMembers.userId, userId),
    columns: { organizationId: true },
  });
  if (!member) return;
  await db.insert(notifications).values({
    organizationId: member.organizationId,
    userId,
    type: "partner.case",
    title,
    message,
    resourceType: "partner_case",
    resourceId: id,
  });
}

export async function getProgram(db: AppDatabase) {
  const row = await db.query.partnerProgram.findFirst();
  return {
    mode: row?.mode ?? ("off" as const),
    commissionBps: row?.commissionBps ?? 0,
    monthlyCents: row?.monthlyCents ?? 0,
    legalReviewer: row?.legalReviewer ?? null,
    legalReviewedAt: row?.legalReviewedAt?.toISOString() ?? null,
  };
}

// --------------------------------------------------------- Cliente ou escritório

/** O cliente autoriza e o resumo vai aos parceiros da área e do estado. Documentos, só no aceite. */
export async function callLawyer(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  requestId: string,
  input: z.output<typeof callLawyerSchema>,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "administrative_process.manage_requests");
  await requireLegalRouting(ctx.db);
  const request = await ctx.db.query.assistedRequests.findFirst({
    where: and(
      eq(assistedRequests.id, requestId),
      eq(assistedRequests.organizationId, organizationId),
    ),
  });
  if (!request) throw new AppError("NOT_FOUND", "Pedido não encontrado.");
  const [row] = await ctx.db
    .insert(partnerCases)
    .values({
      organizationId,
      requestId,
      clientUserId: account.user.id,
      area: input.area,
      stateCode: input.state,
      summary: input.summary,
      shareDocuments: input.shareDocuments,
      consentAt: new Date(),
      filingAuthorizedAt: input.authorizeFiling ? new Date() : null,
    })
    .onConflictDoNothing()
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este pedido já foi enviado aos advogados.");
  const partners = (
    await ctx.db.query.partnerAccounts.findMany({
      where: and(eq(partnerAccounts.status, "approved"), eq(partnerAccounts.available, true)),
    })
  ).filter((partner) => partner.userId !== account.user.id && matches(partner, row));
  for (const partner of partners) {
    await notify(
      ctx.db,
      partner.userId,
      "Novo caso para avaliar",
      `${row.area}, ${row.stateCode}. Abra o painel do parceiro para aceitar ou recusar.`,
      row.id,
    );
  }
  if (partners.length === 0) {
    await alertTeam(
      { db: ctx.db },
      {
        title: "Pedido sem advogado disponível",
        message: `${request.title}: ${input.area}, ${input.state}.`,
        path: "/admin/parceiros",
        key: `assisted:${row.id}:no_partner`,
      },
    );
  }
  await audit(ctx.db, account, "case_opened", row.id, meta, organizationId, {
    invited: partners.length,
    sharesDocuments: input.shareDocuments,
    authorizeFiling: input.authorizeFiling,
  });
  return { caseId: row.id, invited: partners.length };
}

export async function cancelCall(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  caseId: string,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "administrative_process.manage_requests");
  const [row] = await ctx.db
    .update(partnerCases)
    .set({ status: "cancelled", closedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(partnerCases.id, caseId),
        eq(partnerCases.organizationId, organizationId),
        inArray(partnerCases.status, ["open", "accepted"]),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este pedido não está mais aberto.");
  if (row.partnerUserId) {
    await notify(
      ctx.db,
      row.partnerUserId,
      "Caso encerrado pelo cliente",
      "O acesso aos documentos foi retirado.",
      row.id,
    );
  }
  await audit(ctx.db, account, "case_cancelled", row.id, meta, organizationId);
  return { cancelled: true };
}

// -------------------------------------------------------------------- Parceiro

const matches = (partner: Partner, item: Pick<Case, "area" | "stateCode">) =>
  partner.areas.includes(item.area) && partner.states.includes(item.stateCode);

const serializePartner = (row: Partner) => ({
  professionalName: row.professionalName,
  oabNumber: row.oabNumber,
  oabState: row.oabState,
  areas: row.areas,
  states: row.states,
  available: row.available,
  status: row.status,
  reviewNotes: row.reviewNotes,
});

async function requirePartner(db: AppDatabase, account: SessionAccount): Promise<Partner> {
  const row = await db.query.partnerAccounts.findFirst({
    where: eq(partnerAccounts.userId, account.user.id),
  });
  if (row?.status !== "approved") {
    throw new AppError("AUTHORIZATION_ERROR", "Seu cadastro de parceiro ainda não foi aprovado.");
  }
  return row;
}

export async function getPartnerPanel(ctx: HubContext, account: SessionAccount) {
  const partner = await ctx.db.query.partnerAccounts.findFirst({
    where: eq(partnerAccounts.userId, account.user.id),
  });
  const program = await getProgram(ctx.db);
  if (partner?.status !== "approved") {
    return {
      partner: partner ? serializePartner(partner) : null,
      billing: program.mode,
      invitations: [],
      cases: [],
      totals: { feeCents: 0, commissionCents: 0 },
    };
  }
  const [open, own] = await Promise.all([
    partner.available
      ? ctx.db.query.partnerCases.findMany({
          where: eq(partnerCases.status, "open"),
          orderBy: desc(partnerCases.createdAt),
          limit: 200,
        })
      : [],
    ctx.db
      .select({ item: partnerCases, title: assistedRequests.title, client: profiles.displayName })
      .from(partnerCases)
      .innerJoin(assistedRequests, eq(assistedRequests.id, partnerCases.requestId))
      .innerJoin(profiles, eq(profiles.userId, partnerCases.clientUserId))
      .where(eq(partnerCases.partnerUserId, account.user.id))
      .orderBy(desc(partnerCases.acceptedAt))
      .limit(200),
  ]);
  return {
    partner: serializePartner(partner),
    billing: program.mode,
    invitations: open
      .filter(
        (item) =>
          item.clientUserId !== account.user.id &&
          matches(partner, item) &&
          !item.declinedUserIds.includes(account.user.id),
      )
      // Antes do aceite, só o resumo que o cliente autorizou: sem nome, contato ou documentos.
      .map((item) => ({
        id: item.id,
        area: item.area,
        state: item.stateCode,
        summary: item.summary,
        createdAt: item.createdAt.toISOString(),
      })),
    cases: own.map(({ item, title, client }) => ({
      id: item.id,
      title,
      client,
      area: item.area,
      state: item.stateCode,
      status: item.status,
      acceptedAt: item.acceptedAt?.toISOString() ?? null,
      closedAt: item.closedAt?.toISOString() ?? null,
      feeCents: item.feeCents,
      commissionBps: item.commissionBps,
      commissionCents: item.commissionCents,
    })),
    totals: {
      feeCents: own.reduce((sum, { item }) => sum + (item.feeCents ?? 0), 0),
      commissionCents: own.reduce((sum, { item }) => sum + (item.commissionCents ?? 0), 0),
    },
  };
}

export async function applyAsPartner(
  ctx: HubContext,
  account: SessionAccount,
  input: z.output<typeof partnerApplicationSchema>,
  meta: RequestMeta,
) {
  const current = await ctx.db.query.partnerAccounts.findFirst({
    where: eq(partnerAccounts.userId, account.user.id),
  });
  if (current?.status === "suspended") {
    throw new AppError("CONFLICT", "Seu cadastro está suspenso. Fale com o suporte.");
  }
  // Mudar a identidade profissional pede nova conferência; mudar área ou estado, não.
  const sameIdentity =
    current?.oabNumber === input.oabNumber &&
    current.oabState === input.oabState &&
    current.professionalName === input.professionalName;
  const values = {
    ...input,
    status: sameIdentity && current.status === "approved" ? ("approved" as const) : "pending",
    reviewNotes: null,
    updatedAt: new Date(),
  } as const;
  const [row] = await ctx.db
    .insert(partnerAccounts)
    .values({ userId: account.user.id, ...values })
    .onConflictDoUpdate({ target: partnerAccounts.userId, set: values })
    .returning();
  await audit(ctx.db, account, "application_saved", account.user.id, meta, null, {
    status: row!.status,
  });
  return { partner: serializePartner(row!) };
}

export async function acceptCase(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  const partner = await requirePartner(ctx.db, account);
  const offered = await ctx.db.query.partnerCases.findFirst({ where: eq(partnerCases.id, id) });
  if (!offered || offered.clientUserId === account.user.id || !matches(partner, offered)) {
    throw new AppError("NOT_FOUND", "Caso não encontrado.");
  }
  const program = await getProgram(ctx.db);
  const [row] = await ctx.db
    .update(partnerCases)
    .set({
      status: "accepted",
      partnerUserId: account.user.id,
      acceptedAt: new Date(),
      commissionBps: program.mode === "commission" ? program.commissionBps : 0,
      updatedAt: new Date(),
    })
    .where(and(eq(partnerCases.id, id), eq(partnerCases.status, "open")))
    .returning();
  if (!row) throw new AppError("CONFLICT", "Outro advogado já aceitou este caso.");
  await notify(
    ctx.db,
    row.clientUserId,
    "Um advogado aceitou o seu pedido",
    `${partner.professionalName}, OAB/${partner.oabState} ${partner.oabNumber}. Os contatos estão no pedido.`,
    row.id,
  );
  await audit(ctx.db, account, "case_accepted", row.id, meta, row.organizationId);
  return getCase(ctx, account, id);
}

export async function declineCase(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  await requirePartner(ctx.db, account);
  const [row] = await ctx.db
    .update(partnerCases)
    .set({
      declinedUserIds: sql`${partnerCases.declinedUserIds} || ${JSON.stringify([account.user.id])}::jsonb`,
      updatedAt: new Date(),
    })
    .where(and(eq(partnerCases.id, id), eq(partnerCases.status, "open")))
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este caso não está mais aberto.");
  await audit(ctx.db, account, "case_declined", row.id, meta, row.organizationId);
  return { declined: true };
}

/** Só quem aceitou, e só enquanto o caso estiver com a pessoa. */
async function requireOwnCase(db: AppDatabase, account: SessionAccount, id: string) {
  await requirePartner(db, account);
  const row = await db.query.partnerCases.findFirst({
    where: and(
      eq(partnerCases.id, id),
      eq(partnerCases.partnerUserId, account.user.id),
      eq(partnerCases.status, "accepted"),
    ),
  });
  if (!row) throw new AppError("NOT_FOUND", "Caso não encontrado.");
  return row;
}

async function sharedDocuments(db: AppDatabase, item: Case) {
  if (!item.shareDocuments) return [];
  const request = await db.query.assistedRequests.findFirst({
    where: eq(assistedRequests.id, item.requestId),
  });
  const ids = [
    ...(request?.documents ?? []).map((entry) => entry.documentId),
    request?.receiptDocumentId,
  ].filter((entry): entry is string => Boolean(entry));
  if (ids.length === 0) return [];
  return db.query.documents.findMany({
    where: and(inArray(documents.id, ids), eq(documents.organizationId, item.organizationId)),
    columns: { id: true, title: true, currentVersionId: true },
  });
}

export async function getCase(ctx: HubContext, account: SessionAccount, id: string) {
  const item = await requireOwnCase(ctx.db, account, id);
  const [request, client, profile, files, deadlines] = await Promise.all([
    ctx.db.query.assistedRequests.findFirst({ where: eq(assistedRequests.id, item.requestId) }),
    ctx.db.query.users.findFirst({ where: eq(users.id, item.clientUserId) }),
    ctx.db.query.profiles.findFirst({ where: eq(profiles.userId, item.clientUserId) }),
    sharedDocuments(ctx.db, item),
    ctx.db.query.assistedDeadlines.findMany({
      where: eq(assistedDeadlines.requestId, item.requestId),
      orderBy: asc(assistedDeadlines.dueOn),
    }),
  ]);
  if (!request || !client) throw new AppError("NOT_FOUND", "Caso não encontrado.");
  return {
    case: {
      id: item.id,
      title: request.title,
      guideKey: request.guideKey,
      serviceKey: request.serviceKey,
      area: item.area,
      state: item.stateCode,
      summary: item.summary,
      sharesDocuments: item.shareDocuments,
      mayFile: item.filingAuthorizedAt !== null,
      status: request.status,
      client: { name: profile?.displayName ?? client.email, email: client.email },
      protocolNumber: request.protocolNumber,
      protocolDate: request.protocolDate,
      answers:
        item.shareDocuments && request.answersReference
          ? await openSecret<Record<string, string>>(ctx, request.answersReference)
          : null,
      documents: files
        .filter((file) => file.currentVersionId)
        .map((file) => ({ id: file.id, title: file.title })),
      deadlines: deadlines.map((entry) => ({
        id: entry.id,
        label: entry.label,
        actor: entry.actor,
        dueOn: entry.dueOn,
        doneAt: entry.doneAt?.toISOString() ?? null,
      })),
    },
  };
}

/** O advogado deu entrada com a conta dele e devolve número e comprovante ao cliente. */
export async function fileCase(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  input: z.output<typeof fileAssistedRequestSchema>,
  file: UploadedFilePayload | null,
  storage: DocumentModuleDeps,
  meta: RequestMeta,
) {
  const item = await requireOwnCase(ctx.db, account, id);
  if (!item.filingAuthorizedAt) {
    throw new AppError("AUTHORIZATION_ERROR", "O cliente não autorizou dar entrada por ele.");
  }
  const request = await ctx.db.query.assistedRequests.findFirst({
    where: eq(assistedRequests.id, item.requestId),
  });
  if (!request) throw new AppError("NOT_FOUND", "Pedido não encontrado.");
  if (request.status !== "preparing") {
    throw new AppError("CONFLICT", "Este pedido já tem protocolo registrado.");
  }
  const receiptDocumentId = file
    ? await storeReceipt(
        ctx.db,
        item.organizationId,
        `Comprovante: ${request.title}`,
        file,
        storage,
      )
    : undefined;
  await registerProtocol(ctx, request, { ...input, receiptDocumentId });
  await notifyUser(ctx.db, item.clientUserId, {
    title: "Seu pedido foi protocolado",
    message: `${request.title}. Protocolo ${input.protocolNumber}.`,
    resourceType: "assisted_request",
    resourceId: request.id,
  });
  await audit(ctx.db, account, "case_filed", id, meta, item.organizationId, {
    protocolDate: input.protocolDate,
    receipt: Boolean(receiptDocumentId),
  });
  return getCase(ctx, account, id);
}

async function storeReceipt(
  db: AppDatabase,
  organizationId: string,
  title: string,
  file: UploadedFilePayload,
  deps: DocumentModuleDeps,
): Promise<string> {
  await assertQuota(db, organizationId, "storage.gb", 0);
  const documentId = randomUUID();
  const versionId = randomUUID();
  const { versionStatus, ...stored } = await processDocumentUpload({
    file,
    maxBytes: deps.maxUploadBytes,
    organizationId,
    documentId,
    versionId,
    storage: deps.storage,
    scanner: deps.malwareScanner,
  });
  const available = versionStatus === "available";
  await db.transaction(async (tx) => {
    await tx.insert(documents).values({
      id: documentId,
      organizationId,
      ownerType: "organization",
      ownerId: organizationId,
      title: title.slice(0, 200),
      status: available ? "active" : "draft",
      documentKind: "other",
      legalContext: "other",
      evidentiaryRole: "none",
      confidentialityLevel: "restricted",
      createdByMembershipId: null,
    });
    await tx.insert(documentVersions).values({
      id: versionId,
      organizationId,
      documentId,
      versionNumber: 1,
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      originalFilename: stored.originalFilename,
      safeFilename: stored.safeFilename,
      mimeTypeDeclared: stored.mimeTypeDeclared,
      mimeTypeDetected: stored.mimeTypeDetected,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      status: versionStatus,
      scanStatus: stored.scanStatus,
      scanProvider: stored.scanProvider,
      scanResult: stored.scanResult,
      uploadedByMembershipId: null,
    });
    if (available) {
      await tx
        .update(documents)
        .set({ currentVersionId: versionId, updatedAt: new Date() })
        .where(eq(documents.id, documentId));
    }
  });
  return documentId;
}

export async function openCaseDocument(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  documentId: string,
  storage: StorageProvider,
  meta: RequestMeta,
) {
  const item = await requireOwnCase(ctx.db, account, id);
  const file = (await sharedDocuments(ctx.db, item)).find((entry) => entry.id === documentId);
  const version = file?.currentVersionId
    ? await ctx.db.query.documentVersions.findFirst({
        where: and(
          eq(documentVersions.id, file.currentVersionId),
          eq(documentVersions.status, "available"),
        ),
      })
    : undefined;
  if (!version) throw new AppError("NOT_FOUND", "Documento não encontrado neste caso.");
  await audit(ctx.db, account, "document_opened", item.id, meta, item.organizationId, {
    documentId,
  });
  const object = await storage.getObject(version.storageKey);
  return {
    stream: object.stream,
    contentType: version.mimeTypeDetected || "application/octet-stream",
    filename: version.safeFilename,
  };
}

export async function closeCase(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  feeCents: number,
  meta: RequestMeta,
) {
  const item = await requireOwnCase(ctx.db, account, id);
  const [row] = await ctx.db
    .update(partnerCases)
    .set({
      status: "closed",
      closedAt: new Date(),
      feeCents,
      commissionCents: Math.round((feeCents * item.commissionBps) / 10_000),
      updatedAt: new Date(),
    })
    .where(and(eq(partnerCases.id, id), eq(partnerCases.status, "accepted")))
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este caso já foi encerrado.");
  await audit(ctx.db, account, "case_closed", id, meta, item.organizationId, {
    commissionBps: item.commissionBps,
  });
  return { closed: true, commissionCents: row.commissionCents ?? 0 };
}

// ----------------------------------------------------------------------- Admin

export async function getPartnersAdmin(ctx: HubContext, account: SessionAccount) {
  requirePlatformPermission(account, "platform.commercial.read");
  const [partners, statement, program, open] = await Promise.all([
    ctx.db
      .select({ partner: partnerAccounts, email: users.email })
      .from(partnerAccounts)
      .innerJoin(users, eq(users.id, partnerAccounts.userId))
      .orderBy(sql`${partnerAccounts.status} = 'pending' desc`, desc(partnerAccounts.updatedAt)),
    ctx.db
      .select({
        userId: partnerCases.partnerUserId,
        accepted: sql<number>`count(*)::int`,
        closed: sql<number>`(count(*) filter (where ${partnerCases.status} = 'closed'))::int`,
        feeCents: sql<number>`coalesce(sum(${partnerCases.feeCents}), 0)::int`,
        commissionCents: sql<number>`coalesce(sum(${partnerCases.commissionCents}), 0)::int`,
      })
      .from(partnerCases)
      .where(sql`${partnerCases.partnerUserId} is not null`)
      .groupBy(partnerCases.partnerUserId),
    getProgram(ctx.db),
    ctx.db.$count(partnerCases, eq(partnerCases.status, "open")),
  ]);
  const totals = new Map(statement.map((row) => [row.userId, row]));
  return {
    program,
    openCases: open,
    items: partners.map(({ partner, email }) => {
      const row = totals.get(partner.userId);
      return {
        userId: partner.userId,
        email,
        ...serializePartner(partner),
        accepted: row?.accepted ?? 0,
        closed: row?.closed ?? 0,
        feeCents: row?.feeCents ?? 0,
        commissionCents: row?.commissionCents ?? 0,
      };
    }),
  };
}

export async function reviewPartner(
  ctx: HubContext,
  account: SessionAccount,
  userId: string,
  input: z.output<typeof reviewPartnerSchema>,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.commercial.homologate");
  const status = { approve: "approved", reject: "rejected", suspend: "suspended" } as const;
  const [row] = await ctx.db
    .update(partnerAccounts)
    .set({
      status: status[input.action],
      reviewNotes: input.notes || null,
      reviewedByUserId: account.user.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(partnerAccounts.userId, userId))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Parceiro não encontrado.");
  if (input.action === "approve") {
    await ctx.db
      .update(lawyerProfiles)
      .set({ oabVerificationStatus: "verified", updatedAt: new Date() })
      .where(
        and(
          eq(lawyerProfiles.userId, userId),
          eq(lawyerProfiles.oabNumber, row.oabNumber),
          eq(lawyerProfiles.oabUf, row.oabState),
        ),
      );
    // Quem pediu para vender no marketplace começa a aparecer junto com a aprovação.
    await ctx.db
      .update(lawyerProfiles)
      .set({ marketplaceStatus: "active", updatedAt: new Date() })
      .where(
        and(
          eq(lawyerProfiles.userId, userId),
          eq(lawyerProfiles.oabVerificationStatus, "verified"),
          eq(lawyerProfiles.marketplaceStatus, "pending"),
        ),
      );
  }
  if (input.action === "suspend") {
    await ctx.db
      .update(lawyerProfiles)
      .set({ marketplaceStatus: "suspended", updatedAt: new Date() })
      .where(eq(lawyerProfiles.userId, userId));
  }
  await notify(
    ctx.db,
    userId,
    input.action === "approve" ? "Cadastro de parceiro aprovado" : "Cadastro de parceiro revisado",
    input.action === "approve"
      ? "Você já pode receber casos no painel do parceiro."
      : input.notes || "Abra o painel do parceiro.",
    userId,
  );
  await audit(ctx.db, account, `account_${input.action}`, userId, meta, null, {
    checkedAtCna: input.checkedAtCna,
  });
  return { status: row.status };
}

export async function saveProgram(
  ctx: HubContext,
  account: SessionAccount,
  input: z.output<typeof partnerProgramSchema>,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const values = {
    mode: input.mode,
    commissionBps: input.commissionBps,
    monthlyCents: input.monthlyCents,
    legalReviewer: input.legalReviewer || null,
    legalReviewedAt: input.legalReviewConfirmed ? new Date() : null,
    updatedByUserId: account.user.id,
    updatedAt: new Date(),
  };
  await ctx.db
    .insert(partnerProgram)
    .values({ id: "default", ...values })
    .onConflictDoUpdate({ target: partnerProgram.id, set: values });
  await audit(ctx.db, account, "program_saved", account.user.id, meta, null, { mode: input.mode });
  return { program: await getProgram(ctx.db) };
}
