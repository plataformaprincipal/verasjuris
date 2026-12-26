/** Arquivos de verdade: gera Word, Excel, PowerPoint, PDF e CSV; lê texto de documentos enviados. */
import { AppError } from "@verasjuris/types";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import pptxgen from "pptxgenjs";
import { z } from "zod";
import { renderDocx, renderPdf } from "../reports/render.js";

const cell = z.union([z.string().max(5_000), z.number(), z.boolean(), z.null()]);
export const fileSpecSchema = z.object({
  format: z.enum(["docx", "pdf", "xlsx", "csv", "pptx"]),
  title: z.string().trim().min(2).max(120),
  /** Texto em Markdown simples, para docx e pdf. */
  markdown: z.string().max(400_000).optional(),
  /** Relatório tem abertura e cores; peça sai limpa, pronta para assinar. */
  look: z.enum(["report", "piece"]).optional(),
  sheets: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(31),
        rows: z.array(z.array(cell).max(50)).max(5_000),
      }),
    )
    .max(10)
    .optional(),
  slides: z
    .array(
      z.object({
        title: z.string().max(200),
        bullets: z.array(z.string().max(500)).max(8).default([]),
        notes: z.string().max(3_000).optional(),
      }),
    )
    .max(40)
    .optional(),
});
export type FileSpec = z.infer<typeof fileSpecSchema>;

export const FILE_MIME = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pdf: "application/pdf",
  csv: "text/csv",
} as const;

const xml = (text: string) =>
  text
    // biome-ignore lint/suspicious/noControlCharactersInRegex: o XML do Office recusa estes sinais.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const column = (index: number): string =>
  (index >= 26 ? column(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006";

function xlsx(spec: FileSpec): Uint8Array {
  const used = new Set<string>();
  const sheets = (spec.sheets ?? []).map((sheet) => {
    let name = sheet.name.replace(/[[\]:*?/\\]/g, " ").trim() || "Planilha";
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${name.slice(0, 27)} ${n}`;
    used.add(name.toLowerCase());
    const widths = Array.from({ length: Math.max(1, ...sheet.rows.map((r) => r.length)) }, (_, i) =>
      Math.min(60, Math.max(10, ...sheet.rows.map((r) => String(r[i] ?? "").length + 2))),
    );
    const rows = sheet.rows.map((row, r) => {
      const cells = row.map((value, c) => {
        const ref = `${column(c)}${r + 1}`;
        const style = r === 0 ? ' s="1"' : "";
        if (value === null || value === "") return "";
        if (typeof value === "number") return `<c r="${ref}"${style}><v>${value}</v></c>`;
        if (typeof value === "boolean") return `<c r="${ref}" t="b"${style}><v>${+value}</v></c>`;
        // Fórmulas de cálculo comuns são aceitas; as que buscam fora do arquivo viram texto.
        if (
          /^=[A-Z0-9+\-*/(),.:;$%<>=&" ]+$/i.test(value) &&
          !/(WEBSERVICE|HYPERLINK|CMD|DDE)/i.test(value)
        ) {
          return `<c r="${ref}"${style}><f>${xml(value.slice(1))}</f></c>`;
        }
        return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
      });
      return `<row r="${r + 1}">${cells.join("")}</row>`;
    });
    return {
      name,
      body: `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.join("")}</sheetData></worksheet>`,
    };
  });
  const files: Record<string, string> = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
  };
  for (const [i, sheet] of sheets.entries()) files[`xl/worksheets/sheet${i + 1}.xml`] = sheet.body;
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])),
  );
}

async function pptx(spec: FileSpec): Promise<Uint8Array> {
  const Deck = pptxgen as unknown as { new (): import("pptxgenjs").default };
  const deck = new Deck();
  deck.layout = "LAYOUT_WIDE";
  deck.title = spec.title;
  deck.company = "VerasJuris";
  const cover = deck.addSlide();
  cover.background = { color: "0A2458" };
  cover.addText(spec.title, {
    x: 0.9,
    y: 2.4,
    w: 11.5,
    h: 2.2,
    fontSize: 40,
    bold: true,
    color: "FFFFFF",
    fontFace: "Arial",
    valign: "middle",
  });
  for (const item of spec.slides ?? []) {
    const slide = deck.addSlide();
    slide.addText(item.title, {
      x: 0.9,
      y: 0.6,
      w: 11.5,
      h: 1.2,
      fontSize: 28,
      bold: true,
      color: "0A2458",
      fontFace: "Arial",
      valign: "top",
    });
    if (item.bullets.length) {
      slide.addText(
        item.bullets.map((text) => ({
          text,
          options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
        })),
        {
          x: 0.9,
          y: 2,
          w: 11.5,
          h: 4.7,
          fontSize: 20,
          color: "1B2433",
          fontFace: "Arial",
          valign: "top",
          fit: "shrink",
        },
      );
    }
    if (item.notes) slide.addNotes(item.notes);
  }
  return new Uint8Array((await deck.write({ outputType: "nodebuffer" })) as Buffer);
}

function csv(spec: FileSpec): Uint8Array {
  const rows = spec.sheets?.[0]?.rows ?? [];
  const text = rows
    .map((row) =>
      row
        .map((value) => {
          if (typeof value === "number") return String(value).replace(".", ",");
          const raw = String(value ?? "");
          const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
          return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(";"),
    )
    .join("\r\n");
  return strToU8(`\uFEFF${text}\r\n`);
}

export async function buildFile(spec: FileSpec): Promise<Uint8Array> {
  const missing =
    spec.format === "docx" || spec.format === "pdf"
      ? !spec.markdown?.trim() && "markdown"
      : spec.format === "pptx"
        ? !spec.slides?.length && "slides"
        : !spec.sheets?.length && "sheets";
  if (missing) throw new AppError("VALIDATION_ERROR", `Falta o conteúdo do arquivo (${missing}).`);
  switch (spec.format) {
    case "docx":
      return renderDocx(spec);
    case "pdf":
      return renderPdf(spec);
    case "xlsx":
      return xlsx(spec);
    case "pptx":
      return pptx(spec);
    default:
      return csv(spec);
  }
}

const decode = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_all, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
const strip = (text: string) => decode(text.replace(/<[^>]+>/g, ""));

/** Células de uma planilha, com as colunas vazias no lugar certo. */
function sheetRows(sheet: string, shared: string[]): string[][] {
  return [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    const cells: string[] = [];
    for (const [, attributes, inner = ""] of row[1]!.matchAll(
      /<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const letters = attributes!.match(/r="([A-Z]+)/)?.[1];
      const at = letters
        ? [...letters].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1
        : cells.length;
      if (at > 200) continue;
      while (cells.length < at) cells.push("");
      const value = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "";
      cells.push(
        /t="s"/.test(attributes!)
          ? (shared[Number(value)] ?? "")
          : /t="inlineStr"/.test(attributes!)
            ? strip(inner)
            : decode(value),
      );
    }
    return cells;
  });
}

const sharedStrings = (text: string) =>
  [...text.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => strip(m[1]!));

/** Primeira planilha de um Excel, linha por linha. */
export function firstSheet(data: Uint8Array): string[][] {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (file) => {
        if (!/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(file.name)) return false;
        total += file.originalSize;
        return total <= MAX_UNZIPPED;
      },
    });
  } catch {
    throw new AppError("VALIDATION_ERROR", "O arquivo está corrompido ou protegido por senha.");
  }
  if (total > MAX_UNZIPPED) throw new AppError("VALIDATION_ERROR", "O arquivo é grande demais.");
  const read = (name: string) => (files[name] ? strFromU8(files[name]!) : "");
  return sheetRows(read("xl/worksheets/sheet1.xml"), sharedStrings(read("xl/sharedStrings.xml")));
}

const MAX_UNZIPPED = 60 * 1024 * 1024;

/** Texto de Word, Excel, PowerPoint, CSV e texto puro. PDF e imagem vão direto para a IA. */
export function extractText(data: Uint8Array, mimeType: string): string {
  if (mimeType.startsWith("text/")) return strFromU8(data).replace(/^\uFEFF/, "");
  let total = 0;
  const wanted =
    /^(word\/document|xl\/sharedStrings|xl\/workbook|xl\/worksheets\/sheet\d+|ppt\/slides\/slide\d+)\.xml$/;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (file) => {
        if (!wanted.test(file.name)) return false;
        // Um arquivo pequeno pode se expandir até derrubar o servidor.
        total += file.originalSize;
        return total <= MAX_UNZIPPED;
      },
    });
  } catch {
    throw new AppError("VALIDATION_ERROR", "O arquivo está corrompido ou protegido por senha.");
  }
  if (total > MAX_UNZIPPED) throw new AppError("VALIDATION_ERROR", "O arquivo é grande demais.");
  const read = (name: string) => (files[name] ? strFromU8(files[name]!) : "");
  if (mimeType === FILE_MIME.docx) {
    return read("word/document.xml")
      .split(/<\/w:p>/)
      .map((part) => strip(part.replace(/<w:tab\/>/g, "\t").replace(/<w:br\/>/g, "\n")))
      .join("\n")
      .trim();
  }
  const numbered = (prefix: string) =>
    Object.keys(files)
      .filter((name) => name.startsWith(prefix))
      .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  if (mimeType === FILE_MIME.pptx) {
    return numbered("ppt/slides/")
      .map(
        (name, i) =>
          `Slide ${i + 1}\n${read(name)
            .split(/<\/a:p>/)
            .map(strip)
            .filter(Boolean)
            .join("\n")}`,
      )
      .join("\n\n");
  }
  const shared = sharedStrings(read("xl/sharedStrings.xml"));
  const names = [...read("xl/workbook.xml").matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) =>
    decode(m[1]!),
  );
  return numbered("xl/worksheets/")
    .map((name, i) => {
      const rows = sheetRows(read(name), shared).map((row) => row.join("\t"));
      return `Planilha: ${names[i] ?? i + 1}\n${rows.join("\n")}`;
    })
    .join("\n\n");
}
