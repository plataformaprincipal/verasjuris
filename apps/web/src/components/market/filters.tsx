"use client";

import { Input, Select } from "@verasjuris/ui";
import { useMemo, useState, type ReactNode } from "react";

const bare = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

type Row = { createdAt?: string };
type Choice<T> = { key: string; label: string; of: (item: T) => string | null | undefined };
type Sort<T> = { key: string; label: string; by: (a: T, b: T) => number };

/** Busca, escolhas e ordem iguais em todas as listas do marketplace. */
export function useFilters<T extends Row>(
  items: T[] | null,
  options: {
    id: string;
    text: (item: T) => string;
    choices: Array<Choice<T>>;
    names?: (key: string, value: string) => string;
    sorts?: Array<Sort<T>>;
  },
): { shown: T[]; bar: ReactNode } {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [sort, setSort] = useState("");
  const { id, text, choices, names, sorts = [] } = options;
  const all = items ?? [];
  const shown = useMemo(() => {
    const words = bare(q).split(/\s+/).filter(Boolean);
    const found = all.filter(
      (item) =>
        words.every((word) => bare(text(item)).includes(word)) &&
        choices.every(({ key, of }) => !picked[key] || of(item) === picked[key]),
    );
    const order = sorts.find((item) => item.key === sort);
    return order ? found.toSorted(order.by) : found;
  }, [all, q, picked, sort, text, choices, sorts]);
  const bar =
    all.length < 2 ? null : (
      <div className="vj-filters">
        <label htmlFor={`${id}-q`}>
          Procurar
          <Input id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {choices.map(({ key, label, of }) => {
          const values = [...new Set(all.map(of).filter((value): value is string => !!value))];
          return values.length > 1 ? (
            <label key={key} htmlFor={`${id}-${key}`}>
              {label}
              <Select
                id={`${id}-${key}`}
                value={picked[key] ?? ""}
                onChange={(e) => setPicked((now) => ({ ...now, [key]: e.target.value }))}
              >
                <option value="">Todos</option>
                {values.toSorted().map((value) => (
                  <option key={value} value={value}>
                    {names?.(key, value) ?? value}
                  </option>
                ))}
              </Select>
            </label>
          ) : null;
        })}
        {sorts.length ? (
          <label htmlFor={`${id}-sort`}>
            Ordem
            <Select id={`${id}-sort`} value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="">Mais novos</option>
              {sorts.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <p className="vj-meta" role="status">
          {shown.length} de {all.length}
        </p>
      </div>
    );
  return { shown, bar };
}
