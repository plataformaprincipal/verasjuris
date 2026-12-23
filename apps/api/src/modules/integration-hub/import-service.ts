import { processImportedDocument, type ImportedDocument } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  crmClients,
  documentPages,
  documents,
  hubConnectors,
  hubImports,
  judicialProcesses,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { bindDocument, getDocumentDownloadStream } from "../documents/service.js";
import {
  loadConnectorForOrganization,
  openSecret,
  sealSecret,
  type HubContext,
} from "./context.js";

const MAX_BYTES = 15 * 1024 * 1024;

type DocumentKind = NonNullable<typeof documents.$inferInsert.documentKind>;
const DOCUMENT_KIND: Record<string, DocumentKind> = {
  decisao: "decision",
  calculo_judicial: "report",
  cnis: "report",
  registrato: "report",
  certidao_fiscal: "administrative",
  certidao_protesto: "administrative",
};

/**
 * Procura o processo ou cliente citado no documento. Só vincula quando há um único
 * candidato e o documento ainda está solto na organização; na dúvida, apenas sugere.
 */
async function linkDocument(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  documentId: string,
  result: ImportedDocument,
  meta: RequestMeta,
) {
  const has = (permission: Parameters<typeof requireOrganizationPermission>[2]) => {
    try {
      requireOrganizationPermission(account, organizationId, permission);
      return true;
    } catch {
      return false;
    }
  };
  const { processNumbers, cpfs, cnpjs } = result.fields;
  const processes =
    processNumbers.length > 0 && has("judicial_process.read")
      ? await ctx.db
          .select({ id: judicialProcesses.id, label: judicialProcesses.cnjNumber })
          .from(judicialProcesses)
          .where(
            and(
              eq(judicialProcesses.organizationId, organizationId),
              inArray(judicialProcesses.cnjNumberNormalized, processNumbers),
            ),
          )
          .limit(5)
      : [];
  const clients =
    cpfs.length + cnpjs.length > 0 && has("crm.read")
      ? await ctx.db
          .select({
            id: crmClients.id,
            fullName: crmClients.fullName,
            legalName: crmClients.legalName,
          })
          .from(crmClients)
          .where(
            and(
              eq(crmClients.organizationId, organizationId),
              or(
                inArray(crmClients.cpfNormalized, cpfs.length > 0 ? cpfs : [""]),
                inArray(crmClients.cnpjNormalized, cnpjs.length > 0 ? cnpjs : [""]),
              ),
            ),
          )
          .limit(5)
      : [];
  const candidates = [
    ...processes.map((row) => ({ type: "judicial_process" as const, ...row })),
    ...clients.map((row) => ({
      type: "client" as const,
      id: row.id,
      label: row.fullName ?? row.legalName ?? "Cliente",
    })),
  ];
  const target =
    processes.length === 1
      ? candidates[0]
      : processes.length === 0 && clients.length === 1
        ? candidates[0]
        : undefined;
  const documentKind = result.kind ? DOCUMENT_KIND[result.kind.key] : undefined;
  if (!has("document.update") || (!target && !documentKind)) return { linked: null, candidates };
  const bound = await bindDocument(
    ctx.db,
    account,
    organizationId,
    documentId,
    { owner: target ? { type: target.type, id: target.id } : null, documentKind },
    meta,
  );
  return { linked: target && bound ? target : null, candidates };
}

/** Texto do OCR feito antes para a versão atual do documento. */
async function storedOcr(ctx: HubContext, organizationId: string, documentId: string) {
  const pages = await ctx.db
    .select({ text: documentPages.text })
    .from(documentPages)
    .innerJoin(documents, eq(documents.currentVersionId, documentPages.documentVersionId))
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.organizationId, organizationId),
        eq(documentPages.extractionMethod, "ocr"),
      ),
    )
    .orderBy(asc(documentPages.pageNumber));
  return pages.length > 0
    ? { text: pages.map((page) => page.text).join("\n"), pageCount: pages.length }
    : null;
}

/** Lê, classifica e valida um documento já enviado ao VerasJuris. Processamento local, sem custo. */
export async function importDocument(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  connectorKey: string,
  documentId: string,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, "integration.manage");
  const connector = await loadConnectorForOrganization(ctx.db, connectorKey, organizationId);
  if (!ctx.deps.storage || !ctx.deps.malwareScanner) {
    throw new AppError("NOT_CONFIGURED", "O armazenamento de documentos não está configurado.");
  }
  const file = await getDocumentDownloadStream(ctx.db, account, organizationId, documentId, {
    storage: ctx.deps.storage,
    malwareScanner: ctx.deps.malwareScanner,
    maxUploadBytes: MAX_BYTES,
  });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of file.stream) {
    const buffer = Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > MAX_BYTES) throw new AppError("VALIDATION_ERROR", "O arquivo passa de 15 MB.");
    chunks.push(buffer);
  }
  const result = await processImportedDocument({
    data: Buffer.concat(chunks),
    mimeType: file.contentType,
    connectorKey: connector.key,
    ocr: await storedOcr(ctx, organizationId, documentId),
  });
  const link = await linkDocument(ctx, account, organizationId, documentId, result, meta);
  const values = {
    status: result.status,
    resultReference: await sealSecret(ctx, result),
    createdByUserId: account.user.id,
    updatedAt: new Date(),
  };
  const [row] = await ctx.db
    .insert(hubImports)
    .values({ organizationId, connectorId: connector.id, documentId, ...values })
    .onConflictDoUpdate({
      target: [hubImports.connectorId, hubImports.documentId],
      set: values,
      setWhere: eq(hubImports.organizationId, organizationId),
    })
    .returning();
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId,
    action: "integration_hub.document_imported",
    resourceType: "hub_import",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: {
      connector: connector.key,
      status: result.status,
      kind: result.kind?.key ?? null,
      linked: link.linked?.type ?? null,
    },
  });
  return {
    import: { id: row!.id, documentId, createdAt: row!.updatedAt.toISOString(), result, link },
  };
}

export async function listImports(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  connectorKey: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.read");
  // Dados pessoais lidos do documento seguem a permissão de baixar documentos.
  requireOrganizationPermission(account, organizationId, "document.download");
  const connector = await loadConnectorForOrganization(ctx.db, connectorKey, organizationId);
  const rows = await ctx.db
    .select({ item: hubImports, title: documents.title, level: documents.confidentialityLevel })
    .from(hubImports)
    .innerJoin(hubConnectors, eq(hubConnectors.id, hubImports.connectorId))
    .innerJoin(documents, eq(documents.id, hubImports.documentId))
    .where(
      and(eq(hubImports.organizationId, organizationId), eq(hubImports.connectorId, connector.id)),
    )
    .orderBy(desc(hubImports.updatedAt))
    .limit(20);
  return {
    items: await Promise.all(
      rows.map(async ({ item, title, level }) => ({
        id: item.id,
        documentId: item.documentId,
        title,
        createdAt: item.updatedAt.toISOString(),
        // Documento restrito: os dados extraídos aparecem só para quem acabou de importar.
        result:
          level !== "normal"
            ? null
            : await openSecret<ImportedDocument>(ctx, item.resultReference).catch(() => null),
      })),
    ),
  };
}
