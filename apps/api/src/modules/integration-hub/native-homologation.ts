import { randomUUID } from "node:crypto";
import { processImportedDocument, type ImportedDocument } from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import { hubConnectors } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { eq, inArray } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import {
  actorId,
  ensureHubCatalog,
  openSecret,
  requireHubManager,
  sealSecret,
  type HubActor,
  type HubContext,
} from "./context.js";
import type { HomologationReport } from "./public-homologation.js";

/**
 * Prova dos módulos próprios. Fontes públicas (DJEN, INPI, Datajud): consulta real.
 * Importação de documentos: grava, relê, interpreta e apaga um PDF de modelo no
 * armazenamento real. O modelo é fictício; não existe conexão com o sistema de origem.
 */

/** Pasta só dos modelos de teste (o armazenamento exige segmentos UUID). */
export const SAMPLE_FOLDER = "00000000-0000-4000-8000-000000000001";

type Cell = [x: number, text: string];

/** PDF mínimo com células posicionadas, como nos extratos oficiais. */
export function samplePdf(rows: Cell[][]): Buffer {
  const literal = (text: string) => text.replace(/[\\()]/g, "\\$&");
  const stream = rows
    .flatMap((row, index) =>
      row.map(([x, text]) => `BT /F1 8 Tf ${x} ${800 - index * 14} Td (${literal(text)}) Tj ET`),
    )
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const at = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const start = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

const amount = (doc: ImportedDocument, label: string) =>
  doc.highlights.find((item) => item.label === label)?.amountCents;

const DOCUMENT_SAMPLES: Record<
  string,
  { rows: Cell[][]; check: (doc: ImportedDocument) => boolean }
> = {
  cnis: {
    rows: [
      [[40, "CNIS - Cadastro Nacional de Informações Sociais"]],
      [
        [40, "NIT: 123.45678.90-0"],
        [200, "CPF: 529.982.247-25"],
      ],
      [
        [40, "Seq."],
        [70, "NIT"],
        [230, "Origem do Vínculo"],
        [380, "Tipo Filiado"],
      ],
      [
        [40, "1"],
        [70, "123.45678.90-0"],
        [140, "11.222.333/0001-81"],
        [230, "EMPRESA MODELO LTDA"],
        [380, "Empregado"],
        [480, "01/02/2010"],
        [530, "31/12/2015"],
      ],
      [
        [40, "Competência"],
        [100, "Remuneração"],
      ],
      [
        [40, "02/2010"],
        [100, "1.234,56"],
        [230, "03/2010"],
        [290, "1.300,00"],
      ],
    ],
    check: (doc) =>
      doc.employment[0]?.employer === "EMPRESA MODELO LTDA" &&
      doc.employment[0].earnings[1]?.remunerationCents === 130_000,
  },
  registrato: {
    rows: [
      [[40, "Banco Central do Brasil - Registrato"]],
      [[40, "Relatório de Empréstimos e Financiamentos (SCR)"]],
      [[40, "Data-base: 11/2026"]],
      [
        [40, "Em dia"],
        [300, "R$ 1.500,00"],
      ],
      [
        [40, "Limite de crédito"],
        [300, "R$ 3.000,00"],
      ],
    ],
    check: (doc) =>
      amount(doc, "Dívida em dia") === 150_000 && amount(doc, "Limite de crédito") === 300_000,
  },
  pje_calc: {
    rows: [
      [[40, "PJe-Calc - Planilha de Cálculo"]],
      [[40, "Data Liquidação: 30/11/2026"]],
      [
        [40, "Bruto Devido ao Reclamante"],
        [450, "12.345,67"],
      ],
      [
        [40, "Líquido Devido ao Reclamante"],
        [450, "10.000,00"],
      ],
    ],
    check: (doc) => amount(doc, "Líquido devido") === 1_000_000,
  },
  calculo_juridico: {
    rows: [
      [[40, "Cálculo Jurídico - Relatório do benefício"]],
      [[40, "Correção monetária e juros de mora aplicados"]],
      [
        [40, "Renda Mensal Inicial (RMI)"],
        [450, "R$ 2.345,67"],
      ],
      [
        [40, "Total de atrasados"],
        [450, "R$ 45.678,90"],
      ],
    ],
    check: (doc) => amount(doc, "Renda mensal inicial (RMI)") === 234_567,
  },
};

async function proveDocument(ctx: HubContext, key: string): Promise<string> {
  const storage = ctx.deps.storage;
  if (!storage) throw new AppError("NOT_CONFIGURED", "O armazenamento não está configurado.");
  const sample = DOCUMENT_SAMPLES[key]!;
  const pdf = samplePdf(sample.rows);
  const path = `${SAMPLE_FOLDER}/${randomUUID()}`;
  await storage.putObject({
    key: path,
    body: pdf,
    contentType: "application/pdf",
    contentLength: pdf.length,
  });
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of (await storage.getObject(path)).stream) {
      chunks.push(Buffer.from(chunk as Uint8Array));
    }
    const doc = await processImportedDocument({
      data: Buffer.concat(chunks),
      mimeType: "application/pdf",
      connectorKey: key,
    });
    // O resultado real é guardado cifrado: prova também a chave de criptografia.
    const reopened = await openSecret<ImportedDocument>(ctx, await sealSecret(ctx, doc));
    if (!reopened.matchesSource || !sample.check(reopened)) {
      throw new AppError("EXTERNAL_SERVICE_ERROR", "O documento de modelo não foi lido certo.");
    }
  } finally {
    await storage.deleteObject(path);
  }
  return "PDF de modelo gravado, relido, interpretado e apagado. Sem conexão com o sistema de origem.";
}

export async function homologateNativeConnectors(
  ctx: HubContext,
  account: HubActor,
  meta: RequestMeta,
  /** Rotina diária: só repete o que não está no ar. */
  onlyPending = false,
): Promise<{ items: HomologationReport[] }> {
  requireHubManager(account);
  if (!ctx.liveCalls) {
    throw new AppError("NOT_CONFIGURED", "As chamadas externas estão desligadas na plataforma.");
  }
  await ensureHubCatalog(ctx.db);
  const proofs: Record<string, () => Promise<string>> = {
    ...ctx.nativeProbes,
    ...Object.fromEntries(
      Object.keys(DOCUMENT_SAMPLES).map((key) => [key, () => proveDocument(ctx, key)]),
    ),
  };
  const rows = await ctx.db.query.hubConnectors.findMany({
    where: inArray(hubConnectors.key, Object.keys(proofs)),
  });
  const items = await Promise.all(
    rows
      .filter(
        (row) => row.status !== "unavailable" && !(onlyPending && row.status === "operational"),
      )
      .map(async (row): Promise<HomologationReport> => {
        const base = { key: row.key, name: row.name };
        const outcome = await proofs[row.key]!().then(
          (detail) => ({ ok: true, detail }),
          (error: unknown) => ({
            ok: false,
            detail: error instanceof Error ? error.message.slice(0, 300) : "Falha no teste.",
          }),
        );
        const now = new Date();
        // Reprovou agora: deixa de aparecer como disponível, mesmo que já tenha passado antes.
        const status = outcome.ok ? ("operational" as const) : ("structured" as const);
        await ctx.db
          .update(hubConnectors)
          .set({
            status,
            statusNotes: outcome.detail,
            updatedAt: now,
            homologatedAt: outcome.ok ? now : null,
            homologatedByUserId: outcome.ok ? actorId(account) : null,
          })
          .where(eq(hubConnectors.id, row.id));
        await recordAudit(ctx.db, {
          actorUserId: actorId(account),
          organizationId: null,
          action: "integration_hub.native_homologation",
          resourceType: "hub_connector",
          resourceId: row.id,
          source: "api",
          requestId: meta.requestId,
          ip: meta.ip,
          after: { connector: row.key, from: row.status, to: status, detail: outcome.detail },
        });
        return { ...base, result: outcome.ok ? "activated" : "failed", detail: outcome.detail };
      }),
  );
  return { items: items.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) };
}
