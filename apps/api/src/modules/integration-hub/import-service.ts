import { processImportedDocument, type ImportedDocument } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import { documents, hubConnectors, hubImports } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, desc, eq } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { getDocumentDownloadStream } from "../documents/service.js";
import {
  loadConnectorForOrganization,
  openSecret,
  sealSecret,
  type HubContext,
} from "./context.js";

const MAX_BYTES = 15 * 1024 * 1024;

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
  });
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
    after: { connector: connector.key, status: result.status, kind: result.kind?.key ?? null },
  });
  return { import: { id: row!.id, documentId, createdAt: row!.updatedAt.toISOString(), result } };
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
