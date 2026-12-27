"use client";

import { Alert, Badge, Breadcrumb, Button, LoadingState, PageHeader } from "@verasjuris/ui";
import { NEEDS, ORDER_STAGE } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { Money } from "../../../components/market/money";
import { useFilters } from "../../../components/market/filters";
import { Needs } from "../../../components/market/needs";
import { PartnerDesk } from "../../../components/market/desk";
import { QuoteForm } from "../../../components/market/quote-form";
import { hubError, isApiFailure, money } from "../../../lib/integration-hub";
import { market, type MyQuote, type OrderRow } from "../../../lib/market";
import { useOrgContext } from "../../../lib/use-org-context";

const TABS = [
  ["ajuda", "O que você precisa"],
  ["orcamentos", "Minhas solicitações"],
  ["pedidos", "Contratados"],
  ["atender", "Atender"],
  ["ganhos", "Meus ganhos"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function MarketplacePage() {
  const { orgId } = useOrgContext();
  const [tab, setTab] = useState<Tab | null>(null);
  const [need, setNeed] = useState<string | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const wanted = query.get("aba") ?? "";
    setNeed(query.get("necessidade"));
    // Links antigos de quem vendia levam à central do parceiro.
    setTab(
      ["vender", "oportunidades"].includes(wanted)
        ? "atender"
        : (TABS.find(([key]) => key === wanted)?.[0] ?? "ajuda"),
    );
  }, []);
  function choose(next: Tab) {
    setTab(next);
    setNeed(null);
    window.history.replaceState(null, "", `?aba=${next}`);
  }
  if (!tab || !orgId) return <LoadingState label="Carregando marketplace" />;
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Marketplace" }]} />
      <PageHeader
        title="Marketplace"
        description="Conte o que precisa. A plataforma encaminha e você acompanha até a entrega."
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
      </nav>
      {tab === "ajuda" ? (
        <NeedView need={need} onAsk={() => choose("orcamentos")} orgId={orgId} />
      ) : tab === "orcamentos" ? (
        <Quotes orgId={orgId} />
      ) : tab === "pedidos" ? (
        <Orders />
      ) : tab === "atender" ? (
        <PartnerDesk />
      ) : (
        <Money />
      )}
    </div>
  );
}

function NeedView({
  need,
  orgId,
  onAsk,
}: {
  need: string | null;
  orgId: string;
  onAsk: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const found = NEEDS.find((item) => item.key === need);
  if (!found) return <Needs base="/app/marketplace?aba=ajuda&necessidade=" />;
  return (
    <section className="vj-stack">
      <h2 className="vj-section-title">{found.name}</h2>
      <p>{found.text}</p>
      <ul className="vj-bento vj-bento-tight">
        {found.actions.map((action) => (
          <li key={action.label} className="vj-tile">
            <a className="vj-tile-link" href={action.href}>
              <strong>{action.label}</strong>
              <span>Você faz agora, na plataforma</span>
            </a>
          </li>
        ))}
        <li className="vj-tile">
          <button type="button" className="vj-tile-link" onClick={() => setAsking(true)}>
            <strong>Pedir um serviço</strong>
            <span>Nós encaminhamos a um profissional conferido</span>
          </button>
        </li>
      </ul>
      {asking ? (
        <div className="vj-card">
          <QuoteForm
            orgId={orgId}
            title={found.key === "outros" ? undefined : found.name}
            onDone={onAsk}
            onCancel={() => setAsking(false)}
          />
        </div>
      ) : null}
      <p>
        <a href="/app/marketplace?aba=ajuda">Ver todos os assuntos</a>
      </p>
    </section>
  );
}

/** O que o cliente lê em cada fase do encaminhamento. */
const ROUTING: Record<string, string> = {
  searching: "Procurando um profissional.",
  offered: "Enviada a um profissional. Se ele não responder no prazo, passa ao próximo.",
  accepted: "Um profissional aceitou e está preparando a proposta.",
  no_partner: "Ainda sem profissional disponível. Nossa equipe foi avisada. Nada foi cobrado.",
  legal_hold: "Esperando a liberação do encaminhamento a advogados. Nada foi cobrado.",
};

const QUOTE_STATUS = (item: MyQuote) =>
  item.status === "cancelled"
    ? "Cancelada"
    : ["open", "receiving_proposals"].includes(item.status)
      ? item.proposals.length
        ? "Com proposta"
        : "Esperando proposta"
      : "Contratada";
const quoteFilters = {
  id: "q",
  text: (item: MyQuote) => `${item.title} ${item.description} ${item.protocol}`,
  choices: [{ key: "status", label: "Situação", of: QUOTE_STATUS }],
};
const orderFilters = {
  id: "o",
  text: (item: OrderRow) => `${item.title} ${item.with}`,
  choices: [
    { key: "status", label: "Situação", of: (item: OrderRow) => item.status },
    { key: "role", label: "Eu sou", of: (item: OrderRow) => item.role },
  ],
  names: (key: string, value: string) =>
    key === "role"
      ? value === "partner"
        ? "Profissional"
        : "Cliente"
      : (ORDER_STAGE[value as keyof typeof ORDER_STAGE]?.text ?? value),
  sorts: [
    {
      key: "high",
      label: "Maior valor",
      by: (a: OrderRow, b: OrderRow) => b.amountCents - a.amountCents,
    },
    {
      key: "low",
      label: "Menor valor",
      by: (a: OrderRow, b: OrderRow) => a.amountCents - b.amountCents,
    },
  ],
};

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
  const { shown, bar } = useFilters(items, quoteFilters);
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
          <Button onClick={() => setAdding(true)}>Nova solicitação</Button>
        </div>
      )}
      {!items && !error ? <LoadingState label="Carregando solicitações" /> : null}
      {items?.length === 0 ? <p className="vj-meta">Você ainda não fez solicitações.</p> : null}
      {bar}
      {shown.map((quote) => {
        const open = ["open", "receiving_proposals"].includes(quote.status);
        return (
          <article key={quote.id} className="vj-card vj-stack">
            <h2 className="vj-card-title">{quote.title}</h2>
            <p className="vj-meta">Protocolo {quote.protocol}</p>
            <p className="vj-prewrap">{quote.description}</p>
            <p className="vj-meta">
              {open
                ? quote.proposals.length
                  ? "Leia a proposta e decida."
                  : (ROUTING[quote.routing ?? ""] ?? "Esperando resposta.")
                : quote.status === "cancelled"
                  ? "Cancelado."
                  : "Contratado."}
            </p>
            {quote.proposals.map((item) => (
              <div key={item.id} className="vj-chat-action">
                <p>
                  <strong>{money(item.amountCents)}</strong>, {item.professional}
                  {item.registration ? ` (${item.registration})` : ""}
                  {item.deliverBy
                    ? `, até ${new Date(item.deliverBy).toLocaleDateString("pt-BR")}`
                    : ""}
                </p>
                <p className="vj-prewrap">{item.message}</p>
                {open && ["submitted", "viewed"].includes(item.status) ? (
                  <div>
                    <Button
                      onClick={async () => {
                        if (!window.confirm("Aceitar esta proposta? O próximo passo é pagar."))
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
                    if (!window.confirm("Cancelar esta solicitação?")) return;
                    const res = await market.cancelQuote(quote.id);
                    if (isApiFailure(res)) setError(hubError(res));
                    else setItems(res.items);
                  }}
                >
                  Cancelar solicitação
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
  const { shown, bar } = useFilters(items, orderFilters);
  if (error) return <Alert tone="error" title={error} />;
  if (!items) return <LoadingState label="Carregando pedidos" />;
  if (!items.length) return <p className="vj-meta">Nenhum pedido ainda.</p>;
  return (
    <>
      {bar}
      <ul className="vj-rows">
        {shown.map((item) => {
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
    </>
  );
}
