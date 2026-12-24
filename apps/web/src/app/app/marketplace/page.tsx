"use client";

import { Alert, Badge, Breadcrumb, Button, LoadingState, PageHeader } from "@verasjuris/ui";
import { ORDER_STAGE } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { Catalog } from "../../../components/market/catalog";
import { Money } from "../../../components/market/money";
import { Opportunities } from "../../../components/market/opportunities";
import { QuoteForm } from "../../../components/market/quote-form";
import { SellerPanel } from "../../../components/market/seller";
import { hubError, isApiFailure, money } from "../../../lib/integration-hub";
import { market, type MyQuote, type OrderRow } from "../../../lib/market";
import { useOrgContext } from "../../../lib/use-org-context";

const TABS = [
  ["ofertas", "Ofertas"],
  ["orcamentos", "Meus orçamentos"],
  ["pedidos", "Pedidos"],
  ["vender", "Meus anúncios"],
  ["oportunidades", "Pedidos de clientes"],
  ["ganhos", "Meus ganhos"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function MarketplacePage() {
  const { orgId } = useOrgContext();
  const [tab, setTab] = useState<Tab | null>(null);
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("aba");
    setTab(TABS.find(([key]) => key === wanted)?.[0] ?? "ofertas");
  }, []);
  function choose(next: Tab) {
    setTab(next);
    window.history.replaceState(null, "", `?aba=${next}`);
  }
  if (!tab || !orgId) return <LoadingState label="Carregando marketplace" />;
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Marketplace" }]} />
      <PageHeader
        title="Marketplace"
        description="Contrate ou ofereça serviços, com pagamento protegido pela plataforma."
      />
      <nav className="vj-market-tabs" aria-label="Seções do marketplace">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="vj-chat-switch"
            aria-pressed={tab === key}
            onClick={() => choose(key)}
          >
            {label}
          </button>
        ))}
        <a href="/app/carrinho">Carrinho</a>
      </nav>
      {tab === "ofertas" ? (
        <Catalog signedIn />
      ) : tab === "orcamentos" ? (
        <Quotes orgId={orgId} />
      ) : tab === "pedidos" ? (
        <Orders />
      ) : tab === "vender" ? (
        <SellerPanel orgId={orgId} />
      ) : tab === "oportunidades" ? (
        <Opportunities />
      ) : (
        <Money />
      )}
    </div>
  );
}

function Quotes({ orgId }: { orgId: string }) {
  const [items, setItems] = useState<MyQuote[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    setAdding(new URLSearchParams(window.location.search).has("novo"));
    void market
      .quotes()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setItems(res.items)));
  }, []);
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {adding ? (
        <div className="vj-card">
          <QuoteForm
            orgId={orgId}
            onDone={(next) => {
              setItems(next);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </div>
      ) : (
        <div>
          <Button onClick={() => setAdding(true)}>Pedir orçamentos</Button>
        </div>
      )}
      {!items && !error ? <LoadingState label="Carregando orçamentos" /> : null}
      {items?.length === 0 ? <p className="vj-meta">Você ainda não pediu orçamentos.</p> : null}
      {items?.map((quote) => {
        const open = ["open", "receiving_proposals"].includes(quote.status);
        return (
          <article key={quote.id} className="vj-card vj-stack">
            <h2 className="vj-card-title">{quote.title}</h2>
            <p className="vj-prewrap">{quote.description}</p>
            <p className="vj-meta">
              {open
                ? quote.proposals.length
                  ? "Escolha um orçamento."
                  : quote.direct
                    ? "Esperando o profissional responder."
                    : "Esperando profissionais responderem."
                : quote.status === "cancelled"
                  ? "Cancelado."
                  : "Contratado."}
            </p>
            {quote.proposals.map((item) => (
              <div key={item.id} className="vj-chat-action">
                <p>
                  <strong>{money(item.amountCents)}</strong>, {item.professional}
                  {item.deliverBy
                    ? `, até ${new Date(item.deliverBy).toLocaleDateString("pt-BR")}`
                    : ""}
                </p>
                <p className="vj-prewrap">{item.message}</p>
                {open && ["submitted", "viewed"].includes(item.status) ? (
                  <div>
                    <Button
                      onClick={async () => {
                        if (!window.confirm("Aceitar este orçamento? O próximo passo é pagar."))
                          return;
                        const res = await market.accept(item.id);
                        if (isApiFailure(res)) setError(hubError(res));
                        else window.location.href = `/app/marketplace/pedidos/${res.id}`;
                      }}
                    >
                      Aceitar
                    </Button>
                  </div>
                ) : item.status === "accepted" ? (
                  <Badge tone="success">Aceito</Badge>
                ) : null}
              </div>
            ))}
            {open ? (
              <div>
                <Button
                  variant="ghost"
                  onClick={async () => {
                    if (!window.confirm("Cancelar este pedido de orçamento?")) return;
                    const res = await market.cancelQuote(quote.id);
                    if (isApiFailure(res)) setError(hubError(res));
                    else setItems(res.items);
                  }}
                >
                  Cancelar pedido
                </Button>
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

function Orders() {
  const [items, setItems] = useState<OrderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await market.orders();
    if (isApiFailure(res)) setError(hubError(res));
    else setItems(res.items);
  }, []);
  useEffect(() => void load(), [load]);
  if (error) return <Alert tone="error" title={error} />;
  if (!items) return <LoadingState label="Carregando pedidos" />;
  if (!items.length) return <p className="vj-meta">Nenhum pedido ainda.</p>;
  return (
    <ul className="vj-rows">
      {items.map((item) => {
        const stage = ORDER_STAGE[item.status as keyof typeof ORDER_STAGE];
        return (
          <li key={item.id}>
            <a href={`/app/marketplace/pedidos/${item.id}`}>
              <strong>{item.title}</strong>
              <span>
                {item.role === "partner" ? "Cliente" : "Profissional"}: {item.with}
              </span>
              <span className={`vj-state vj-state-${stage?.tone ?? "neutral"}`}>
                {stage?.text ?? item.status}
              </span>
              <span>
                {money(item.amountCents)}{" "}
                <span className="vj-meta">
                  {new Date(item.createdAt).toLocaleDateString("pt-BR")}
                </span>
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
