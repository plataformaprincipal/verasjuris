"use client";

import { Alert, Button, EmptyState, LoadingState, Select } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { backoffice, type Ads, type Campaigns } from "../../lib/backoffice";
import { dateTime, hubError, isApiFailure } from "../../lib/integration-hub";
import { ConfirmButton } from "./confirm";

const cash = (cents: number, currency: string) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency });
const plain = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Todas as plataformas na mesma régua. Moedas diferentes nunca são somadas. */
export function AdsView({ areaKey, canManage }: { areaKey: string; canManage: boolean }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Ads | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void backoffice.ads(areaKey, days).then((res) => {
      if (!current) return;
      if (isApiFailure(res)) setError(hubError(res));
      else {
        setError(null);
        setData(res);
      }
    });
    return () => {
      current = false;
    };
  }, [areaKey, days]);
  if (!data) {
    return error ? (
      <Alert tone="error" title={error} />
    ) : (
      <LoadingState label="Carregando anúncios" />
    );
  }
  if (data.connections.length === 0) {
    return (
      <EmptyState title="Nenhuma plataforma conectada">
        {canManage
          ? "Abra Integrações para conectar Meta, Google, TikTok, LinkedIn ou Analytics."
          : "Peça ao administrador para conectar uma plataforma."}
      </EmptyState>
    );
  }
  const paid = data.connections
    .filter((item) => item.provider !== "ga4")
    .flatMap((item) => item.campaigns);
  const currencies = [...new Set(paid.map((item) => item.currency))];
  const sum = (rows: typeof paid, key: "spendCents" | "clicks" | "conversions" | "impressions") =>
    rows.reduce((total, row) => total + row[key], 0);
  return (
    <section className="vj-stack" aria-label="Anúncios">
      <div className="vj-list-bar">
        <Select
          aria-label="Período"
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
        >
          <option value={7}>Últimos 7 dias</option>
          <option value={30}>Últimos 30 dias</option>
          <option value={90}>Últimos 90 dias</option>
        </Select>
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {currencies.map((currency) => {
        const rows = paid.filter((item) => item.currency === currency);
        const spend = sum(rows, "spendCents");
        const results = sum(rows, "conversions");
        return (
          <dl key={currency} className="vj-figures">
            <div>
              <dt>Investido{currencies.length > 1 ? ` em ${currency}` : ""}</dt>
              <dd>{cash(spend, currency)}</dd>
            </div>
            <div>
              <dt>Cliques</dt>
              <dd>{plain(sum(rows, "clicks"))}</dd>
            </div>
            <div>
              <dt>Resultados</dt>
              <dd>{plain(results)}</dd>
            </div>
            <div>
              <dt>Custo por resultado</dt>
              <dd>{results ? cash(spend / results, currency) : "Sem dados"}</dd>
            </div>
          </dl>
        );
      })}
      {data.connections.map((item) => (
        <section key={item.id} className="vj-stack">
          <h3 className="vj-section-title">{item.name}</h3>
          <p className="vj-meta">
            {item.lastOkAt ? `Atualizado em ${dateTime(item.lastOkAt)}. ` : ""}
            {item.status === "error"
              ? "A última atualização falhou."
              : item.status === "paused"
                ? "Atualização pausada."
                : ""}
          </p>
          {item.campaigns.length === 0 ? (
            <p>Sem números neste período.</p>
          ) : (
            <div className="vj-table-wrap vj-list-table">
              <table className="vj-table">
                <thead>
                  <tr>
                    <th scope="col">Campanha</th>
                    {item.provider === "ga4" ? (
                      <>
                        <th scope="col">Visitas</th>
                        <th scope="col">Eventos principais</th>
                      </>
                    ) : (
                      <>
                        <th scope="col">Investido</th>
                        <th scope="col">Impressões</th>
                        <th scope="col">Cliques</th>
                        <th scope="col">Custo por clique</th>
                        <th scope="col">Resultados</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {item.campaigns.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.name}</th>
                      {item.provider === "ga4" ? (
                        <>
                          <td data-label="Visitas">{plain(row.sessions)}</td>
                          <td data-label="Eventos principais">{plain(row.conversions)}</td>
                        </>
                      ) : (
                        <>
                          <td data-label="Investido">{cash(row.spendCents, row.currency)}</td>
                          <td data-label="Impressões">{plain(row.impressions)}</td>
                          <td data-label="Cliques">{plain(row.clicks)}</td>
                          <td data-label="Custo por clique">
                            {row.clicks
                              ? cash(row.spendCents / row.clicks, row.currency)
                              : "Sem dados"}
                          </td>
                          <td data-label="Resultados">{plain(row.conversions)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {item.provider === "meta_ads" && canManage ? <MetaSwitch id={item.id} /> : null}
        </section>
      ))}
    </section>
  );
}

function MetaSwitch({ id }: { id: string }) {
  const [data, setData] = useState<Campaigns | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (res: Awaited<ReturnType<typeof backoffice.campaigns>>) => {
    if (isApiFailure(res)) setError(hubError(res));
    else {
      setError(null);
      setData(res);
    }
  };
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {data ? (
        <ul className="vj-rows">
          {data.items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <p>
                  <span className={`vj-state vj-state-${item.active ? "success" : "neutral"}`}>
                    {item.active ? "Ligada" : "Pausada"}
                  </span>
                </p>
              </div>
              <ConfirmButton
                label={item.active ? "Pausar" : "Ligar"}
                title={`${item.active ? "Pausar" : "Ligar"} ${item.name}?`}
                text={
                  item.active
                    ? "Os anúncios param de aparecer no Meta."
                    : "Os anúncios voltam a aparecer e a gastar o orçamento definido no Meta."
                }
                onConfirm={() =>
                  backoffice
                    .switchCampaign(id, item.id, item.active ? "pause" : "activate")
                    .then(show)
                }
              />
            </li>
          ))}
        </ul>
      ) : (
        <div>
          <Button
            variant="secondary"
            loading={busy}
            onClick={() => {
              setBusy(true);
              void backoffice
                .campaigns(id)
                .then(show)
                .finally(() => setBusy(false));
            }}
          >
            Pausar ou ligar campanhas
          </Button>
        </div>
      )}
    </div>
  );
}
