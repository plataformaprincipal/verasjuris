/**
 * Padrão único dos documentos do sistema: Cambria 12, texto justificado, margens de peça, tabelas,
 * gráficos e mapas. O mesmo Markdown vira PDF e Word.
 */
import fontkit from "@pdf-lib/fontkit";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { z } from "zod";
import { loadFonts } from "./fonts.js";

export type Look = "report" | "piece";
type Spec = { title: string; markdown?: string | undefined; look?: Look | undefined };

const chartSchema = z.object({
  title: z.string().trim().max(160).default(""),
  /** Barras deitadas: o rótulo inteiro cabe e dá para comparar de relance. */
  bars: z
    .array(z.object({ label: z.string().trim().max(120), value: z.number().finite().min(0) }))
    .min(1)
    .max(16),
  unit: z.enum(["", "%", "R$"]).default(""),
});
const mindSchema = z.object({
  center: z.string().trim().min(1).max(80),
  branches: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80),
        items: z.array(z.string().trim().max(120)).max(6).default([]),
      }),
    )
    .min(1)
    .max(8),
});
const graphSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: z.string().max(60),
        label: z.string().trim().max(80),
        kind: z.string().trim().max(40).default(""),
      }),
    )
    .min(1)
    .max(40),
  links: z
    .array(
      z.object({
        from: z.string().max(60),
        to: z.string().max(60),
        label: z.string().max(80).default(""),
      }),
    )
    .max(80)
    .default([]),
});
export type Chart = z.output<typeof chartSchema>;
export type Mind = z.output<typeof mindSchema>;
export type Graph = z.output<typeof graphSchema>;

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph" | "bullet" | "number" | "quote"; text: string }
  | { kind: "table"; rows: string[][] }
  | { kind: "chart"; data: Chart }
  | { kind: "mind"; data: Mind }
  | { kind: "graph"; data: Graph };

const FIGURES = { grafico: chartSchema, mapa: mindSchema, grafo: graphSchema } as const;
/** Figura no meio do texto: ```grafico, ```mapa ou ```grafo com JSON dentro. */
export const figure = (kind: keyof typeof FIGURES, data: unknown) =>
  `\n\`\`\`${kind}\n${JSON.stringify(data)}\n\`\`\`\n`;

export function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  const rows = markdown.replace(/\r/g, "").split("\n");
  for (let at = 0; at < rows.length; at += 1) {
    const line = rows[at]!.trim();
    const fence = line.match(/^```(\w*)$/);
    if (fence) {
      flush();
      const inside: string[] = [];
      for (at += 1; at < rows.length && rows[at]!.trim() !== "```"; at += 1) inside.push(rows[at]!);
      const kind = fence[1] as keyof typeof FIGURES;
      if (kind in FIGURES) {
        try {
          const data = FIGURES[kind].parse(JSON.parse(inside.join("\n")));
          blocks.push({
            kind: ({ grafico: "chart", mapa: "mind", grafo: "graph" } as const)[kind],
            data,
          } as Block);
        } catch {
          // Figura ilegível não derruba o documento.
        }
      } else if (inside.join("").trim()) {
        blocks.push({ kind: "quote", text: inside.join(" ").trim() });
      }
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const bullet = line.match(/^[-*•]\s+(.+)$/);
    const number = line.match(/^\d+[.)]\s+(.+)$/);
    const quote = line.match(/^>\s?(.*)$/);
    if (!line || /^(-{3,}|\*{3,})$/.test(line)) flush();
    else if (heading) {
      flush();
      blocks.push({
        kind: "heading",
        level: Math.min(3, heading[1]!.length) as 1 | 2 | 3,
        text: heading[2]!,
      });
    } else if (quote) {
      flush();
      const last = blocks.at(-1);
      if (last?.kind === "quote" && rows[at - 1]?.trim().startsWith(">"))
        last.text += ` ${quote[1]}`;
      else if (quote[1]) blocks.push({ kind: "quote", text: quote[1] });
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
      if (last?.kind === "table" && rows[at - 1]?.trim().startsWith("|")) last.rows.push(cells);
      else blocks.push({ kind: "table", rows: [cells] });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** Negrito e itálico do Markdown em trechos. */
export const spans = (text: string) =>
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
const bare = (text: string) =>
  spans(text)
    .map((span) => span.text)
    .join("");
const amount = (value: number, unit: Chart["unit"]) =>
  unit === "R$"
    ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${unit}`;

/* ─── PDF ─── */

const INK = rgb(0.07, 0.09, 0.15);
const NAVY = rgb(0.06, 0.17, 0.38);
const SOFT = rgb(0.38, 0.42, 0.5);
const LINE = rgb(0.76, 0.79, 0.85);
const TINT = rgb(0.94, 0.955, 0.98);
const BAR = rgb(0.13, 0.36, 0.74);
const [W, H] = [595.28, 841.89];
/** A4 com as margens usuais de peça: 3 cm em cima e à esquerda, 2 cm nas demais. */
const [LEFT, RIGHT, TOP, BOTTOM] = [85, 57, 85, 62];
const FULL = W - LEFT - RIGHT;
const SIZE = 12;
const LEAD = 18;

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont };
type Word = { text: string; font: PDFFont; width: number };

class Sheet {
  page: PDFPage;
  y = H - TOP;
  private readonly known: Set<number>;
  constructor(
    readonly file: PDFDocument,
    readonly fonts: Fonts,
  ) {
    this.page = file.addPage([W, H]);
    this.known = new Set(fonts.regular.getCharacterSet());
  }
  room(height: number): boolean {
    if (this.y - height >= BOTTOM) return false;
    this.page = this.file.addPage([W, H]);
    this.y = H - TOP;
    return true;
  }
  /** Tira os sinais que a fonte não desenha, em vez de falhar no meio do documento. */
  clean(text: string): string {
    const known = this.known;
    return [
      ...text
        .replace(/[\u00a0\t]/g, " ")
        .replace(/[\u2010\u2011\u2212]/g, "-")
        .replace(/→/g, "›"),
    ]
      .filter((char) => known.has(char.codePointAt(0)!))
      .join("");
  }

  wrap(text: string, font: PDFFont, size: number, width: number, most = 99): string[] {
    const out = [""];
    for (const word of this.clean(text).split(/\s+/).filter(Boolean)) {
      const next = `${out.at(-1)} ${word}`.trim();
      if (font.widthOfTextAtSize(next, size) <= width || !out.at(-1)) out[out.length - 1] = next;
      else out.push(word);
    }
    if (out.length <= most) return out;
    return [...out.slice(0, most - 1), `${out[most - 1]!.slice(0, -1)}…`];
  }

  text(
    text: string,
    options: {
      size?: number;
      lead?: number;
      heavy?: boolean;
      color?: ReturnType<typeof rgb>;
      indent?: number;
      first?: number;
      mark?: string;
      justify?: boolean;
      slant?: boolean;
    } = {},
  ): void {
    const { size = SIZE, lead = LEAD, heavy = false, color = INK, indent = 0 } = options;
    const { regular, bold, italic } = this.fonts;
    const words: Word[] = spans(text).flatMap((span) => {
      const font = heavy || span.bold ? bold : span.italics || options.slant ? italic : regular;
      return this.clean(span.text)
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => ({ text: word, font, width: font.widthOfTextAtSize(word, size) }));
    });
    const space = regular.widthOfTextAtSize(" ", size);
    const lines: Array<{ words: Word[]; width: number }> = [{ words: [], width: 0 }];
    const limit = () => FULL - indent - (lines.length === 1 ? (options.first ?? 0) : 0);
    for (const word of words) {
      const line = lines.at(-1)!;
      const width = line.width + (line.words.length ? space : 0) + word.width;
      if (width > limit() && line.words.length) lines.push({ words: [word], width: word.width });
      else {
        line.words.push(word);
        line.width = width;
      }
    }
    // Linha órfã no pé da página fica feia: as duas primeiras andam juntas.
    if (lines.length > 1) this.room(lead * 2);
    for (const [index, line] of lines.entries()) {
      this.room(lead);
      const start = LEFT + indent + (index === 0 ? (options.first ?? 0) : 0);
      const free = FULL - indent - (index === 0 ? (options.first ?? 0) : 0) - line.width;
      const gaps = line.words.length - 1;
      const stretch = options.justify && index < lines.length - 1 && gaps > 0 ? free / gaps : 0;
      if (index === 0 && options.mark) {
        this.page.drawText(options.mark, {
          x: LEFT + indent - 17,
          y: this.y - size,
          size,
          font: regular,
          color,
        });
      }
      let x = start;
      for (const word of line.words) {
        this.page.drawText(word.text, { x, y: this.y - size, size, font: word.font, color });
        x += word.width + space + stretch;
      }
      this.y -= lead;
    }
  }

  /** Colunas na proporção do texto, com quebra na célula e cabeçalho repetido na página nova. */
  table(rows: string[][]): void {
    const [size, lead, pad] = [10.5, 14, 6];
    const { regular, bold } = this.fonts;
    const columns = Math.max(...rows.map((row) => row.length));
    const text = rows.map((row) =>
      Array.from({ length: columns }, (_, column) => this.clean(bare(row[column] ?? ""))),
    );
    const longest = (value: string) =>
      Math.max(0, ...value.split(/\s+/).map((word) => bold.widthOfTextAtSize(word, size)));
    const each = Array.from({ length: columns }, (_, column) => column);
    const least = each.map(
      (column) =>
        Math.min(FULL / 3, Math.max(...text.map((row) => longest(row[column]!)))) + pad * 2 + 1,
    );
    const wish = each.map((column) =>
      Math.max(
        0,
        Math.min(640, Math.max(...text.map((row) => bold.widthOfTextAtSize(row[column]!, size)))) -
          least[column]!,
      ),
    );
    const base = least.reduce((sum, value) => sum + value, 0);
    const wanted = wish.reduce((sum, value) => sum + value, 0);
    const spare = Math.max(0, FULL - base);
    const scale = Math.min(1, FULL / base);
    const widths = least.map(
      (value, i) => value * scale + spare * (wanted > 1 ? wish[i]! / wanted : 1 / columns),
    );
    // Coluna só de números fica alinhada à direita.
    const numeric = each.map(
      (column) =>
        text.length > 1 &&
        text.slice(1).every((row) => /^(R\$\s?)?-?[\d.,]*%?$/.test(row[column]!)) &&
        text.slice(1).some((row) => row[column]),
    );
    const draw = (row: string[], head: boolean, odd: boolean) => {
      const font = head ? bold : regular;
      const cells = row.map((value, i) => this.wrap(value, font, size, widths[i]! - pad * 2, 40));
      const height = Math.max(...cells.map((item) => item.length)) * lead + pad * 2;
      if (this.room(height) && !head) draw(text[0]!, true, false);
      let x = LEFT;
      if (head || odd) {
        this.page.drawRectangle({
          x,
          y: this.y - height,
          width: FULL,
          height,
          color: head ? NAVY : TINT,
        });
      }
      for (const [i, cell] of cells.entries()) {
        for (const [n, value] of cell.entries()) {
          const push = numeric[i] ? widths[i]! - pad * 2 - font.widthOfTextAtSize(value, size) : 0;
          this.page.drawText(value, {
            x: x + pad + push,
            y: this.y - pad - size - n * lead + 1,
            size,
            font,
            color: head ? rgb(1, 1, 1) : INK,
          });
        }
        x += widths[i]!;
      }
      this.y -= height;
      this.page.drawLine({
        start: { x: LEFT, y: this.y },
        end: { x: LEFT + FULL, y: this.y },
        thickness: 0.5,
        color: LINE,
      });
    };
    for (const [index, row] of text.entries()) draw(row, index === 0, index % 2 === 0);
    this.y -= 14;
  }

  chart({ title, bars, unit }: Chart): void {
    const { regular, bold } = this.fonts;
    const top = Math.max(...bars.map((bar) => bar.value), 1e-9);
    const label = Math.min(
      190,
      Math.max(...bars.map((bar) => regular.widthOfTextAtSize(this.clean(bar.label), 10.5))) + 10,
    );
    const rows = bars.map((bar) => this.wrap(bar.label, regular, 10.5, label - 10, 3));
    const height = rows.reduce(
      (sum, row) => sum + Math.max(24, row.length * 13 + 10),
      title ? 40 : 18,
    );
    this.room(height);
    if (title) {
      this.page.drawText(this.clean(title), {
        x: LEFT,
        y: this.y - 12,
        size: 11,
        font: bold,
        color: NAVY,
      });
      this.y -= 26;
    }
    const space = FULL - label - 78;
    for (const [index, bar] of bars.entries()) {
      const row = rows[index]!;
      const tall = Math.max(24, row.length * 13 + 10);
      const middle = this.y - tall / 2;
      for (const [n, value] of row.entries()) {
        this.page.drawText(value, {
          x: LEFT,
          y: middle - 4 + ((row.length - 1) / 2 - n) * 13,
          size: 10.5,
          font: regular,
          color: INK,
        });
      }
      const width = Math.max(1.5, (space * bar.value) / top);
      this.page.drawRectangle({ x: LEFT + label, y: middle - 7, width, height: 14, color: BAR });
      this.page.drawText(this.clean(amount(bar.value, unit)), {
        x: LEFT + label + width + 6,
        y: middle - 4,
        size: 10.5,
        font: bold,
        color: INK,
      });
      this.y -= tall;
    }
    this.y -= 14;
  }

  private box(x: number, y: number, width: number, lines: string[], dark: boolean, font: PDFFont) {
    const height = lines.length * 13 + 12;
    this.page.drawRectangle({
      x,
      y: y - height,
      width,
      height,
      color: dark ? NAVY : TINT,
      borderColor: dark ? NAVY : LINE,
      borderWidth: 0.8,
    });
    for (const [n, line] of lines.entries()) {
      this.page.drawText(line, {
        x: x + (width - font.widthOfTextAtSize(line, 10)) / 2,
        y: y - 16 - n * 13,
        size: 10,
        font,
        color: dark ? rgb(1, 1, 1) : INK,
      });
    }
    return height;
  }

  /** Mapa mental deitado: o centro à esquerda e um ramo por linha. */
  mind({ center, branches }: Mind): void {
    const { regular, bold } = this.fonts;
    const [first, second, gap] = [104, 128, 22];
    const third = FULL - first - second - gap * 2;
    const rows = branches.map((branch) => {
      const label = this.wrap(branch.label, bold, 10, second - 14, 4);
      const items = branch.items.flatMap((item) =>
        this.wrap(item, regular, 10, third - 10, 3).map((line, n) =>
          n ? `  ${line}` : `• ${line}`,
        ),
      );
      return { label, items, height: Math.max(label.length * 13 + 12, items.length * 13 + 6) + 12 };
    });
    const height = rows.reduce((sum, row) => sum + row.height, 0);
    this.room(Math.min(height, H - TOP - BOTTOM));
    const top = this.y;
    const middle = top - height / 2;
    const words = this.wrap(center, bold, 10, first - 14, 6);
    const tall = words.length * 13 + 12;
    let y = top;
    for (const row of rows) {
      const at = y - row.height / 2;
      const color = LINE;
      const x1 = LEFT + first;
      const x2 = x1 + gap;
      const joint = x1 + gap / 2;
      this.page.drawLine({
        start: { x: x1, y: middle },
        end: { x: joint, y: middle },
        thickness: 1,
        color,
      });
      this.page.drawLine({
        start: { x: joint, y: middle },
        end: { x: joint, y: at },
        thickness: 1,
        color,
      });
      this.page.drawLine({
        start: { x: joint, y: at },
        end: { x: x2, y: at },
        thickness: 1,
        color,
      });
      const box = row.label.length * 13 + 12;
      this.box(x2, at + box / 2, second, row.label, false, bold);
      for (const [n, line] of row.items.entries()) {
        this.page.drawText(line, {
          x: x2 + second + gap / 2,
          y: at + (row.items.length * 13) / 2 - 11 - n * 13,
          size: 10,
          font: regular,
          color: INK,
        });
      }
      y -= row.height;
    }
    this.box(LEFT, middle + tall / 2, first, words, true, bold);
    this.y = top - height - 14;
  }

  /** Mapa de vínculos em círculo. Quem tem mais ligações fica no centro. */
  graph({ nodes, links }: Graph): void {
    const { regular, bold } = this.fonts;
    const degree = (id: string) =>
      links.filter((link) => link.from === id || link.to === id).length;
    const [hub, ...others] = [...nodes].sort((a, b) => degree(b.id) - degree(a.id));
    // Quem tem vínculo entre si fica lado a lado: a linha não cruza o centro.
    const rest: Graph["nodes"] = [];
    while (others.length) {
      const last = rest.at(-1)?.id;
      const near = others.findIndex((node) =>
        links.some(
          (link) =>
            (link.from === last && link.to === node.id) ||
            (link.to === last && link.from === node.id),
        ),
      );
      rest.push(...others.splice(Math.max(0, near), 1));
    }
    const height = rest.length > 12 ? 470 : 360;
    this.room(height);
    const center = { x: LEFT + FULL / 2, y: this.y - height / 2 };
    const spots = new Map([[hub!.id, center]]);
    for (const [i, node] of rest.entries()) {
      const angle = (Math.PI * 2 * i) / Math.max(1, rest.length) - Math.PI / 2;
      const ring = rest.length > 12 && i % 2 ? 0.62 : 1;
      spots.set(node.id, {
        x: center.x + Math.cos(angle) * (FULL / 2 - 56) * ring,
        y: center.y + Math.sin(angle) * (height / 2 - 28) * ring,
      });
    }
    for (const link of links) {
      const [a, b] = [spots.get(link.from), spots.get(link.to)];
      if (!a || !b) continue;
      this.page.drawLine({ start: a, end: b, thickness: 0.9, color: LINE });
      const words = this.wrap(link.label, regular, 7.5, 80, 2);
      for (const [n, line] of words.entries()) {
        if (!line) continue;
        const width = regular.widthOfTextAtSize(line, 7.5);
        this.page.drawRectangle({
          x: (a.x + b.x) / 2 - width / 2 - 2,
          y: (a.y + b.y) / 2 - n * 9,
          width: width + 4,
          height: 9.5,
          color: rgb(1, 1, 1),
        });
        this.page.drawText(line, {
          x: (a.x + b.x) / 2 - width / 2,
          y: (a.y + b.y) / 2 + 2 - n * 9,
          size: 7.5,
          font: regular,
          color: SOFT,
        });
      }
    }
    for (const node of nodes) {
      const spot = spots.get(node.id)!;
      const main = node === hub;
      const words = this.wrap(node.label, main ? bold : regular, 10, 96, 3);
      const tall = words.length * 13 + 12;
      this.box(spot.x - 54, spot.y + tall / 2, 108, words, main, main ? bold : regular);
    }
    this.y -= height + 14;
  }
}

export async function renderPdf(spec: Spec): Promise<Uint8Array> {
  const file = await PDFDocument.create();
  file.registerFontkit(fontkit);
  file.setTitle(spec.title);
  file.setProducer("VerasJuris");
  file.setLanguage("pt-BR");
  const data = loadFonts();
  const fonts: Fonts = {
    regular: await file.embedFont(data.regular, { subset: true }),
    bold: await file.embedFont(data.bold, { subset: true }),
    italic: await file.embedFont(data.italic, { subset: true }),
  };
  const sheet = new Sheet(file, fonts);
  const report = spec.look === "report";
  const blocks = parseMarkdown(spec.markdown ?? "");
  if (report) {
    // O título do relatório já é a abertura: não repete logo abaixo.
    if (blocks[0]?.kind === "heading" && blocks[0].level === 1) blocks.shift();
    sheet.page.drawRectangle({ x: 0, y: H - 14, width: W, height: 14, color: NAVY });
    sheet.y = H - 58;
    sheet.text("VerasJuris", { size: 11, lead: 20, heavy: true, color: BAR });
    sheet.text(spec.title, { size: 21, lead: 27, heavy: true, color: NAVY });
    sheet.y -= 4;
    sheet.page.drawRectangle({ x: LEFT, y: sheet.y, width: 54, height: 2.5, color: BAR });
    sheet.y -= 22;
  }
  let counter = 0;
  for (const block of blocks) {
    counter = block.kind === "number" ? counter + 1 : 0;
    switch (block.kind) {
      case "table":
        sheet.table(block.rows);
        break;
      case "chart":
        sheet.chart(block.data);
        break;
      case "mind":
        sheet.mind(block.data);
        break;
      case "graph":
        sheet.graph(block.data);
        break;
      case "heading": {
        const size = [16, 14, 12][block.level - 1]!;
        sheet.y -= 8;
        // Título nunca fica sozinho no pé da página.
        sheet.room(size + 60);
        sheet.text(block.text, { size, lead: size * 1.4, heavy: true, color: report ? NAVY : INK });
        sheet.y -= 4;
        break;
      }
      case "quote":
        // Ementa e citação longa: recuo de 4 cm e letra menor.
        sheet.text(block.text, { size: 10.5, lead: 14, indent: 113, justify: true });
        sheet.y -= 9;
        break;
      case "paragraph":
        sheet.text(block.text, { justify: true, first: report ? 0 : 35 });
        sheet.y -= 7;
        break;
      default:
        sheet.text(block.text, {
          indent: 24,
          justify: true,
          mark: block.kind === "bullet" ? "•" : `${counter}.`,
        });
        sheet.y -= 3;
    }
  }
  const pages = file.getPages();
  for (const [index, page] of pages.entries()) {
    const note = `${index + 1} de ${pages.length}`;
    page.drawText(note, {
      x: W - RIGHT - fonts.regular.widthOfTextAtSize(note, 9.5),
      y: 32,
      size: 9.5,
      font: fonts.regular,
      color: SOFT,
    });
    if (report) {
      const [title = ""] = sheet.wrap(spec.title, fonts.regular, 9.5, FULL - 60, 1);
      page.drawText(title, { x: LEFT, y: 32, size: 9.5, font: fonts.regular, color: SOFT });
    }
  }
  return file.save();
}

/* ─── Word ─── */

const HEX = { navy: "0F2B61", bar: "215CBD", tint: "F0F4FA", line: "C2C9D9" };

export async function renderDocx(spec: Spec): Promise<Uint8Array> {
  const FONT = "Cambria";
  const report = spec.look === "report";
  const runs = (text: string, extra: Record<string, unknown> = {}) =>
    spans(text).map((span) => new TextRun({ ...span, ...extra }));
  const thin = { style: BorderStyle.SINGLE, size: 4, color: HEX.line };
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const edges = { top: thin, bottom: thin, left: none, right: none };
  const table = (rows: string[][]) => {
    const columns = Math.max(...rows.map((row) => row.length));
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: rows.map(
        (row, index) =>
          new TableRow({
            tableHeader: index === 0,
            cantSplit: true,
            children: Array.from(
              { length: columns },
              (_, i) =>
                new TableCell({
                  borders: edges,
                  margins: { top: 70, bottom: 70, left: 110, right: 110 },
                  ...(index === 0 || index % 2 === 0
                    ? {
                        shading: {
                          type: ShadingType.CLEAR,
                          color: "auto",
                          fill: index === 0 ? HEX.navy : HEX.tint,
                        },
                      }
                    : {}),
                  children: [
                    new Paragraph({
                      children: runs(
                        row[i] ?? "",
                        index === 0 ? { size: 21, bold: true, color: "FFFFFF" } : { size: 21 },
                      ),
                    }),
                  ],
                }),
            ),
          }),
      ),
    });
  };
  const gap = () => new Paragraph({ children: [], spacing: { after: 120 } });
  const plain = (text: string, extra: Record<string, unknown> = {}) =>
    new Paragraph({
      children: runs(text),
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 160, line: 336 },
      ...extra,
    });
  const blocks = parseMarkdown(spec.markdown ?? "");
  if (report && blocks[0]?.kind === "heading" && blocks[0].level === 1) blocks.shift();
  const body = blocks.flatMap((block): Array<Paragraph | Table> => {
    switch (block.kind) {
      case "table":
        return [table(block.rows), gap()];
      case "chart": {
        const { title, bars, unit } = block.data;
        const top = Math.max(...bars.map((bar) => bar.value), 1e-9);
        // Barras feitas de texto: abrem igual em qualquer Word e continuam editáveis.
        const row = (bar: Chart["bars"][number]) =>
          new TableRow({
            cantSplit: true,
            children: [
              [new TextRun({ text: bar.label, size: 21 })],
              [
                new TextRun({
                  text: "█".repeat(Math.max(1, Math.round((bar.value / top) * 24))),
                  color: HEX.bar,
                  size: 18,
                }),
                new TextRun({ text: `  ${amount(bar.value, unit)}`, bold: true, size: 21 }),
              ],
            ].map(
              (children, i) =>
                new TableCell({
                  borders: { top: none, bottom: none, left: none, right: none },
                  width: { size: i ? 68 : 32, type: WidthType.PERCENTAGE },
                  margins: { top: 40, bottom: 40, left: 60, right: 60 },
                  children: [new Paragraph({ children })],
                }),
            ),
          });
        return [
          ...(title
            ? [
                new Paragraph({
                  keepNext: true,
                  spacing: { before: 160, after: 80 },
                  children: [new TextRun({ text: title, bold: true, size: 22, color: HEX.navy })],
                }),
              ]
            : []),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: bars.map(row) }),
          gap(),
        ];
      }
      case "mind":
        return [
          table([
            [block.data.center, ""],
            ...block.data.branches.map((branch) => [
              `**${branch.label}**`,
              branch.items.join("; "),
            ]),
          ]),
          gap(),
        ];
      case "graph": {
        const name = new Map(block.data.nodes.map((node) => [node.id, node.label]));
        return [
          table([
            ["De", "Vínculo", "Para"],
            ...block.data.links.map((link) => [
              name.get(link.from) ?? "",
              link.label,
              name.get(link.to) ?? "",
            ]),
          ]),
          gap(),
        ];
      }
      case "heading":
        return [
          new Paragraph({
            keepNext: true,
            heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][
              block.level - 1
            ],
            children: runs(block.text, { bold: true }),
          }),
        ];
      case "quote":
        return [
          new Paragraph({
            children: runs(block.text, { size: 21 }),
            alignment: AlignmentType.JUSTIFIED,
            indent: { left: 2_268 },
            spacing: { after: 200, line: 252 },
          }),
        ];
      case "paragraph":
        return [plain(block.text, report ? {} : { indent: { firstLine: 709 } })];
      default:
        return [
          plain(block.text, {
            spacing: { after: 80, line: 320 },
            numbering: { reference: block.kind, level: 0 },
          }),
        ];
    }
  });
  const heading = (size: number) => ({
    run: { font: FONT, size, bold: true, color: report ? HEX.navy : "000000" },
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
  const opening = report
    ? [
        new Paragraph({
          spacing: { after: 60 },
          children: [new TextRun({ text: "VerasJuris", bold: true, size: 22, color: HEX.bar })],
        }),
        new Paragraph({
          spacing: { after: 320 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: HEX.bar, space: 8 } },
          children: [new TextRun({ text: spec.title, bold: true, size: 40, color: HEX.navy })],
        }),
      ]
    : [];
  const file = new Document({
    title: spec.title,
    creator: "VerasJuris",
    styles: {
      default: {
        document: { run: { font: FONT, size: 24, language: { value: "pt-BR" } } },
        heading1: heading(32),
        heading2: heading(28),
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
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT, " de ", PageNumber.TOTAL_PAGES],
                    size: 19,
                    color: "616B80",
                  }),
                ],
              }),
            ],
          }),
        },
        children: body.length ? [...opening, ...body] : [new Paragraph("")],
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(file));
}
