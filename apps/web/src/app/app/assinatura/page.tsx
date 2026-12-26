"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { INTERVAL_TEXT, type StoreInterval } from "@verasjuris/validation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Checkout, PayOrder } from "../../../components/store/checkout";
import { ModuleGrid } from "../../../components/store/module-grid";
import { Offers, OFFER_TYPES } from "../../../components/store/offers";
import { ProposalList, ProposalRequest } from "../../../components/store/proposals";
import { BillingToggle, PlanGrid, type Billing } from "../../../components/store/plan-grid";
import { hubError, isApiFailure, money } from "../../../lib/integration-hub";
import {
  METHOD_LABEL,
  ORDER_STATUS,
  store,
  type MyStore,
  type Proposal,
  type StoreOrder,
  type StoreProduct,
} from "../../../lib/store";
import { study, type MyStudy } from "../../../lib/study";
import { useOrgContext } from "../../../lib/use-org-context";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");

export default function SubscriptionPage() {
  const org = useOrgContext();
  const [data, setData] = useState<MyStore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [billing, setBilling] = useState<Billing>("monthly");
  const [buying, setBuying] = useState<StoreProduct | null>(null);
  const [mine, setMine] = useState<MyStudy | null>(null);
  const [asking, setAsking] = useState<StoreProduct | null>(null);
  const [accepting, setAccepting] = useState<Proposal | null>(null);
  const [paying, setPaying] = useState<StoreOrder | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const orgId = org.orgId;

  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await store.mine(orgId);
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, [orgId]);
  useEffect(() => void load(), [load]);
  // Só na chegada pelo link de Planos.
  const arrived = useRef(false);
  useEffect(() => {
    if (!data || arrived.current) return;
    arrived.current = true;
    const wanted = new URLSearchParams(window.location.search).get("plano");
    const product = data.products.find((item) => item.sku === wanted);
    if (product?.canBuy) setBuying(product);
    else if (product?.proposal) setAsking(product);
  }, [data]);

  useEffect(() => {
    if (!orgId || buying?.type !== "course") return;
    void study.mine(orgId).then((res) => !isApiFailure(res) && setMine(res));
  }, [orgId, buying]);

  const onPaid = useCallback(() => {
    setBuying(null);
    setAccepting(null);
    setPaying(null);
    setNotice("Pagamento confirmado. O acesso já está liberado.");
    void load();
  }, [load]);

  async function run(id: string, question: string, action: () => Promise<unknown>, done: string) {
    if (!window.confirm(question)) return;
    setBusy(id);
    setError(null);
    const res = await action();
    setBusy(null);
    if (isApiFailure(res as never)) setError(hubError(res as never));
    else {
      setData(res as MyStore);
      setNotice(done);
    }
  }

  if (org.ready && !orgId) {
    return <EmptyState title="Escolha uma organização">A assinatura é da organização.</EmptyState>;
  }
  if (!data || !orgId) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando assinatura" />
    );
  }
  const current = data.subscriptions.find((item) => item.type === "plan") ?? null;
  const plans = data.products.filter((item) => item.type === "plan" && !item.proposal);
  const proposals = data.products.filter((item) => item.type === "plan" && item.proposal);
  const modules = data.products.filter((item) => item.type === "ai_module");
  const owned = new Set(
    data.subscriptions.filter((item) => !item.cancelAtPeriodEnd).map((item) => item.sku),
  );
  const extras = data.products.filter(
    (item) =>
      item.type !== "plan" &&
      item.type !== "ai_module" &&
      item.type !== "course" &&
      !OFFER_TYPES.has(item.type) &&
      item.available,
  );
  const buy = (product: StoreProduct) =>
    product.free ? null : (
      <Button
        variant="primary"
        disabled={!product.canBuy}
        onClick={() => {
          setNotice(null);
          setBuying(product);
        }}
      >
        {!product.available ? "Em breve" : current ? "Mudar para este" : "Assinar"}
      </Button>
    );

  return (
    <div className="vj-hub" data-brand="keep">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Assinatura" }]} />
      <PageHeader
        title="Assinatura"
        description="Seu plano, seus limites, créditos e pagamentos."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {!data.open ? (
        <Alert tone="info" title="As vendas ainda não foram abertas">
          Por enquanto, use o plano gratuito. Nada é cobrado.
        </Alert>
      ) : null}
      {asking ? (
        <ProposalRequest
          orgId={orgId}
          product={asking}
          onClose={() => setAsking(null)}
          onDone={() => {
            setAsking(null);
            setNotice("Pedido enviado. A proposta chega no seu e-mail e aparece aqui.");
            void load();
          }}
        />
      ) : buying ? (
        <Checkout
          orgId={orgId}
          data={data}
          product={buying}
          billing={billing}
          proposal={accepting}
          discountBps={mine?.discountSkus.includes(buying.sku) ? mine.discountBps : 0}
          onClose={() => {
            setBuying(null);
            setAccepting(null);
            void load();
          }}
          onPaid={onPaid}
        />
      ) : paying ? (
        <PayOrder orgId={orgId} initial={paying} onPaid={onPaid} onClose={() => setPaying(null)} />
      ) : (
        <>
          <section className="vj-card vj-stack" aria-labelledby="atual">
            <h2 id="atual" className="vj-card-title">
              {current ? current.name : "Plano gratuito"}
            </h2>
            <ul className="vj-usage">
              {data.usage
                .filter((item) => item.limit !== null)
                .map((item) => (
                  <li key={item.key}>
                    <div>
                      <span id={`uso-${item.key}`}>
                        {item.label.charAt(0).toUpperCase() + item.label.slice(1)}
                      </span>
                      <span>
                        {item.used.toLocaleString("pt-BR")} de {item.limit!.toLocaleString("pt-BR")}
                      </span>
                    </div>
                    <progress
                      aria-labelledby={`uso-${item.key}`}
                      max={item.limit!}
                      value={Math.min(item.used, item.limit!)}
                    />
                  </li>
                ))}
            </ul>
            <p>
              Créditos avulsos de IA: <strong>{data.creditBalance.toLocaleString("pt-BR")}</strong>
            </p>
          </section>

          <ProposalList
            orgId={orgId}
            items={data.proposals}
            onChange={() => void load()}
            onAccept={(proposal) => {
              setAccepting(proposal);
              setBuying(data.products.find((item) => item.sku === proposal.sku) ?? null);
            }}
          />

          {data.subscriptions.length > 0 ? (
            <section className="vj-card vj-stack" aria-labelledby="ativas">
              <h2 id="ativas" className="vj-card-title">
                Cobranças recorrentes
              </h2>
              <ul className="vj-rows">
                {data.subscriptions.map((item) => (
                  <li key={item.id}>
                    <div>
                      <strong>
                        {item.name}
                        {item.quantity > 1 ? ` (${item.quantity})` : ""}
                      </strong>
                      <p className="vj-meta">
                        {item.cancelAtPeriodEnd
                          ? `Cancelada. Acesso até ${day(item.periodEnd)}`
                          : `${money(item.amountCents)} ${INTERVAL_TEXT[(item.interval ?? "monthly") as StoreInterval]}, ${METHOD_LABEL[item.paymentMethod] ?? ""}. Pago até ${day(item.periodEnd)}`}
                        {item.status === "past_due" ? ". Renovação em aberto" : ""}
                      </p>
                    </div>
                    {item.cancelAtPeriodEnd ? null : (
                      <Button
                        variant="ghost"
                        loading={busy === item.id}
                        onClick={() =>
                          void run(
                            item.id,
                            `Cancelar ${item.name}? Não haverá nova cobrança e o acesso continua até ${day(item.periodEnd)}.`,
                            () => store.cancel(orgId, item.id),
                            "Cancelado. Não haverá nova cobrança.",
                          )
                        }
                      >
                        Cancelar
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="vj-hub-group" aria-labelledby="planos">
            <h2 id="planos">Planos</h2>
            <BillingToggle value={billing} onChange={setBilling} />
            <PlanGrid
              products={plans}
              billing={billing}
              currentSku={
                current && !current.cancelAtPeriodEnd && current.interval === billing
                  ? current.sku
                  : null
              }
              action={buy}
            />
          </section>

          <section className="vj-hub-group" aria-labelledby="sob-medida">
            <h2 id="sob-medida">Sob medida</h2>
            <PlanGrid
              products={proposals}
              billing="monthly"
              action={(product) => (
                <Button variant="secondary" onClick={() => setAsking(product)}>
                  Pedir proposta
                </Button>
              )}
            />
          </section>

          <details className="vj-hub-group" id="especialistas">
            <summary>
              <strong>Especialistas de IA</strong>, a partir de{" "}
              {money(Math.min(...modules.map((item) => item.monthlyCents ?? Infinity)))} por mês
            </summary>
            <ModuleGrid
              products={modules}
              action={(product) =>
                owned.has(product.sku) ? (
                  <a
                    className="vj-button vj-button-primary"
                    href={`/app/juris-one?especialista=${product.sku}`}
                  >
                    Usar agora
                  </a>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={!product.canBuy}
                    onClick={() => setBuying(product)}
                  >
                    Assinar
                  </Button>
                )
              }
            />
          </details>

          {extras.length > 0 ? (
            <section className="vj-hub-group" aria-labelledby="extras">
              <h2 id="extras">Créditos e adicionais</h2>
              <div className="vj-plan-grid">
                {extras.map((item) => (
                  <article key={item.sku} className="vj-plan">
                    <h3>{item.name}</h3>
                    <p className="vj-plan-price">
                      <strong>{money(item.oneTimeCents ?? item.monthlyCents ?? 0)}</strong>
                      {item.oneTimeCents === null ? " por mês" : ""}
                    </p>
                    <p>{item.description}</p>
                    <span />
                    <div className="vj-plan-action">
                      <Button
                        variant="secondary"
                        disabled={!item.canBuy || owned.has(item.sku)}
                        onClick={() => setBuying(item)}
                      >
                        {owned.has(item.sku) ? "Ativo" : "Comprar"}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          <Offers
            products={data.products.filter((item) => item.available)}
            action={(item) =>
              owned.has(item.sku) ? (
                <span className="vj-state vj-state-success">Contratado</span>
              ) : item.proposal ? (
                <Button variant="secondary" onClick={() => setAsking(item)}>
                  Pedir proposta
                </Button>
              ) : (
                <Button variant="secondary" disabled={!item.canBuy} onClick={() => setBuying(item)}>
                  Contratar
                </Button>
              )
            }
          />

          <section className="vj-card vj-stack" aria-labelledby="historico">
            <h2 id="historico" className="vj-card-title">
              Histórico
            </h2>
            {data.orders.length === 0 ? (
              <p>Nenhum pagamento até agora.</p>
            ) : (
              <ul className="vj-rows">
                {data.orders.map((item) => {
                  const status = ORDER_STATUS[item.status] ?? ORDER_STATUS.failed!;
                  return (
                    <li key={item.id}>
                      <div>
                        <strong>{item.title}</strong>
                        <p className="vj-meta">
                          {day(item.createdAt)}, {money(item.totalCents)}
                          {item.paymentMethod ? `, ${METHOD_LABEL[item.paymentMethod] ?? ""}` : ""}
                        </p>
                        <span className={`vj-state vj-state-${status.tone}`}>{status.text}</span>
                      </div>
                      <div className="vj-form-actions">
                        {item.status === "pending_payment" ? (
                          <Button variant="secondary" onClick={() => setPaying(item)}>
                            Pagar
                          </Button>
                        ) : item.invoiceUrl && item.paidAt ? (
                          <a
                            className="vj-button vj-button-ghost"
                            href={item.invoiceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Comprovante
                          </a>
                        ) : null}
                        {item.canWithdraw ? (
                          <Button
                            variant="ghost"
                            loading={busy === item.id}
                            onClick={() =>
                              void run(
                                item.id,
                                `Desistir desta compra? Você recebe ${money(item.totalCents)} de volta e o acesso termina agora.`,
                                () => store.withdraw(orgId, item.id),
                                "Compra desfeita. O dinheiro volta pela mesma forma de pagamento.",
                              )
                            }
                          >
                            Desistir e receber de volta
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <details>
              <summary>Cancelamento e reembolso</summary>
              <p>{data.refundPolicy}</p>
            </details>
          </section>
        </>
      )}
    </div>
  );
}
