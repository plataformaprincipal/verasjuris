/** Arquivos de verdade: gera Word, Excel, PowerPoint, PDF e CSV; lê texto de documentos enviados. */
import { AppError } from "@verasjuris/types";
import {
  AlignmentType,
  Document,
  Footer,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument, rgb, StandardFonts, type PDFFont } from "pdf-lib";
import pptxgen from "pptxgenjs";
import { z } from "zod";

const cell = z.union([z.string().max(5_000), z.number(), z.boolean(), z.null()]);
export const fileSpecSchema = z.object({
  format: z.enum(["docx", "pdf", "xlsx", "csv", "pptx"]),
  title: z.string().trim().min(2).max(120),
  /** Texto em Markdown simples, para docx e pdf. */
  markdown: z.string().max(200_000).optional(),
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

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph" | "bullet" | "number"; text: string }
  | { kind: "table"; rows: string[][] };

export function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (const raw of markdown.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const bullet = line.match(/^[-*•]\s+(.+)$/);
    const number = line.match(/^\d+[.)]\s+(.+)$/);
    if (!line || /^(-{3,}|\*{3,})$/.test(line)) flush();
    else if (heading) {
      flush();
      blocks.push({
        kind: "heading",
        level: Math.min(3, heading[1]!.length) as 1 | 2 | 3,
        text: heading[2]!,
      });
    } else if (bullet || number) {
      flush();
      blocks.push({ kind: bullet ? "bullet" : "number", text: (bullet ?? number)![1]! });
    } else if (line.startsWith("|")) {
      flush();
      const cells = line
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((item) => item.trim());
      if (cells.every((item) => /^:?-+:?$/.test(item))) continue;
      const last = blocks.at(-1);
      if (last?.kind === "table") last.rows.push(cells);
      else blocks.push({ kind: "table", rows: [cells] });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** Negrito e itálico do Markdown em trechos. */
const spans = (text: string) =>
  text
    .split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**")
        ? { text: part.slice(2, -2), bold: true, italics: false }
        : part.length > 2 && part.startsWith("*") && part.endsWith("*")
          ? { text: part.slice(1, -1), bold: false, italics: true }
          : { text: part, bold: false, italics: false },
    );

async function docx(spec: FileSpec): Promise<Uint8Array> {
  const FONT = "Arial";
  const runs = (text: string) => spans(text).map((span) => new TextRun(span));
  const body = parseMarkdown(spec.markdown ?? "").map((block) => {
    if (block.kind === "table") {
      const columns = Math.max(...block.rows.map((row) => row.length));
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: block.rows.map(
          (row, index) =>
            new TableRow({
              tableHeader: index === 0,
              children: Array.from(
                { length: columns },
                (_, i) =>
                  new TableCell({
                    margins: { top: 60, bottom: 60, left: 100, right: 100 },
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: row[i] ?? "", bold: index === 0 })],
                      }),
                    ],
                  }),
              ),
            }),
        ),
      });
    }
    if (block.kind === "heading") {
      return new Paragraph({
        heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][
          block.level - 1
        ],
        children: runs(block.text),
      });
    }
    return new Paragraph({
      children: runs(block.text),
      spacing: { after: 160, line: 360 },
      ...(block.kind === "paragraph"
        ? { alignment: AlignmentType.JUSTIFIED }
        : { numbering: { reference: block.kind, level: 0 } }),
    });
  });
  const heading = (size: number) => ({
    run: { font: FONT, size, bold: true, color: "000000" },
    paragraph: { spacing: { before: 280, after: 140 } },
  });
  const level = (format: (typeof LevelFormat)[keyof typeof LevelFormat], text: string) => [
    {
      level: 0,
      format,
      text,
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 720, hanging: 360 } } },
    },
  ];
  const file = new Document({
    title: spec.title,
    creator: "VerasJuris",
    styles: {
      default: {
        document: { run: { font: FONT, size: 24 } },
        heading1: heading(30),
        heading2: heading(26),
        heading3: heading(24),
      },
    },
    numbering: {
      config: [
        { reference: "bullet", levels: level(LevelFormat.BULLET, "•") },
        { reference: "number", levels: level(LevelFormat.DECIMAL, "%1.") },
      ],
    },
    sections: [
      {
        // A4 com margens usuais de peça processual: 3 cm em cima e à esquerda, 2 cm nas demais.
        properties: {
          page: {
            size: { width: 11_906, height: 16_838 },
            margin: { top: 1_701, left: 1_701, right: 1_134, bottom: 1_134 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })],
              }),
            ],
          }),
        },
        children: body.length ? body : [new Paragraph("")],
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(file));
}

/** As fontes padrão do PDF não têm todos os sinais: troca os comuns e remove o resto. */
const winAnsi = (font: PDFFont, text: string) =>
  [
    ...text
      .replace(/[\u2010\u2011\u2212]/g, "-")
      .replace(/\u00a0|\t/g, " ")
      .replace(/→/g, "->"),
  ]
    .filter((char) => {
      try {
        font.encodeText(char);
        return true;
      } catch {
        return false;
      }
    })
    .join("");

async function pdf(spec: FileSpec): Promise<Uint8Array> {
  const file = await PDFDocument.create();
  file.setTitle(spec.title);
  file.setProducer("VerasJuris");
  const regular = await file.embedFont(StandardFonts.Helvetica);
  const bold = await file.embedFont(StandardFonts.HelveticaBold);
  const italic = await file.embedFont(StandardFonts.HelveticaOblique);
  const [W, H, LEFT, RIGHT, TOP, BOTTOM] = [595, 842, 85, 57, 85, 57];
  let page = file.addPage([W, H]);
  let y = H - TOP;
  const room = (height: number) => {
    if (y - height >= BOTTOM) return;
    page = file.addPage([W, H]);
    y = H - TOP;
  };
  const write = (text: string, size: number, heavy: boolean, indent = 0, mark = "") => {
    const height = size * 1.5;
    const words = spans(text).flatMap((span) => {
      const font = heavy || span.bold ? bold : span.italics ? italic : regular;
      return winAnsi(font, span.text)
        .split(/(\s+)/)
        .filter(Boolean)
        .map((word) => ({ word, font }));
    });
    let x = LEFT + indent;
    room(height);
    if (mark) page.drawText(mark, { x: LEFT + indent - 16, y: y - size, size, font: regular });
    for (const { word, font } of words) {
      const width = font.widthOfTextAtSize(word, size);
      if (x + width > W - RIGHT && x > LEFT + indent) {
        y -= height;
        room(height);
        x = LEFT + indent;
        if (!word.trim()) continue;
      }
      page.drawText(word, { x, y: y - size, size, font });
      x += width;
    }
    y -= height;
  };
  /** Colunas na proporção do texto, com quebra dentro da célula e cabeçalho repetido na página nova. */
  const table = (rows: string[][]) => {
    const [size, line, pad] = [9.5, 13, 5];
    const columns = Math.max(...rows.map((row) => row.length));
    const text = rows.map((row) =>
      Array.from({ length: columns }, (_, column) =>
        winAnsi(
          regular,
          spans(row[column] ?? "")
            .map((span) => span.text)
            .join(""),
        ),
      ),
    );
    const full = W - LEFT - RIGHT;
    const longest = (value: string) =>
      Math.max(0, ...value.split(/\s+/).map((word) => bold.widthOfTextAtSize(word, size)));
    // Nenhuma coluna fica menor que a maior palavra dela, até um terço da página.
    const least = Array.from(
      { length: columns },
      (_, column) =>
        Math.min(full / 3, Math.max(...text.map((row) => longest(row[column]!)))) + pad * 2 + 1,
    );
    const wish = Array.from({ length: columns }, (_, column) =>
      Math.max(
        0,
        Math.min(600, Math.max(...text.map((row) => bold.widthOfTextAtSize(row[column]!, size)))) -
          least[column]!,
      ),
    );
    const base = least.reduce((sum, value) => sum + value, 0);
    const spare = Math.max(0, full - base);
    const wanted = wish.reduce((sum, value) => sum + value, 0) || 1;
    const scale = Math.min(1, full / base);
    const widths = least.map(
      (value, i) => value * scale + spare * (wanted > 1 ? wish[i]! / wanted : 1 / columns),
    );
    const wrap = (value: string, width: number, font: PDFFont) => {
      const out = [""];
      for (const word of value.split(/\s+/)) {
        const next = `${out.at(-1)} ${word}`.trim();
        if (font.widthOfTextAtSize(next, size) <= width || !out.at(-1)) out[out.length - 1] = next;
        else out.push(word);
      }
      return out;
    };
    const draw = (row: string[], head: boolean) => {
      const font = head ? bold : regular;
      const cells = row.map((value, i) => wrap(value, widths[i]! - pad * 2, font));
      const height = Math.max(...cells.map((cell) => cell.length)) * line + pad * 2;
      const before = page;
      room(height);
      if (page !== before && !head) draw(text[0]!, true);
      let x = LEFT;
      for (const [i, cell] of cells.entries()) {
        page.drawRectangle({
          x,
          y: y - height,
          width: widths[i]!,
          height,
          borderWidth: 0.6,
          borderColor: rgb(0.72, 0.75, 0.8),
          ...(head ? { color: rgb(0.94, 0.95, 0.97) } : {}),
        });
        for (const [n, value] of cell.entries()) {
          page.drawText(value, { x: x + pad, y: y - pad - size - n * line, size, font });
        }
        x += widths[i]!;
      }
      y -= height;
    };
    for (const [index, row] of text.entries()) draw(row, index === 0);
    y -= 12;
  };
  let counter = 0;
  for (const block of parseMarkdown(spec.markdown ?? "")) {
    counter = block.kind === "number" ? counter + 1 : 0;
    if (block.kind === "table") {
      if (block.rows.length) table(block.rows);
    } else if (block.kind === "heading") {
      y -= 8;
      // Título nunca fica sozinho no pé da página.
      room(60);
      write(block.text, [16, 13.5, 12][block.level - 1]!, true);
      y -= 2;
    } else {
      const item = block.kind !== "paragraph";
      write(
        block.text,
        11.5,
        false,
        item ? 24 : 0,
        block.kind === "bullet" ? "•" : item ? `${counter}.` : "",
      );
      y -= item ? 2 : 7;
    }
  }
  const pages = file.getPages();
  for (const [index, item] of pages.entries()) {
    item.drawText(`${index + 1} de ${pages.length}`, {
      x: W - RIGHT - 40,
      y: 30,
      size: 9,
      font: regular,
    });
  }
  return file.save();
}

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
      return docx(spec);
    case "pdf":
      return pdf(spec);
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
