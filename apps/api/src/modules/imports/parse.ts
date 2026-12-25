import { AppError } from "@verasjuris/types";
import { IMPORT_COLUMNS, type ImportKind } from "@verasjuris/validation";
import { firstSheet } from "../assistant/files.js";

const plain = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, " ")
    .trim();

/** CSV com ponto e vírgula, vírgula ou tabulação, com aspas e quebras de linha dentro da célula. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const head = source.slice(0, source.search(/\r?\n|$/));
  const mark = [";", "\t", ","].sort((a, b) => head.split(b).length - head.split(a).length)[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === mark) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

export function readTable(file: { filename: string; data: Buffer }): string[][] {
  if (/\.xlsx$/i.test(file.filename)) return firstSheet(file.data);
  if (!/\.(csv|txt)$/i.test(file.filename)) {
    throw new AppError("VALIDATION_ERROR", "Envie uma planilha .xlsx ou .csv.");
  }
  const utf8 = file.data.toString("utf8");
  // Excel antigo salva em Windows-1252: o acento vira sinal de erro quando lido como UTF-8.
  return parseCsv(
    utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(file.data) : utf8,
  );
}

/** Lê a planilha e liga cada coluna ao campo certo pelo nome do cabeçalho. */
export function readImport(kind: ImportKind, file: { filename: string; data: Buffer }) {
  const [header = [], ...body] = readTable(file).filter((row) => row.some((cell) => cell.trim()));
  const names = header.map(plain);
  const columns = IMPORT_COLUMNS[kind];
  const taken = new Set<number>();
  const position = new Map<string, number>();
  // Primeiro o nome exato de cada campo; depois os apelidos, sem repetir coluna.
  for (const pass of ["label", "also"] as const) {
    for (const column of columns) {
      if (position.has(column.key)) continue;
      const wanted = pass === "label" ? [column.label] : column.also;
      const at = names.findIndex(
        (name, i) => !taken.has(i) && wanted.some((w) => plain(w) === name),
      );
      if (at < 0) continue;
      taken.add(at);
      position.set(column.key, at);
    }
  }
  const missing = columns.filter((column) => column.required && !position.has(column.key));
  if (missing.length) {
    throw new AppError(
      "VALIDATION_ERROR",
      `A planilha precisa ter a coluna ${missing.map((column) => column.label).join(" e ")} na primeira linha.`,
    );
  }
  return body.map((row) =>
    Object.fromEntries(
      [...position].map(([key, at]) => [key, (row[at] ?? "").trim().slice(0, 4_000)]),
    ),
  );
}

/** 31/12/2026, 2026-12-31 ou o número de série do Excel. Vazio quando não é data. */
export function readDate(value: string): Date | null {
  const br = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const serial = /^\d{5}(\.\d+)?$/.test(value) ? Number(value) : null;
  const [year, month, day] = br
    ? [br[3], br[2], br[1]].map(Number)
    : iso
      ? iso.slice(1, 4).map(Number)
      : serial
        ? (() => {
            const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000);
            return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
          })()
        : [];
  if (!year || !month || !day) return null;
  // Fim do dia em Brasília; 31/02 é recusado porque a data "anda".
  const date = new Date(Date.UTC(year, month - 1, day, 23 + 3, 59));
  const local = new Date(date.getTime() - 3 * 3_600_000);
  return local.getUTCMonth() === month - 1 && local.getUTCDate() === day ? date : null;
}
