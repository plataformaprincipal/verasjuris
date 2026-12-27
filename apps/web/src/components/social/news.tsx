"use client";

import { Alert, Badge, Button, Dialog, EmptyState, Select } from "@verasjuris/ui";
import { NEWS_CATEGORIES, type NewsCategory } from "@verasjuris/validation";
import { Building2, Calculator, Globe2, Landmark, LineChart, Scale } from "lucide-react";
import { useCallback, useState } from "react";
import { api } from "../../lib/integration-hub";
import { usePage } from "../business/use-page";

type Item = {
  id: string;
  source: string;
  url: string;
  category: NewsCategory;
  title: string;
  summary: string;
  publishedAt: string;
};
const ICON = {
  juridico_brasil: Scale,
  juridico_mundo: Globe2,
  economia: LineChart,
  contabilidade: Calculator,
  financeiro: Landmark,
  empresarial: Building2,
};
const brDay = (offset = 0) =>
  new Date(Date.now() - 3 * 3_600_000 - offset * 86_400_000).toISOString().slice(0, 10);

/** Capa própria com o título. A foto do veículo tem dono e não é copiada. */
export function News() {
  const [category, setCategory] = useState("");
  const [day, setDay] = useState("");
  const [open, setOpen] = useState<Item | null>(null);
  const load = useCallback(
    () =>
      api<{ items: Item[] }>(
        `/social/news?${new URLSearchParams({ ...(category ? { category } : {}), ...(day ? { day } : {}) })}`,
      ),
    [category, day],
  );
  const { data, pending } = usePage(load);
  if (!data) return pending;
  return (
    <section className="vj-stack" aria-label="Notícias">
      <div className="vj-filters">
        <label htmlFor="n-category">
          Assunto
          <Select id="n-category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(NEWS_CATEGORIES).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        <label htmlFor="n-day">
          Dia
          <Select id="n-day" value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">Mais novas</option>
            {[0, 1, 2, 3, 4, 5, 6].map((offset) => (
              <option key={offset} value={brDay(offset)}>
                {offset === 0
                  ? "Hoje"
                  : offset === 1
                    ? "Ontem"
                    : brDay(offset).split("-").reverse().join("/")}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {data.items.length ? (
        <ul className="vj-news">
          {data.items.map((item) => {
            const Icon = ICON[item.category];
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="vj-news-cover"
                  data-category={item.category}
                  onClick={() => setOpen(item)}
                >
                  <span className="vj-news-top">
                    <Icon size={18} aria-hidden="true" />
                    {NEWS_CATEGORIES[item.category]}
                  </span>
                  <strong>{item.title}</strong>
                  <span className="vj-news-foot">
                    {item.source}, {new Date(item.publishedAt).toLocaleDateString("pt-BR")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="Nenhuma notícia neste filtro">
          Escolha outro dia ou assunto. A página se atualiza ao longo do dia.
        </EmptyState>
      )}
      <Dialog open={open !== null} title={open?.title ?? ""} onClose={() => setOpen(null)}>
        {open ? (
          <div className="vj-stack">
            <p>{open.summary}</p>
            <p className="vj-meta">
              Resumo do VerasJuris, feito com IA a partir da matéria de {open.source}.
            </p>
            <div>
              <a
                className="vj-button vj-button-primary"
                href={open.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Ler na íntegra em {open.source}
              </a>
            </div>
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}

type Admin = {
  total: number;
  at: string | null;
  feeds: Array<{ source: string; url: string; ok: boolean; items: number }>;
  items: Array<{ id: string; title: string; source: string; hidden: boolean }>;
};
const loadAdmin = () => api<Admin>("/platform/news");
export function AdminNews() {
  const { data, setData, error, busy, run, pending } = usePage(loadAdmin);
  if (!data) return pending;
  return (
    <section className="vj-card vj-stack" aria-labelledby="noticias">
      <h2 id="noticias" className="vj-card-title">
        Notícias
      </h2>
      {error ? <Alert tone="error" title={error} /> : null}
      <p>
        {data.total} guardadas.{" "}
        {data.at
          ? `Última busca em ${new Date(data.at).toLocaleString("pt-BR")}.`
          : "A primeira busca roda em até 30 minutos."}
      </p>
      <details>
        <summary>Canais lidos</summary>
        <ul className="vj-rows">
          {data.feeds.map((feed) => (
            <li key={feed.url}>
              <span>{feed.source}</span>
              <Badge tone={feed.ok ? "success" : "warning"}>
                {feed.ok ? `${feed.items} itens` : "Sem resposta"}
              </Badge>
            </li>
          ))}
        </ul>
      </details>
      <ul className="vj-rows">
        {data.items.map((item) => (
          <li key={item.id}>
            <span>
              {item.title} <span className="vj-meta">{item.source}</span>
            </span>
            <Button
              variant="secondary"
              loading={busy === item.id}
              onClick={async () => {
                const res = await run(item.id, () =>
                  api<Admin>(`/platform/news/${item.id}`, "POST", { hidden: !item.hidden }),
                );
                if (res) setData(res);
              }}
            >
              {item.hidden ? "Mostrar" : "Esconder"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
