import type { ReactNode } from "react";

const WORDS: Record<string, string> = {
  id: "Código",
  name: "Nome",
  title: "Título",
  description: "Descrição",
  status: "Situação",
  date: "Data",
  createdAt: "Criado em",
  updatedAt: "Atualizado em",
  total: "Total",
  amount: "Valor",
  value: "Valor",
  type: "Tipo",
  kind: "Tipo",
  number: "Número",
  url: "Link",
  city: "Cidade",
  state: "Estado",
  address: "Endereço",
  phone: "Telefone",
  company: "Empresa",
  items: "Itens",
  results: "Resultados",
  data: "Dados",
  count: "Quantidade",
  message: "Mensagem",
  notes: "Observações",
  days: "Dias",
  months: "Meses",
  years: "Anos",
  result: "Resultado",
  currency: "Moeda",
};
/** "valorTotalCents" vira "Valor total". */
const label = (key: string) => {
  const clean = key.replace(/_?cents$/i, "");
  if (WORDS[clean]) return WORDS[clean];
  const text = clean
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Valor";
};

function plain(key: string, value: string | number | boolean): ReactNode {
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "number") {
    return /cents$/i.test(key)
      ? (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
      : value.toLocaleString("pt-BR", { useGrouping: !/ano|year|numero|codigo|id$/i.test(key) });
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split("-").reverse().join("/");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime()))
      return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }
  if (/^https?:\/\/\S+$/.test(value))
    return (
      <a href={value} target="_blank" rel="noopener noreferrer">
        {value}
      </a>
    );
  return value;
}

const empty = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === "" ||
  (typeof value === "object" && Object.keys(value as object).length === 0);

/** Mostra qualquer resposta como texto que dá para ler, sem código na tela. */
export function ReadableData({
  value,
  name = "",
  depth = 0,
}: {
  value: unknown;
  name?: string;
  depth?: number;
}) {
  if (empty(value)) return <p className="vj-meta">Sem dados.</p>;
  if (typeof value !== "object") {
    return <span className="vj-prewrap">{plain(name, value as string | number | boolean)}</span>;
  }
  if (depth > 5) return <span className="vj-meta">Há mais detalhes na fonte.</span>;
  if (Array.isArray(value)) {
    const shown = value.slice(0, 50);
    return (
      <>
        <ul className="vj-data">
          {shown.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lista fixa, sem identificador próprio.
            <li key={index}>
              <ReadableData value={item} name={name} depth={depth + 1} />
            </li>
          ))}
        </ul>
        {value.length > shown.length ? (
          <p className="vj-meta">Mostrando 50 de {value.length}.</p>
        ) : null}
      </>
    );
  }
  return (
    <dl className="vj-data">
      {Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => !empty(item))
        .map(([key, item]) => (
          <div key={key}>
            <dt>{label(key)}</dt>
            <dd>
              <ReadableData value={item} name={key} depth={depth + 1} />
            </dd>
          </div>
        ))}
    </dl>
  );
}
