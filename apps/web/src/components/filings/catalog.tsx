"use client";

import { Input, Select } from "@verasjuris/ui";
import { FILING_GROUPS, filingGroupName } from "@verasjuris/validation";
import { useEffect, useMemo, useState } from "react";
import { filings, priceText, type FilingCatalog, type FilingService } from "../../lib/filings";
import { isApiFailure } from "../../lib/integration-hub";

const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function ServiceList({ items, extra = "" }: { items: FilingService[]; extra?: string }) {
  return (
    <ul className="vj-rows">
      {items.map((item) => (
        <li key={item.key}>
          <div>
            <a href={`/app/extrajudicial/nova?servico=${item.key}${extra}`}>{item.name}</a>
            <p className="vj-hint">
              {[
                item.professional === "advogado" ? "Assinado por advogado, pago à parte" : "",
                item.freeOfficial ? "Grátis no canal oficial" : "",
              ]
                .filter(Boolean)
                .join(". ")}
            </p>
          </div>
          <strong>{priceText(item)}</strong>
        </li>
      ))}
    </ul>
  );
}

/** Lista única de serviços: a mesma no site e dentro da conta. */
export function FilingCatalogView() {
  const [catalog, setCatalog] = useState<FilingCatalog | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  useEffect(() => {
    void filings.catalog().then((res) => (isApiFailure(res) ? setFailed(true) : setCatalog(res)));
  }, []);
  const found = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return (catalog?.items ?? []).filter((item) => {
      if (group && item.groupKey !== group) return false;
      const text = plain(`${item.name} ${filingGroupName(item.groupKey)}`);
      return words.every((word) => text.includes(word));
    });
  }, [catalog, query, group]);
  const open = query.trim() !== "" || group !== "";
  return (
    <section className="vj-stack" aria-labelledby="servicos">
      <h2 id="servicos" className="vj-section-title">
        O que você precisa resolver?
      </h2>
      <div className="vj-filters">
        <label htmlFor="f-q">
          Buscar
          <Input
            id="f-q"
            type="search"
            value={query}
            placeholder="Ex.: registrar imóvel, mudar nome"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label htmlFor="f-g">
          Assunto
          <Select id="f-g" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Todos</option>
            {FILING_GROUPS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {catalog ? (
        <p className="vj-meta" role="status">
          {found.length === 1 ? "1 serviço" : `${found.length} serviços`}. Taxas oficiais à parte.
        </p>
      ) : (
        <p role="status">{failed ? "Não foi possível carregar os serviços." : "Carregando"}</p>
      )}
      {open ? (
        <div className="vj-card">
          <ServiceList items={found} />
        </div>
      ) : (
        <div className="vj-case-areas">
          {FILING_GROUPS.map((item) => {
            const items = found.filter((service) => service.groupKey === item.key);
            return items.length ? (
              <details key={item.key} className="vj-tile">
                <summary>
                  <strong>{item.name}</strong>
                  <span className="vj-meta">
                    {items.length === 1 ? "1 serviço" : `${items.length} serviços`}
                  </span>
                </summary>
                <ServiceList items={items} />
              </details>
            ) : null;
          })}
        </div>
      )}
      <div className="vj-card vj-stack">
        <h3 className="vj-card-title">Não achou?</h3>
        <p>Descreva o que precisa. A equipe responde com o preço antes de qualquer cobrança.</p>
        <div>
          <a className="vj-button vj-button-secondary" href="/app/extrajudicial/nova">
            Pedir orçamento
          </a>
        </div>
      </div>
    </section>
  );
}
/** No caso contado: os serviços da mesma área e o orçamento, já com o relato junto. */
export function StoryServices({ storyId, areaKey }: { storyId: string; areaKey: string | null }) {
  const [items, setItems] = useState<FilingService[]>([]);
  useEffect(() => {
    const groups = FILING_GROUPS.filter((item) =>
      (item.areas as readonly string[]).includes(areaKey ?? ""),
    ).map((item) => item.key as string);
    void filings.catalog().then((res) => {
      if (!isApiFailure(res)) setItems(res.items.filter((item) => groups.includes(item.groupKey)));
    });
  }, [areaKey]);
  return (
    <section className="vj-card vj-stack" aria-labelledby="equipe">
      <h2 id="equipe" className="vj-card-title">
        A equipe resolve sem ir à Justiça
      </h2>
      {items.length ? (
        <details>
          <summary>
            {items.length === 1 ? "1 serviço" : `${items.length} serviços`} para este assunto
          </summary>
          <ServiceList items={items} extra={`&relato=${storyId}`} />
        </details>
      ) : null}
      <p>Não sabe qual? A equipe lê o seu relato e responde com o preço.</p>
      <div>
        <a
          className="vj-button vj-button-secondary"
          href={`/app/extrajudicial/nova?relato=${storyId}`}
        >
          Pedir orçamento
        </a>
      </div>
    </section>
  );
}
