/** Partes que não passam pela IA: conta do acordo, crédito atualizado e cadastro de empresas. */
import { settlementMath } from "@verasjuris/validation";
import type { AsUser } from "../assistant/tools.js";
import { SPECIALIST_TOOLS } from "../assistant/tools.js";
import { figure } from "../reports/render.js";
import { br, percent, section, table } from "./reader.js";

export const money = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export type Node = { id: string; label: string; kind: string };
export type Link = { from: string; to: string; label: string };
export type Facts = { markdown: string; nodes: Node[]; links: Link[] };
export const NO_FACTS: Facts = { markdown: "", nodes: [], links: [] };

const num = (values: Record<string, string>, key: string) => Number(values[key] || 0);

export function settlementFacts(values: Record<string, string>): Facts {
  const share = (key: string) => Math.min(100, num(values, key));
  const result = settlementMath({
    claim: num(values, "pedido"),
    offer: num(values, "proposta"),
    installments: Math.min(120, num(values, "parcelas")),
    winPercent: share("chance"),
    sharePercent: share("parte"),
    months: Math.min(360, num(values, "meses")),
    costs: num(values, "custos"),
    payPercent: share("receber"),
    yearlyRate: Math.min(100, num(values, "juros")),
    feePercent: share("honorarios"),
  });
  const better = result.difference >= 0 ? "o acordo" : "seguir no processo";
  return {
    ...NO_FACTS,
    markdown: section(
      "A conta",
      [
        `Com os números informados, **${better} vale ${money(Math.abs(result.difference))} a mais** em dinheiro de hoje.`,
        table(
          ["Caminho", "Em dinheiro de hoje", "Depois dos honorários"],
          [
            ["Acordo proposto", money(result.settlement), money(result.settlementNet)],
            ["Processo, valor esperado", money(result.expected), money(result.expectedNet)],
            ["Processo, se ganhar", money(result.best), "Depende do resultado"],
            ["Processo, se perder", money(result.worst), money(result.worst)],
          ],
        ),
        figure("grafico", {
          title: "Valores de hoje, em reais",
          bars: [
            { label: "Acordo", value: Math.round(result.settlement) },
            { label: "Processo esperado", value: Math.max(0, Math.round(result.expected)) },
            { label: "Processo ganho", value: Math.max(0, Math.round(result.best)) },
          ],
        }),
        result.breakEven === null
          ? ""
          : result.breakEven >= 100
            ? "Mesmo com vitória certa, o processo não supera o acordo nestes números."
            : `Os dois caminhos empatam com ${percent(result.breakEven / 100)}% de chance de ganhar.`,
        `Abaixo de ${money(result.floor)} à vista, seguir no processo vale mais.`,
        "A chance de ganhar e a de receber são as que você informou. Não é previsão do sistema.",
      ]
        .filter(Boolean)
        .join("\n\n"),
    ),
  };
}

export async function creditFacts(
  api: AsUser,
  org: string,
  values: Record<string, string>,
): Promise<Facts> {
  const from = values.desde!.slice(0, 7);
  const to = new Date().toISOString().slice(0, 7);
  const base = num(values, "credito");
  const plainValue = section(
    "Crédito",
    `Valor informado: ${money(base)}, em ${br(values.desde!)}. Sem atualização: ${from >= to ? "a data é deste mês." : "o Banco Central não respondeu agora."}`,
  );
  if (from >= to) return { ...NO_FACTS, markdown: plainValue };
  const result = (await SPECIALIST_TOOLS.corrigir_valor
    .run({ api, org }, {
      valor: base,
      indice: "IPCA",
      inicio: from,
      fim: to,
      jurosAoMes: num(values, "juros"),
      multa: 0,
      honorarios: 0,
    } as never)
    .catch(() => null)) as {
    erro?: string;
    valorCorrigido?: number;
    juros?: number;
    total?: number;
  } | null;
  if (!result || result.erro || !result.total) return { ...NO_FACTS, markdown: plainValue };
  return {
    ...NO_FACTS,
    markdown: section(
      "Crédito atualizado",
      [
        table(
          ["Item", "Valor"],
          [
            [`Valor em ${br(values.desde!)}`, money(base)],
            ["Corrigido pelo IPCA", money(result.valorCorrigido!)],
            [`Juros de ${values.juros}% ao mês`, money(result.juros ?? 0)],
            ["Total de hoje", money(result.total)],
            ["Com a multa de 10% do cumprimento de sentença, se couber", money(result.total * 1.1)],
          ],
        ),
        "Índice oficial do Banco Central. Confira se o título manda usar outro.",
      ].join("\n\n"),
    ),
  };
}

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Cadastro público de CNPJ. Os nomes dos campos variam: o que não vier fica de fora. */
export async function companyFacts(
  api: AsUser,
  org: string,
  cnpjs: string,
  who: string,
): Promise<Facts> {
  const numbers = [
    ...new Set(
      cnpjs
        .toUpperCase()
        .split(/[,;\n]+/)
        .map((item) => item.replace(/[^0-9A-Z]/g, ""))
        .filter((item) => item.length === 14),
    ),
  ].slice(0, 5);
  const nodes: Node[] = who ? [{ id: "alvo", label: who, kind: "Pesquisado" }] : [];
  const links: Link[] = [];
  const parts: string[] = [];
  const today = br(new Date().toISOString().slice(0, 10));
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const nodeFor = (label: string, kind: string) => {
    const known = nodes.find((item) => same(item.label, label));
    if (known) return known.id;
    const id = `n${nodes.length}`;
    nodes.push({ id, label: label.slice(0, 80), kind });
    return id;
  };
  for (const cnpj of numbers) {
    const answer = await api<{ data: unknown }>(
      "POST",
      `${org}/integration-hub/connectors/receita_cnpj/operations/empresa/execute`,
      { params: { cnpj } },
    ).catch(() => null);
    const data = obj(answer?.data);
    const company = obj(data.company);
    const name = text(company.name) || text(company.legalName) || text(data.alias);
    if (!name) {
      parts.push(`- CNPJ ${cnpj}: o cadastro não respondeu agora.`);
      continue;
    }
    const id = nodeFor(name, "Empresa");
    const address = obj(data.address);
    const equity = Number(company.equity);
    const members = Array.isArray(company.members) ? (company.members as unknown[]) : [];
    const rows = members.slice(0, 20).map((item) => {
      const member = obj(item);
      const person = obj(member.person);
      const role = text(obj(member.role).text) || "Sócio";
      const since = text(member.since) || text(data.founded);
      const label = text(person.name);
      if (label) {
        links.push({
          from: nodeFor(label, text(person.type) === "LEGAL" ? "Empresa" : "Sócio"),
          to: id,
          label: since ? `${role}, ${br(since.slice(0, 10))}` : role,
        });
      }
      return [label || "Não informado", role, since ? br(since.slice(0, 10)) : "Sem data"];
    });
    parts.push(
      [
        `### ${name}`,
        table(
          ["Dado", "Cadastro"],
          [
            ["CNPJ", cnpj],
            ["Situação", text(obj(data.status).text) || "Não informada"],
            [
              "Abertura",
              text(data.founded) ? br(text(data.founded).slice(0, 10)) : "Não informada",
            ],
            ["Capital social", Number.isFinite(equity) && equity ? money(equity) : "Não informado"],
            ["Atividade", text(obj(data.mainActivity).text) || "Não informada"],
            [
              "Cidade",
              [text(address.city), text(address.state)].filter(Boolean).join("/") ||
                "Não informada",
            ],
          ],
        ),
        rows.length ? table(["Sócio ou administrador", "Papel", "Desde"], rows) : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
  }
  return {
    nodes,
    links,
    markdown: parts.length
      ? section(
          "Cadastro das empresas",
          [
            ...parts,
            `Fonte: cadastro de CNPJ da Receita Federal, republicado pela CNPJá. Consulta em ${today}. Confiança alta para o cadastro; não prova propriedade de bens.`,
          ].join("\n\n"),
        )
      : "",
  };
}
