/** Leitura de decisões em lotes. A IA extrai de cada uma; a conta é sempre feita aqui. */
import { publicDecisions } from "@verasjuris/database";
import {
  confidence,
  EVIDENCE_KINDS,
  interval,
  OUTCOMES,
  type EvidenceKind,
  type Outcome,
} from "@verasjuris/validation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { figure } from "../reports/render.js";
import { ask, GUARDS, readJson, type PracticeDeps, type Who } from "../practice/records.js";
import type { Decision } from "./sources.js";

const text = (most: number) => z.string().trim().max(most).catch("");
const reading = z.object({
  n: z.number().int(),
  outcome: z.enum(Object.keys(OUTCOMES) as [Outcome, ...Outcome[]]).catch("other"),
  point: text(500),
  grounds: z.array(text(200)).max(4).catch([]),
  accepted: z.array(text(240)).max(4).catch([]),
  refused: z.array(text(240)).max(4).catch([]),
  evidence: z
    .array(
      z.enum(Object.keys(EVIDENCE_KINDS) as [EvidenceKind, ...EvidenceKind[]]).catch("documento"),
    )
    .max(5)
    .catch([]),
  precedents: z.array(text(160)).max(4).catch([]),
  value: z.number().min(0).max(1e12).nullable().catch(null),
});
export type Reading = z.output<typeof reading>;

const LOT = 10;
const INSTRUCTIONS = (focus: string) =>
  [
    "Você lê decisões públicas e extrai dados objetivos de cada uma.",
    focus,
    "outcome é o resultado para quem fez o pedido ou recorreu. Sem resultado no texto, use other.",
    "Só liste argumento, prova ou precedente escrito na decisão. Precedente fica como aparece, sem completar.",
    "Não escreva nome de parte, advogado ou testemunha.",
    `evidence usa só: ${Object.keys(EVIDENCE_KINDS).join(", ")}.`,
    'Responda só com JSON: {"items":[{"n":1,"outcome":"granted|partial|denied|other","point":"o que decidiu e por quê, em uma frase","grounds":["fundamento central"],"accepted":["argumento acolhido"],"refused":["argumento rejeitado"],"evidence":["pericia"],"precedents":["como citado"],"value":null}]}',
    "value é o valor da condenação em reais, se estiver escrito.",
    GUARDS,
  ].join("\n");

/** Um lote que falhar não derruba os outros: a decisão só fica sem leitura. */
export async function readDecisions(
  deps: PracticeDeps,
  who: Who,
  decisions: Decision[],
  focus = "",
): Promise<Array<Reading | null>> {
  const out: Array<Reading | null> = decisions.map(() => null);
  const lots = Array.from({ length: Math.ceil(decisions.length / LOT) }, (_, i) => i * LOT);
  const run = async (start: number) => {
    const lot = decisions.slice(start, start + LOT);
    const parsed = z.object({ items: z.array(reading).max(LOT) }).safeParse(
      readJson(
        await ask(deps, who, {
          feature: "strategic.read",
          model: "economy",
          instructions: INSTRUCTIONS(focus),
          text: lot
            .map(
              (item, i) => `<decisao n="${i + 1}" data="${item.date}">\n${item.text}\n</decisao>`,
            )
            .join("\n"),
          maxOutputTokens: 5_000,
        }),
      ),
    );
    if (!parsed.success) return;
    for (const item of parsed.data.items) {
      if (item.n >= 1 && item.n <= lot.length) out[start + item.n - 1] = item;
    }
  };
  for (let i = 0; i < lots.length; i += 3) {
    await Promise.allSettled(lots.slice(i, i + 3).map(run));
  }
  await Promise.all(
    decisions.map((item, i) => {
      const found = out[i];
      if (!found) return null;
      return deps.hub.db
        .update(publicDecisions)
        .set({
          outcome: found.outcome,
          evidence: found.evidence,
          valueCents: found.value ? Math.round(found.value * 100) : null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(publicDecisions.source, item.source),
            eq(publicDecisions.externalId, item.externalId.slice(0, 600)),
          ),
        );
    }),
  );
  return out;
}

/* ─── Contas ─── */

export const percent = (value: number) =>
  (value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const br = (iso: string) => iso.split("-").reverse().join("/");
export const cell = (value: string) => value.replace(/[|\n]+/g, " ").trim();
export const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");
export const section = (title: string, body: string) =>
  body.trim() ? `## ${title}\n\n${body}` : "";
export const table = (head: string[], rows: Array<Array<string | number>>) =>
  [head, head.map(() => "---"), ...rows]
    .map((row) => `| ${row.map((item) => cell(String(item))).join(" | ")} |`)
    .join("\n");

export type Tally = {
  read: number;
  decided: number;
  outcomes: Record<Outcome, number>;
  /** Acolhido no todo ou em parte, entre as que decidiram o pedido. */
  rate: number | null;
  range: { low: number; high: number } | null;
};
export function tally(readings: Array<Reading | null>): Tally {
  const outcomes = { granted: 0, partial: 0, denied: 0, other: 0 };
  for (const item of readings) if (item) outcomes[item.outcome] += 1;
  const decided = outcomes.granted + outcomes.partial + outcomes.denied;
  const won = outcomes.granted + outcomes.partial;
  return {
    read: readings.filter(Boolean).length,
    decided,
    outcomes,
    rate: decided ? won / decided : null,
    range: interval(won, decided),
  };
}

/** Quantas vezes cada tipo de prova aparece, separado por resultado. */
export function evidenceRows(readings: Array<Reading | null>) {
  return (Object.keys(EVIDENCE_KINDS) as EvidenceKind[]).flatMap((kind) => {
    const using = readings.filter((item) => item?.evidence.includes(kind));
    const won = using.filter(
      (item) => item!.outcome === "granted" || item!.outcome === "partial",
    ).length;
    const lost = using.filter((item) => item!.outcome === "denied").length;
    return using.length
      ? [{ kind, name: EVIDENCE_KINDS[kind], total: using.length, won, lost }]
      : [];
  });
}

/** Junta frases iguais; as parecidas ficam para a síntese. */
export function frequent(items: string[], most = 12): Array<[text: string, count: number]> {
  const seen = new Map<string, [string, number]>();
  for (const item of items.filter(Boolean)) {
    const key = item
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    seen.set(key, [seen.get(key)?.[0] ?? item, (seen.get(key)?.[1] ?? 0) + 1]);
  }
  return [...seen.values()].sort((a, b) => b[1] - a[1]).slice(0, most);
}

/** Bloco de números que abre todo relatório de jurimetria, com amostra e margem. */
export function numbers(
  decisions: Decision[],
  readings: Array<Reading | null>,
  searched: number,
): string {
  const total = tally(readings);
  const evidence = evidenceRows(readings);
  const perYear = new Map<string, { won: number; decided: number }>();
  for (const [i, item] of decisions.entries()) {
    const found = readings[i];
    if (!found || found.outcome === "other") continue;
    const month = item.date.slice(0, 7);
    const row = perYear.get(month) ?? { won: 0, decided: 0 };
    row.decided += 1;
    if (found.outcome !== "denied") row.won += 1;
    perYear.set(month, row);
  }
  const months = [...perYear].sort(([a], [b]) => a.localeCompare(b));
  const values = readings
    .flatMap((item) => (item?.value ? [item.value] : []))
    .sort((a, b) => a - b);
  return [
    section(
      "Números",
      [
        table(
          ["Medida", "Valor"],
          [
            ["Publicações encontradas", searched],
            ["Decisões lidas", total.read],
            ["Decidiram o pedido", total.decided],
            ...(total.rate === null
              ? []
              : [
                  ["Acolhimento no todo ou em parte", `${percent(total.rate)}%`],
                  [
                    "Faixa provável, 95%",
                    `${percent(total.range!.low)}% a ${percent(total.range!.high)}%`,
                  ],
                ]),
            ["Confiança da amostra", confidence(total.decided)],
            ...(values.length >= 3
              ? [
                  [
                    "Valor do meio das condenações",
                    values[Math.floor(values.length / 2)]!.toLocaleString("pt-BR", {
                      style: "currency",
                      currency: "BRL",
                    }),
                  ],
                ]
              : []),
          ],
        ),
        total.read
          ? figure("grafico", {
              title: "Resultado nas decisões lidas",
              bars: (Object.keys(OUTCOMES) as Outcome[]).map((key) => ({
                label: OUTCOMES[key],
                value: total.outcomes[key],
              })),
            })
          : "",
      ].join("\n\n"),
    ),
    section(
      "Provas e resultado",
      evidence.length
        ? [
            table(
              ["Prova citada", "Decisões", "Acolheram", "Negaram"],
              evidence.map((row) => [row.name, row.total, row.won, row.lost]),
            ),
            "Mostra o que aparece junto, e não o que causou o resultado.",
          ].join("\n\n")
        : "",
    ),
    section(
      "Ao longo do tempo",
      months.length >= 3
        ? table(
            ["Mês", "Decidiram", "Acolheram"],
            months.map(([month, row]) => [
              month.split("-").reverse().join("/"),
              row.decided,
              row.won,
            ]),
          )
        : "",
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Lista de decisões no fim: é o que permite conferir tudo. */
export const annex = (decisions: Decision[], readings: Array<Reading | null>) =>
  section(
    "Decisões lidas",
    table(
      ["N", "Processo", "Data", "Resultado", "O que decidiu"],
      decisions.map((item, i) => {
        const found = readings[i];
        return [
          i + 1,
          item.process,
          br(item.date),
          found ? OUTCOMES[found.outcome] : "Não lida",
          found?.point || "Sem leitura",
        ];
      }),
    ),
  );

/** Toda citação [n] precisa existir. Sem citação ou com número inventado, a resposta é recusada. */
export function citationsOk(texts: string[], count: number): boolean {
  const known = [...texts.join(" ").matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
  return known.length > 0 && known.every((n) => n >= 1 && n <= count);
}

/** O que a síntese recebe: leituras curtas e numeradas, em vez do texto inteiro. */
export const digest = (decisions: Decision[], readings: Array<Reading | null>) =>
  decisions
    .flatMap((item, i) => {
      const found = readings[i];
      if (!found) return [];
      return [
        `[${i + 1}] ${item.date}, ${item.court}, ${item.body}. ${OUTCOMES[found.outcome]}. ${found.point} Fundamentos: ${found.grounds.join("; ") || "não extraídos"}. Acolheu: ${found.accepted.join("; ") || "nada"}. Rejeitou: ${found.refused.join("; ") || "nada"}. Provas: ${found.evidence.map((kind) => EVIDENCE_KINDS[kind]).join(", ") || "não citadas"}. Precedentes: ${found.precedents.join("; ") || "não citados"}.`,
      ];
    })
    .join("\n");
