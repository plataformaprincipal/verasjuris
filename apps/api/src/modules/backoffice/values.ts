/** Lê e confere o valor de cada campo, vindo da tela, de planilha ou de outro sistema. */
import type { BackofficeFieldRow } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";

export const plain = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** "1.234,56", "1,234.56" e "R$ 10" viram número; o que não é número volta nulo. */
export function readNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  let text = String(raw).replace(/[R$€\s\u00a0]/g, "");
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma > dot) text = text.replace(/\./g, "").replace(",", ".");
  else if (comma >= 0) text = text.replace(/,/g, "");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, "");
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

export function readDay(raw: unknown): string | null {
  const text = String(raw).trim();
  const br = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const day = br
    ? `${br[3]}-${br[2]!.padStart(2, "0")}-${br[1]!.padStart(2, "0")}`
    : text.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!day) return null;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day) ? day : null;
}

const YES = new Set(["sim", "s", "true", "1", "yes", "y", "x"]);
const empty = (raw: unknown) => raw === undefined || raw === null || raw === "";

type Options = {
  /** Texto de fora: valores em reais escritos por extenso e opções novas são aceitos. */
  loose?: boolean;
  people: ReadonlyMap<string, string>;
  /** Opções que ainda não existem no campo e vieram de fora. */
  onOption?: (fieldKey: string, option: string) => void;
};

function readValue(field: BackofficeFieldRow, raw: unknown, options: Options): unknown {
  const bad = (why: string): never => {
    throw new AppError("VALIDATION_ERROR", `${field.label}: ${why}`);
  };
  const text = (typeof raw === "object" ? JSON.stringify(raw) : String(raw)).trim();
  switch (field.type) {
    case "number": {
      const value = readNumber(raw);
      return value ?? bad("escreva um número.");
    }
    case "money": {
      if (!options.loose) {
        return Number.isSafeInteger(raw) ? raw : bad("escreva um valor em reais.");
      }
      const value = readNumber(raw);
      return value === null ? bad("escreva um valor em reais.") : Math.round(value * 100);
    }
    case "date":
      return readDay(raw) ?? bad("use uma data válida.");
    case "checkbox":
      return typeof raw === "boolean" ? raw : YES.has(plain(text));
    case "select": {
      const known = field.options?.find((option) => plain(option) === plain(text));
      if (known) return known;
      if (!options.loose || !options.onOption) return bad("escolha uma das opções.");
      const option = text.slice(0, 60);
      options.onOption(field.key, option);
      return option;
    }
    case "person": {
      if (options.people.has(text)) return text;
      const match = options.loose
        ? [...options.people].find(([, name]) => plain(name) === plain(text))
        : undefined;
      // De fora, um nome que não é da equipe não pode travar a linha inteira.
      return match?.[0] ?? (options.loose ? null : bad("escolha alguém da equipe."));
    }
    case "url": {
      const link = /^https?:\/\//i.test(text) ? text : `https://${text}`;
      return URL.canParse(link) && /\.\w/.test(new URL(link).hostname) && link.length <= 2_000
        ? link
        : bad("use um link válido.");
    }
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) && text.length <= 200
        ? text.toLowerCase()
        : bad("use um e-mail válido.");
    case "longtext":
      return text.slice(0, 10_000);
    default:
      return text.slice(0, 500);
  }
}

/** Campos desconhecidos são ignorados; vazio apaga o valor. */
export function readValues(
  fields: BackofficeFieldRow[],
  input: Record<string, unknown>,
  before: Record<string, unknown>,
  options: Options,
): Record<string, unknown> {
  const values = { ...before };
  for (const field of fields) {
    if (field.key in input) {
      const raw = input[field.key];
      const value = empty(raw) ? null : readValue(field, raw, options);
      if (value === null) delete values[field.key];
      else values[field.key] = value;
    }
    if (field.required && empty(values[field.key])) {
      throw new AppError("VALIDATION_ERROR", `Preencha ${field.label}.`);
    }
  }
  return values;
}
