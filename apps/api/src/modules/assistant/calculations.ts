/** Contas feitas pelo servidor. A IA nunca soma de cabeça. */
import { AppError } from "@verasjuris/types";

/** Séries mensais do Banco Central (SGS), em % ao mês. */
export const INDEXES = {
  IPCA: "433",
  INPC: "188",
  "IGP-M": "189",
  SELIC: "4390",
} as const;
export type IndexName = keyof typeof INDEXES;

type Rate = { month: string; percent: number };
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Meses de AAAA-MM até AAAA-MM, sem incluir o último. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let [year, month] = from.split("-").map(Number) as [number, number];
  while (`${year}-${String(month).padStart(2, "0")}` < to) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** "01/03/2026" e "0,52" viram AAAA-MM e número. */
export function readSeries(data: unknown): Rate[] {
  return (Array.isArray(data) ? data : []).flatMap((item: Record<string, unknown>) => {
    const [, month, year] = String(item.data ?? "").split("/");
    const percent = Number(String(item.valor ?? "").replace(",", "."));
    return year && month && Number.isFinite(percent)
      ? [{ month: `${year}-${month}`, percent }]
      : [];
  });
}

export function correctValue(input: {
  value: number;
  from: string;
  to: string;
  rates: Rate[];
  monthlyInterest: number;
  finePercent: number;
  feePercent: number;
  /** Selic já traz juros: soma os meses em vez de acumular. */
  simple: boolean;
}) {
  const months = monthsBetween(input.from, input.to);
  if (months.length === 0) {
    throw new AppError("VALIDATION_ERROR", "O mês final precisa ser depois do inicial.");
  }
  const byMonth = new Map(input.rates.map((item) => [item.month, item.percent]));
  const used = months.filter((month) => byMonth.has(month));
  const missing = months.filter((month) => !byMonth.has(month));
  const factor = input.simple
    ? 1 + used.reduce((sum, month) => sum + byMonth.get(month)!, 0) / 100
    : used.reduce((total, month) => total * (1 + byMonth.get(month)! / 100), 1);
  const corrected = cents(input.value * factor);
  const interest = cents((corrected * input.monthlyInterest * months.length) / 100);
  const fine = cents(((corrected + interest) * input.finePercent) / 100);
  const subtotal = corrected + interest + fine;
  const fee = cents((subtotal * input.feePercent) / 100);
  return {
    valorOriginal: input.value,
    fator: Math.round(factor * 1e6) / 1e6,
    valorCorrigido: corrected,
    juros: interest,
    multa: fine,
    honorarios: fee,
    total: cents(subtotal + fee),
    meses: months.length,
    /** Índice ainda não publicado: o mês fica sem correção e precisa ser avisado. */
    mesesSemIndice: missing,
    indices: used.map((month) => ({ mes: month, percentual: byMonth.get(month)! })),
    criterio: input.simple
      ? "Selic mensal somada mês a mês, do mês inicial até o anterior ao final. Não acumula com outros juros."
      : "Índice mensal acumulado, do mês inicial até o anterior ao final. Juros simples por mês cheio sobre o valor corrigido.",
  };
}

/** Calculadora: números, + - * / ( ) e %. Sem eval. */
export function calculate(expression: string): number {
  const tokens = expression.replace(/\s+/g, "").match(/\d+(?:\.\d+)?|[-+*/()%]/g) ?? [];
  if (tokens.join("") !== expression.replace(/\s+/g, "") || /[\d.]\s+[\d.]/.test(expression)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Use só números, + - * / % e parênteses, com ponto decimal.",
    );
  }
  let at = 0;
  const factor = (): number => {
    const token = tokens[at++];
    let value: number;
    if (token === "-") return -factor();
    if (token === "(") {
      value = sum();
      if (tokens[at++] !== ")") throw new AppError("VALIDATION_ERROR", "Falta fechar parênteses.");
    } else value = Number(token);
    if (Number.isNaN(value)) throw new AppError("VALIDATION_ERROR", "Conta incompleta.");
    while (tokens[at] === "%") {
      at += 1;
      value /= 100;
    }
    return value;
  };
  const product = (): number => {
    let value = factor();
    while (tokens[at] === "*" || tokens[at] === "/") {
      value = tokens[at++] === "*" ? value * factor() : value / factor();
    }
    return value;
  };
  function sum(): number {
    let value = product();
    while (tokens[at] === "+" || tokens[at] === "-") {
      value = tokens[at++] === "+" ? value + product() : value - product();
    }
    return value;
  }
  const result = sum();
  if (at !== tokens.length || !Number.isFinite(result)) {
    throw new AppError("VALIDATION_ERROR", "Conta inválida.");
  }
  return Math.round(result * 1e6) / 1e6;
}
