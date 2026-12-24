"use client";

import { Badge, IconButton } from "@verasjuris/ui";
import { Heart, MapPin, Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { DELIVERY, market, STATES, type CatalogItem, type Category } from "../../lib/market";
import { mediaUrl } from "../../lib/media";

const EMPTY = { q: "", categoryId: "", deliveryMode: "", state: "", kind: "", minRating: "" };

export const priceText = (item: {
  priceHidden: boolean;
  pricingModel: string;
  basePriceCents: number | null;
}) =>
  item.priceHidden || item.pricingModel === "quote_required" || !item.basePriceCents
    ? "Peça um orçamento"
    : item.pricingModel === "hourly"
      ? `${money(item.basePriceCents)} por hora`
      : item.pricingModel === "starting_at"
        ? `A partir de ${money(item.basePriceCents)}`
        : money(item.basePriceCents);

/** Vitrine única: a mesma no site público, na página inicial e na área logada. */
export function Catalog({
  signedIn = false,
  compact = false,
}: {
  signedIn?: boolean;
  /** Na página inicial mostra poucos itens e sem filtros. */
  compact?: boolean;
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [filters, setFilters] = useState(EMPTY);
  const [sort, setSort] = useState("relevance");
  const [favorites, setFavorites] = useState(false);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [data, setData] = useState<{ items: CatalogItem[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void market.categories().then((res) => !isApiFailure(res) && setCategories(res.items));
    if (signedIn && new URLSearchParams(window.location.search).has("favoritos")) {
      setFavorites(true);
    }
  }, [signedIn]);

  const query = useCallback(
    (offset: number) => {
      const params = new URLSearchParams({
        sort,
        limit: compact ? "6" : "24",
        offset: String(offset),
      });
      for (const [key, value] of Object.entries(filters))
        if (value.trim()) params.set(key, value.trim());
      if (favorites) params.set("favorites", "1");
      return market.search(params, signedIn);
    },
    [filters, sort, favorites, signedIn, compact],
  );
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(async () => {
      const res = await query(0);
      if (!live) return;
      if (isApiFailure(res)) setError(hubError(res));
      else {
        setError(null);
        setData(res);
      }
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const main = categories.filter((item) => !item.parentId);
  const field = (key: keyof typeof EMPTY) => ({
    value: filters[key],
    onChange: (event: { target: { value: string } }) =>
      setFilters((now) => ({ ...now, [key]: event.target.value })),
  });

  return (
    <div className="vj-stack">
      {compact ? null : (
        <search>
          <div className="vj-filters">
            <label>
              Procurar
              <input type="search" placeholder="Ex.: contrato, inventário" {...field("q")} />
            </label>
          </div>
          <details className="vj-more-filters">
            <summary>Filtros e ordem</summary>
            <div className="vj-filters">
              <label>
                Área
                <select {...field("categoryId")}>
                  <option value="">Todas</option>
                  {main.map((item) => (
                    <optgroup key={item.id} label={item.name}>
                      <option value={item.id}>{item.name}</option>
                      {categories
                        .filter((child) => child.parentId === item.id)
                        .map((child) => (
                          <option key={child.id} value={child.id}>
                            {child.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>
                Tipo
                <select {...field("kind")}>
                  <option value="">Serviços e produtos</option>
                  <option value="service">Serviços</option>
                  <option value="product">Produtos digitais</option>
                </select>
              </label>
              <label>
                Atendimento
                <select {...field("deliveryMode")}>
                  <option value="">Qualquer</option>
                  {Object.entries(DELIVERY).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Estado
                <select {...field("state")}>
                  <option value="">Todos</option>
                  {STATES.map((state) => (
                    <option key={state}>{state}</option>
                  ))}
                </select>
              </label>
              <label>
                Avaliação
                <select {...field("minRating")}>
                  <option value="">Qualquer</option>
                  <option value="4">4 ou mais</option>
                  <option value="3">3 ou mais</option>
                </select>
              </label>
              <label>
                Ordenar
                <select value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="relevance">Mais relevantes</option>
                  <option value="newest">Mais recentes</option>
                  <option value="rating">Melhor avaliados</option>
                  <option value="price_asc">Menor preço</option>
                  <option value="price_desc">Maior preço</option>
                </select>
              </label>
              {signedIn ? (
                <label className="vj-check">
                  <input
                    type="checkbox"
                    checked={favorites}
                    onChange={(event) => setFavorites(event.target.checked)}
                  />
                  Só favoritos
                </label>
              ) : null}
            </div>
          </details>
        </search>
      )}
      {error ? <p role="alert">{error}</p> : null}
      <p className="vj-meta" role="status">
        {data
          ? data.total === 1
            ? "1 oferta"
            : `${data.total} ofertas`
          : error
            ? ""
            : "Carregando ofertas"}
      </p>
      {data && data.items.length === 0 ? (
        <div className="vj-card vj-stack">
          <p>
            {favorites
              ? "Você ainda não tem favoritos."
              : Object.values(filters).some(Boolean)
                ? "Nada com esses filtros. Tente tirar algum."
                : "Os primeiros profissionais estão chegando. Conte o que você precisa e receba orçamentos."}
          </p>
          <div>
            <a
              className="vj-button vj-button-primary"
              href="/app/marketplace?aba=orcamentos&novo=1"
            >
              Pedir orçamentos
            </a>
          </div>
        </div>
      ) : null}
      <ul className="vj-offers">
        {data?.items.map((item) => (
          <li key={item.id} className="vj-offer">
            <a href={`/marketplace-juridico/${item.id}`}>
              {item.imageMediaId ? (
                // biome-ignore lint/performance/noImgElement: foto enviada pelo profissional.
                <img src={mediaUrl(item.imageMediaId)} alt="" loading="lazy" />
              ) : null}
              <span className="vj-meta">
                {item.category.name}
                {item.sponsored ? <Badge tone="neutral">Patrocinado</Badge> : null}
              </span>
              <strong>{item.title}</strong>
              <span>{item.professional.professionalName ?? "Profissional"}</span>
              <span className="vj-offer-facts">
                {item.professional.oabVerificationStatus === "verified" ? (
                  <Badge tone="success">OAB conferida</Badge>
                ) : null}
                {item.professional.averageRating ? (
                  <span>
                    <Star size={14} aria-hidden="true" />{" "}
                    {item.professional.averageRating.toFixed(1).replace(".", ",")} (
                    {item.professional.reviewCount})
                  </span>
                ) : null}
                {item.city || item.state ? (
                  <span>
                    <MapPin size={14} aria-hidden="true" />{" "}
                    {[item.city, item.state].filter(Boolean).join(", ")}
                  </span>
                ) : (
                  <span>{DELIVERY[item.deliveryMode]}</span>
                )}
              </span>
              <span className="vj-offer-price">{priceText(item)}</span>
            </a>
            {signedIn ? (
              <IconButton
                label={`${liked[item.id] || favorites ? "Tirar dos" : "Pôr nos"} favoritos: ${item.title}`}
                aria-pressed={liked[item.id] ?? favorites}
                onClick={async () => {
                  const next = !(liked[item.id] ?? favorites);
                  const res = await market.favorite(item.id, next);
                  if (!isApiFailure(res)) setLiked((now) => ({ ...now, [item.id]: next }));
                }}
              >
                <Heart
                  size={18}
                  aria-hidden="true"
                  fill={(liked[item.id] ?? favorites) ? "currentColor" : "none"}
                />
              </IconButton>
            ) : null}
          </li>
        ))}
      </ul>
      {data && !compact && data.items.length < data.total ? (
        <div>
          <button
            type="button"
            className="vj-button vj-button-secondary"
            onClick={async () => {
              const res = await query(data.items.length);
              if (!isApiFailure(res))
                setData({ total: res.total, items: [...data.items, ...res.items] });
            }}
          >
            Mostrar mais
          </button>
        </div>
      ) : null}
      {compact && data && data.total > data.items.length ? (
        <a href="/marketplace-juridico">Ver todas as ofertas</a>
      ) : null}
    </div>
  );
}
