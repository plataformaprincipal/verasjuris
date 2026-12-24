/**
 * Texto de PDF respeitando a posição na página: células da mesma linha ficam na mesma
 * linha, separadas por dois espaços quando há espaço de coluna. Local, sem rede.
 */
const MAX_PAGES = 300;

type Piece = { x: number; y: number; width: number; size: number; text: string };

function toLines(pieces: Piece[]): string {
  const rows: Array<{ y: number; size: number; pieces: Piece[] }> = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - piece.y) <= Math.max(row.size, piece.size) * 0.4) {
      row.pieces.push(piece);
    } else rows.push({ y: piece.y, size: piece.size, pieces: [piece] });
  }
  return rows
    .map((row) => {
      let line = "";
      let end: number | null = null;
      for (const piece of row.pieces.sort((a, b) => a.x - b.x)) {
        const gap = end === null ? 0 : piece.x - end;
        if (end !== null) line += gap > row.size * 0.9 ? "  " : gap > row.size * 0.12 ? " " : "";
        line += piece.text;
        end = piece.x + piece.width;
      }
      return line.trim();
    })
    .filter(Boolean)
    .join("\n");
}

export type PdfLayoutText = { pages: string[]; truncated: boolean };

/** null = arquivo protegido por senha, corrompido ou ilegível. */
export async function readPdfLayout(data: Uint8Array): Promise<PdfLayoutText | null> {
  try {
    const { getDocumentProxy } = await import("unpdf");
    // O PDF.js assume a posse do buffer: entrega uma cópia.
    const pdf = await getDocumentProxy(Uint8Array.from(data));
    try {
      const pages: string[] = [];
      const count = Math.min(pdf.numPages, MAX_PAGES);
      for (let number = 1; number <= count; number += 1) {
        const page = await pdf.getPage(number);
        const { items } = await page.getTextContent();
        pages.push(
          toLines(
            items.flatMap((item) => {
              if (!("str" in item) || !item.str.trim()) return [];
              const [a = 0, b = 0, , , x = 0, y = 0] = item.transform as number[];
              const size = item.height || Math.hypot(a, b) || 10;
              return [{ x, y, width: item.width, size, text: item.str }];
            }),
          ),
        );
        page.cleanup();
      }
      return { pages, truncated: pdf.numPages > count };
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch {
    return null;
  }
}
