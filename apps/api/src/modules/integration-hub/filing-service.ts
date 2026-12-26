import { createHash } from "node:crypto";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  auditEvents,
  documentVersions,
  documents,
  hubConnectors,
  hubFilings,
  isUniqueViolation,
  lawyerProfiles,
  users,
} from "@verasjuris/database";
import {
  isPdf,
  isPdfSigned,
  openCertificate,
  signPdf,
  type CertificateSummary,
} from "@verasjuris/security/pdf-signing";
import {
  AppError,
  FILING_OPERATIONS,
  FILING_TRACKING_OPERATION,
  INTEGRATION_FILING_STATUS_LABELS,
  type IntegrationFilingKind,
} from "@verasjuris/types";
import type {
  createFilingSchema,
  resolveFilingSchema,
  sendFilingSchema,
  trackFilingSchema,
} from "@verasjuris/validation";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { z } from "zod";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { useCertificate } from "./certificate-service.js";
import {
  loadConnectorForOrganization,
  openSecret,
  sealSecret,
  type HubContext,
} from "./context.js";
import { executeForOrganization, withoutFiles } from "./execution.js";

const INTERRUPTED_MS = 10 * 60_000;

type Row = typeof hubFilings.$inferSelect;
type Draft = z.output<typeof createFilingSchema>;
type Authorization = {
  name: string;
  oab: string;
  ip: string | null;
  signature: "a1" | "pre_signed";
  certificate: CertificateSummary | null;
};
type Tracking = {
  processNumber: string;
  movements: Array<{ at: string | null; description: string }>;
};

const requireRead = (account: SessionAccount, organizationId: string) =>
  requireOrganizationPermission(account, organizationId, "integration.read");
const requireManage = (account: SessionAccount, organizationId: string) =>
  requireOrganizationPermission(account, organizationId, "integration.manage");

function toParams(draft: Draft, lawyer: { name: string; oab: string }): Record<string, unknown> {
  const shared = {
    tipo_peticao: draft.documentTypeCode,
    descricao: draft.description,
    peticao: draft.petitionDocumentId,
    ...(draft.attachmentDocumentIds.length > 0
      ? { tipo_anexo: draft.attachmentTypeCode, anexos: draft.attachmentDocumentIds }
      : {}),
  };
  if (draft.kind === "intermediate") return { ...shared, numero: draft.processNumber };
  return {
    ...shared,
    classe: draft.classCode,
    assunto: draft.subjectCode,
    outros_assuntos: draft.extraSubjectCodes.map((codigo) => ({ codigo })),
    localidade: draft.localityCode,
    competencia: draft.competenceCode,
    sigilo: String(draft.secrecyLevel),
    justica_gratuita: String(draft.freeJustice),
    valor_causa: (draft.claimValueCents / 100).toFixed(2),
    ...(draft.relatedProcessNumber
      ? {
          processo_vinculado: draft.relatedProcessNumber,
          vinculo: draft.purpose === "recurso" ? "OR" : "DP",
        }
      : {}),
    autores: draft.plaintiffs,
    reus: draft.defendants,
    advogado_nome: lawyer.name,
    advogado_oab: lawyer.oab,
  };
}

const words = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter((word) => word.length > 2);

/** O certificado precisa ser do advogado que autoriza, e de pessoa física (e-CPF). */
function assertCertificateHolder(subject: string, lawyerName: string): void {
  const [holder = "", document = ""] = subject.split(":");
  if (document && document.replace(/\D/g, "").length !== 11) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Use o certificado e-CPF do advogado, não o da empresa.",
    );
  }
  const owner = words(holder);
  const lawyer = words(lawyerName);
  if (lawyer.length === 0 || owner[0] !== lawyer[0] || !owner.includes(lawyer.at(-1)!)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O certificado não está no nome do advogado que autoriza. Confira o nome no perfil profissional.",
    );
  }
}

/** Identifica a mesma peça para o mesmo destino, ainda que em outro rascunho. */
async function fingerprintOf(ctx: HubContext, row: Row, draft: Draft): Promise<string> {
  const [file] = await ctx.db
    .select({ sha256: documentVersions.sha256 })
    .from(documents)
    .innerJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
    .where(
      and(
        eq(documents.id, draft.petitionDocumentId),
        eq(documents.organizationId, row.organizationId),
      ),
    );
  if (!file) throw new AppError("NOT_FOUND", "A petição não tem arquivo disponível.");
  const target =
    draft.kind === "intermediate"
      ? [draft.processNumber]
      : [draft.classCode, ...[...draft.plaintiffs, ...draft.defendants].map((p) => p.nome)];
  return createHash("sha256")
    .update(JSON.stringify([row.connectorId, draft.kind, target, file.sha256]))
    .digest("hex");
}

/** Número CNJ citado no comprovante de uma distribuição nova. */
function findProcessNumber(output: Record<string, unknown> | null): string | null {
  const text = JSON.stringify(withoutFiles(output) ?? {});
  const match = /\b(\d{7})-?(\d{2})\.?(\d{4})\.?(\d)\.?(\d{2})\.?(\d{4})\b/.exec(text);
  return match ? match.slice(1).join("") : null;
}

/** Percorre a resposta do tribunal e recolhe os movimentos, do mais recente ao mais antigo. */
export function readMovements(data: unknown): Tracking["movements"] {
  const found: Tracking["movements"] = [];
  const queue: unknown[] = [data];
  while (queue.length > 0 && found.length < 500) {
    const node = queue.shift();
    if (!node || typeof node !== "object") continue;
    if (!Array.isArray(node) && "movimento" in node) {
      for (const raw of [(node as { movimento: unknown }).movimento].flat()) {
        const item = (raw ?? {}) as Record<string, unknown>;
        const local = (item.movimentoLocal ?? {}) as Record<string, unknown>;
        const national = (item.movimentoNacional ?? {}) as Record<string, unknown>;
        const complement = [national.complemento, item.complemento].flat().find(Boolean);
        const at = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(item.dataHora ?? ""));
        found.push({
          at: at ? `${at[1]}-${at[2]}-${at[3]}T${at[4]}:${at[5]}:00-03:00` : null,
          description: String(
            local.descricao ??
              complement ??
              (national.codigoNacional
                ? `Movimento CNJ ${String(national.codigoNacional)}`
                : "Movimento sem descrição"),
          ).slice(0, 500),
        });
      }
    }
    queue.push(...Object.values(node));
  }
  return found.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).slice(0, 50);
}

async function serialize(ctx: HubContext, row: Row, connectorName: string) {
  const draft = await openSecret<Draft>(ctx, row.payloadReference).catch(() => null);
  const result = row.resultReference
    ? await openSecret<Record<string, unknown>>(ctx, row.resultReference).catch(() => null)
    : null;
  const tracking = row.trackingReference
    ? await openSecret<Tracking>(ctx, row.trackingReference).catch(() => null)
    : null;
  const authorization = row.authorizationReference
    ? await openSecret<Authorization>(ctx, row.authorizationReference).catch(() => null)
    : null;
  return {
    id: row.id,
    kind: row.kind,
    purpose: draft?.purpose ?? "peticao",
    status: row.status,
    title: row.title,
    connectorName,
    processNumber:
      tracking?.processNumber ??
      (draft?.kind === "intermediate" ? draft.processNumber : findProcessNumber(result)),
    attachments: draft?.attachmentDocumentIds.length ?? 0,
    message: row.message,
    protocol: result?.protocolo ? String(result.protocolo) : null,
    protocolledAt: result?.data_operacao ? String(result.data_operacao) : null,
    hasReceipt: typeof result?.recibo === "string" && result.recibo.length > 100,
    authorization: authorization
      ? {
          name: authorization.name,
          oab: authorization.oab,
          signature: authorization.signature,
          certificate: authorization.certificate?.subject ?? null,
        }
      : null,
    authorizedAt: row.authorizedAt?.toISOString() ?? null,
    movements: tracking?.movements ?? [],
    lastTrackedAt: row.lastTrackedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function loadFiling(ctx: HubContext, organizationId: string, id: string) {
  const [found] = await ctx.db
    .select({ filing: hubFilings, key: hubConnectors.key, name: hubConnectors.name })
    .from(hubFilings)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubFilings.connectorId))
    .where(and(eq(hubFilings.id, id), eq(hubFilings.organizationId, organizationId)));
  if (!found) throw new AppError("NOT_FOUND", "Protocolo não encontrado.");
  return found;
}

async function audit(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  action: string,
  id: string,
  meta: RequestMeta,
  after: Record<string, unknown>,
) {
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId,
    action: `integration_hub.filing_${action}`,
    resourceType: "hub_filing",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after,
  });
}

export async function listFilings(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireRead(account, organizationId);
  // Envio interrompido por queda do servidor: não se afirma sucesso nem falha.
  await ctx.db
    .update(hubFilings)
    .set({
      status: "uncertain",
      message: "O envio foi interrompido. Confira no tribunal antes de repetir.",
    })
    .where(
      and(
        eq(hubFilings.organizationId, organizationId),
        eq(hubFilings.status, "sending"),
        lt(hubFilings.updatedAt, new Date(Date.now() - INTERRUPTED_MS)),
      ),
    );
  const rows = await ctx.db
    .select({ filing: hubFilings, name: hubConnectors.name })
    .from(hubFilings)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubFilings.connectorId))
    .where(eq(hubFilings.organizationId, organizationId))
    .orderBy(desc(hubFilings.createdAt))
    .limit(50);
  const lawyer = await findLawyer(ctx, account);
  return {
    /** Só advogado com OAB no perfil autoriza protocolos. */
    lawyer: lawyer ? { name: lawyer.name, oab: lawyer.oab } : null,
    items: await Promise.all(rows.map((row) => serialize(ctx, row.filing, row.name))),
  };
}

async function findLawyer(ctx: HubContext, account: SessionAccount) {
  const profile = await ctx.db.query.lawyerProfiles.findFirst({
    where: eq(lawyerProfiles.userId, account.user.id),
  });
  if (!profile?.oabNumber || !profile.oabUf) return null;
  return {
    verified: profile.oabVerificationStatus === "verified",
    name: profile.professionalName?.trim() || account.user.displayName || account.user.email,
    oab: `${profile.oabUf}${profile.oabNumber}`,
  };
}

export async function createFiling(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  input: Draft,
  meta: RequestMeta,
) {
  requireManage(account, organizationId);
  const connector = await loadConnectorForOrganization(ctx.db, input.connectorKey, organizationId);
  if (!connector.operations.some((item) => item.key === FILING_OPERATIONS[input.kind])) {
    throw new AppError("VALIDATION_ERROR", "Este sistema não aceita este tipo de protocolo.");
  }
  const [row] = await ctx.db
    .insert(hubFilings)
    .values({
      organizationId,
      connectorId: connector.id,
      kind: input.kind,
      title: input.title,
      payloadReference: await sealSecret(ctx, input),
      createdByUserId: account.user.id,
    })
    .returning();
  await audit(ctx, account, organizationId, "created", row!.id, meta, { kind: input.kind });
  return { filing: await serialize(ctx, row!, connector.name) };
}

export async function deleteDraft(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  meta: RequestMeta,
) {
  requireManage(account, organizationId);
  const [row] = await ctx.db
    .delete(hubFilings)
    .where(
      and(
        eq(hubFilings.id, id),
        eq(hubFilings.organizationId, organizationId),
        eq(hubFilings.status, "draft"),
      ),
    )
    .returning({ id: hubFilings.id });
  if (!row) throw new AppError("CONFLICT", "Só rascunhos podem ser descartados.");
  await audit(ctx, account, organizationId, "discarded", id, meta, {});
  return { deleted: true };
}

export async function sendFiling(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  input: z.output<typeof sendFilingSchema>,
  meta: RequestMeta,
) {
  requireManage(account, organizationId);
  const lawyer = await findLawyer(ctx, account);
  if (!lawyer) {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      "Só um advogado com a OAB preenchida no perfil pode autorizar o protocolo.",
    );
  }
  // Ato privativo de advogado: inscrição digitada não basta, precisa ter sido conferida.
  if (!lawyer.verified) {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      "Sua OAB ainda não foi conferida. Envie a carteira em Verificação da OAB.",
    );
  }
  const { filing, key, name } = await loadFiling(ctx, organizationId, id);
  if (!["draft", "rejected"].includes(filing.status)) {
    throw new AppError("CONFLICT", "Este protocolo já foi enviado. Confira o resultado.");
  }
  const draft = await openSecret<Draft>(ctx, filing.payloadReference);
  const certificate = input.certificateId
    ? (await useCertificate(ctx, organizationId, account.user.id, input.certificateId)).certificate
    : input.certificate
      ? openCertificate(input.certificate.pfxBase64, input.certificate.password)
      : null;
  if (certificate) assertCertificateHolder(certificate.summary.subject, lawyer.name);
  const fingerprint = await fingerprintOf(ctx, filing, draft);
  const authorization: Authorization = {
    name: lawyer.name,
    oab: lawyer.oab,
    ip: meta.ip,
    signature: certificate ? "a1" : "pre_signed",
    certificate: certificate?.summary ?? null,
  };

  // Uma tentativa por vez; uma nova tentativa após recusa recebe outra chave.
  const attempt = new Date();
  const [claimed] = await ctx.db
    .update(hubFilings)
    .set({
      status: "sending",
      fingerprint,
      message: null,
      responsibleUserId: account.user.id,
      authorizedAt: attempt,
      authorizationReference: await sealSecret(ctx, authorization),
      updatedAt: attempt,
    })
    .where(and(eq(hubFilings.id, id), inArray(hubFilings.status, ["draft", "rejected"])))
    .returning()
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
      throw new AppError(
        "CONFLICT",
        "Esta mesma petição já foi enviada para este processo. Confira a lista antes de repetir.",
      );
    });
  if (!claimed) throw new AppError("CONFLICT", "Este protocolo já está em envio.");

  let result: Awaited<ReturnType<typeof executeForOrganization>>;
  try {
    result = await executeForOrganization(
      ctx,
      account,
      organizationId,
      key,
      FILING_OPERATIONS[filing.kind],
      {
        params: toParams(draft, lawyer),
        idempotencyKey: `filing:${id}:${attempt.getTime()}`,
        // Reenvio após recusa ou conferência: a impressão digital da peça já impede duplicidade.
        confirm: {
          ...input.confirm,
          externalEffect: true,
          repeat: filing.status === "rejected",
        },
        skipCache: true,
      },
      meta,
      async (file) => {
        const bytes = Buffer.from(file.base64, "base64");
        if (!isPdf(bytes)) {
          throw new AppError("VALIDATION_ERROR", `"${file.name}" não é PDF.`);
        }
        if (certificate) {
          const signed = await signPdf(bytes, certificate, { reason: "Peticionamento eletrônico" });
          return { ...file, base64: signed.toString("base64") };
        }
        if (!isPdfSigned(bytes)) {
          throw new AppError(
            "VALIDATION_ERROR",
            `"${file.name}" não está assinado. Assine antes ou informe o certificado A1.`,
          );
        }
        return file;
      },
    );
  } catch (error) {
    // Recusado antes do envio: nada saiu do VerasJuris, volta a ser rascunho.
    await ctx.db
      .update(hubFilings)
      .set({ status: filing.status, authorizedAt: null, updatedAt: new Date() })
      .where(eq(hubFilings.id, id));
    throw error;
  }

  const status = (
    { succeeded: "protocolled", failed: "rejected", uncertain: "uncertain" } as const
  )[result.execution.status as "succeeded" | "failed" | "uncertain"];
  const [row] = await ctx.db
    .update(hubFilings)
    .set({
      status: status ?? "uncertain",
      executionId: result.execution.id,
      message: result.execution.message,
      resultReference: result.output ? await sealSecret(ctx, result.output) : null,
      updatedAt: new Date(),
    })
    .where(eq(hubFilings.id, id))
    .returning();
  await audit(ctx, account, organizationId, "sent", id, meta, {
    status: row!.status,
    oab: lawyer.oab,
    signature: authorization.signature,
  });
  return { filing: await serialize(ctx, row!, name) };
}

/** Registra o que o advogado conferiu no tribunal quando a resposta do envio se perdeu. */
export async function resolveFiling(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  input: z.output<typeof resolveFilingSchema>,
  meta: RequestMeta,
) {
  requireManage(account, organizationId);
  const lawyer = await findLawyer(ctx, account);
  if (!lawyer) {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      "Só um advogado com OAB pode registrar a conferência.",
    );
  }
  const { name } = await loadFiling(ctx, organizationId, id);
  const received = input.outcome !== "not_received";
  const manual = input.outcome === "filed_manually";
  const [row] = await ctx.db
    .update(hubFilings)
    .set({
      status: received ? "protocolled" : "rejected",
      message: manual
        ? "Protocolado pelo advogado no site do tribunal."
        : received
          ? "Protocolo informado pelo advogado após conferência no tribunal."
          : "O advogado conferiu que o tribunal não recebeu. Pode enviar de novo.",
      ...(received
        ? { resultReference: await sealSecret(ctx, { protocolo: input.protocol }) }
        : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(hubFilings.id, id),
        eq(hubFilings.organizationId, organizationId),
        manual
          ? inArray(hubFilings.status, ["draft", "rejected"])
          : eq(hubFilings.status, "uncertain"),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este protocolo não está aguardando conferência.");
  await audit(ctx, account, organizationId, "resolved", id, meta, {
    outcome: input.outcome,
    oab: lawyer.oab,
  });
  return { filing: await serialize(ctx, row, name) };
}

const HISTORY_LABELS: Record<string, string> = {
  created: "Rascunho criado",
  sent: "Envio autorizado",
  resolved: "Conferência registrada",
  tracked: "Andamento consultado",
};

/** Trilha de auditoria do protocolo: quem fez, o quê e quando. */
export async function getFilingHistory(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  requireRead(account, organizationId);
  await loadFiling(ctx, organizationId, id);
  const rows = await ctx.db
    .select({ event: auditEvents, email: users.email })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.actorUserId))
    .where(
      and(
        eq(auditEvents.organizationId, organizationId),
        eq(auditEvents.resourceType, "hub_filing"),
        eq(auditEvents.resourceId, id),
      ),
    )
    .orderBy(auditEvents.occurredAt)
    .limit(100);
  return {
    items: rows.map(({ event, email }) => {
      const action = event.action.replace("integration_hub.filing_", "");
      const status = (
        event.after as { status?: keyof typeof INTEGRATION_FILING_STATUS_LABELS } | null
      )?.status;
      return {
        id: event.id,
        at: event.occurredAt.toISOString(),
        by: email,
        label: HISTORY_LABELS[action] ?? action,
        result: status ? INTEGRATION_FILING_STATUS_LABELS[status] : null,
      };
    }),
  };
}

export async function getReceipt(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
): Promise<Buffer> {
  requireRead(account, organizationId);
  const { filing } = await loadFiling(ctx, organizationId, id);
  const result = filing.resultReference
    ? await openSecret<{ recibo?: unknown }>(ctx, filing.resultReference)
    : null;
  const receipt = typeof result?.recibo === "string" ? Buffer.from(result.recibo, "base64") : null;
  if (!receipt || !isPdf(receipt)) {
    throw new AppError("NOT_FOUND", "O tribunal não enviou recibo em PDF para este protocolo.");
  }
  return receipt;
}

/** Consulta o andamento no tribunal, só quando pedida. */
export async function trackFiling(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  id: string,
  input: z.output<typeof trackFilingSchema>,
  meta: RequestMeta,
) {
  requireManage(account, organizationId);
  const { filing, key, name } = await loadFiling(ctx, organizationId, id);
  if (filing.status !== "protocolled" && filing.status !== "uncertain") {
    throw new AppError("CONFLICT", "O acompanhamento começa depois do envio.");
  }
  const current = await serialize(ctx, filing, name);
  const processNumber = input.processNumber ?? current.processNumber;
  if (!processNumber) {
    throw new AppError("VALIDATION_ERROR", "Informe o número do processo distribuído.");
  }
  const result = await executeForOrganization(
    ctx,
    account,
    organizationId,
    key,
    FILING_TRACKING_OPERATION,
    {
      params: { numero: processNumber },
      confirm: input.confirm && { ...input.confirm, externalEffect: false, repeat: false },
      skipCache: true,
    },
    meta,
  );
  if (result.execution.status !== "succeeded") {
    throw new AppError(
      "EXTERNAL_SERVICE_ERROR",
      result.execution.message ?? "O tribunal não respondeu à consulta.",
    );
  }
  const tracking: Tracking = { processNumber, movements: readMovements(result.data) };
  const [row] = await ctx.db
    .update(hubFilings)
    .set({ trackingReference: await sealSecret(ctx, tracking), lastTrackedAt: new Date() })
    .where(eq(hubFilings.id, id))
    .returning();
  await audit(ctx, account, organizationId, "tracked", id, meta, {});
  return { filing: await serialize(ctx, row!, name) };
}

export type FilingKind = IntegrationFilingKind;
