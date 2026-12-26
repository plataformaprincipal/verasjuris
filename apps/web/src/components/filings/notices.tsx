"use client";

import { Alert, Button, Input, PageHeader, Select } from "@verasjuris/ui";
import type { NoticeKind } from "@verasjuris/validation";
import { useCallback, useMemo, useState } from "react";
import { filings, type Notice } from "../../lib/filings";
import { dateTime, isApiFailure, money } from "../../lib/integration-hub";
import { STATES } from "../../lib/market";
import { useOrgContext } from "../../lib/use-org-context";
import { OPPORTUNITY_TABS, SectionTabs } from "../ai-ui";
import { AUCTION_TABS } from "../auction-ui";
import { usePage } from "../business/use-page";

const TEXT = {
  auction: {
    title: "Shopping de leilões",
    description: "Leilões públicos abertos no país e lotes de leiloeiros parceiros.",
    tabs: AUCTION_TABS,
    tabsLabel: "Seções de leilões",
    href: "/app/leiloes/buscar",
    price: "R$ 29,90 por mês",
    services: [
      ["s201", "Quero ajuda para arrematar"],
      ["s204", "Relatório do lote"],
    ],
  },
  tender: {
    title: "Shopping de licitações",
    description: "Licitações com proposta aberta no portal do governo.",
    tabs: OPPORTUNITY_TABS,
    tabsLabel: "Seções de oportunidades",
    href: "/app/oportunidades-publicas/buscar",
    price: "R$ 49,90 por mês",
    services: [["s202", "Quero participar"]],
  },
} as const satisfies Record<NoticeKind, unknown>;

export function NoticeBoard({ kind }: { kind: NoticeKind }) {
  const { orgId } = useOrgContext();
  const text = TEXT[kind];
  return (
    <div className="vj-hub">
      <PageHeader title={text.title} description={text.description} />
      <SectionTabs label={text.tabsLabel} items={[...text.tabs]} current={text.href} />
      {orgId ? <Board orgId={orgId} kind={kind} /> : null}
    </div>
  );
}

function Board({ orgId, kind }: { orgId: string; kind: NoticeKind }) {
  const [filter, setFilter] = useState({ q: "", state: "", page: 1 });
  const text = TEXT[kind];
  const load = useCallback(
    () =>
      filings.notices(orgId, {
        kind,
        page: String(filter.page),
        ...(filter.q ? { q: filter.q } : {}),
        ...(filter.state ? { state: filter.state } : {}),
      }),
    [orgId, kind, filter],
  );
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  const reload = async () => {
    const res = await load();
    if (!isApiFailure(res)) setData(res);
  };
  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  const label = useMemo(() => [filter.q, filter.state].filter(Boolean).join(", "), [filter]);
  return (
    <>
      <form
        className="vj-card vj-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const q = String(form.get("q")).trim();
          setFilter({ q: q.length > 1 ? q : "", state: String(form.get("state")), page: 1 });
        }}
      >
        <label htmlFor="b-q">
          O que você procura
          <Input
            id="b-q"
            name="q"
            type="search"
            maxLength={100}
            placeholder={kind === "auction" ? "Ex.: carro, casa, terreno" : "Ex.: merenda, limpeza"}
          />
        </label>
        <label htmlFor="b-uf">
          Estado
          <Select id="b-uf" name="state" defaultValue="">
            <option value="">Todos</option>
            {STATES.map((uf) => (
              <option key={uf} value={uf}>
                {uf}
              </option>
            ))}
          </Select>
        </label>
        <div className="vj-form-actions">
          <Button type="submit">Buscar</Button>
        </div>
      </form>
      {error && data ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {data ? (
        <>
          <p role="status">
            {data.total.toLocaleString("pt-BR")} {data.total === 1 ? "resultado" : "resultados"}
          </p>
          {data.open ? (
            <section className="vj-card vj-stack" aria-labelledby="alertas">
              <h2 id="alertas" className="vj-card-title">
                Alertas por e-mail
              </h2>
              <ul className="vj-rows">
                {data.alerts.map((item) => (
                  <li key={item.id}>
                    <span>{[item.terms, item.state].filter(Boolean).join(", ")}</span>
                    <Button
                      variant="ghost"
                      loading={busy === item.id}
                      onClick={() =>
                        void run(item.id, () => filings.removeAlert(orgId, item.id)).then(reload)
                      }
                    >
                      Remover
                    </Button>
                  </li>
                ))}
              </ul>
              {label ? (
                <div>
                  <Button
                    variant="secondary"
                    loading={busy === "alert"}
                    onClick={() =>
                      void run(
                        "alert",
                        () =>
                          filings.addAlert(orgId, {
                            kind,
                            terms: filter.q || null,
                            state: filter.state || null,
                          }),
                        "Alerta criado. Avisamos uma vez por dia, só quando houver novidade.",
                      ).then(reload)
                    }
                  >
                    Avisar sobre: {label}
                  </Button>
                </div>
              ) : (
                <p className="vj-hint">Faça uma busca para criar um alerta com ela.</p>
              )}
            </section>
          ) : (
            <Alert tone="info" title="Você está vendo uma amostra">
              Assine para ver todos e receber alertas por e-mail: {text.price}.{" "}
              <a href="/app/assinatura">Assinar</a>
            </Alert>
          )}
          <ul className="vj-stack vj-plain-list">
            {data.items.map((item) => (
              <NoticeCard key={item.id} item={item} services={text.services} />
            ))}
          </ul>
          {data.items.length ? null : (
            <p>Nada aberto com esse filtro agora. Tente outra palavra ou outro estado.</p>
          )}
          {data.open && pages > 1 ? (
            <nav className="vj-inline-actions" aria-label="Páginas">
              <Button
                variant="secondary"
                disabled={filter.page === 1}
                onClick={() => setFilter({ ...filter, page: filter.page - 1 })}
              >
                Anterior
              </Button>
              <span>
                Página {filter.page} de {pages}
              </span>
              <Button
                variant="secondary"
                disabled={filter.page >= pages}
                onClick={() => setFilter({ ...filter, page: filter.page + 1 })}
              >
                Próxima
              </Button>
            </nav>
          ) : null}
        </>
      ) : (
        pending
      )}
    </>
  );
}

function NoticeCard({
  item,
  services,
}: {
  item: Notice;
  services: ReadonlyArray<readonly [string, string]>;
}) {
  const detail = encodeURIComponent(`${item.title.slice(0, 300)}\n${item.url}`);
  return (
    <li className="vj-card vj-stack">
      <h3 className="vj-card-title">{item.title}</h3>
      <p className="vj-meta">
        {[item.agency, [item.city, item.state].filter(Boolean).join("/"), item.modality]
          .filter(Boolean)
          .join(". ")}
      </p>
      <p>
        {item.valueCents ? (
          <>
            <strong>{money(item.valueCents)}</strong>.{" "}
          </>
        ) : null}
        Até {dateTime(item.closesAt)}
      </p>
      <div className="vj-inline-actions">
        <a href={item.url} target="_blank" rel="noopener noreferrer">
          Ver edital
        </a>
        {services.map(([key, label]) => (
          <a key={key} href={`/app/extrajudicial/nova?servico=${key}&detalhe=${detail}`}>
            {label}
          </a>
        ))}
      </div>
    </li>
  );
}
