"use client";

import {
  Alert,
  Breadcrumb,
  ButtonLink,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { ModuleGrid } from "../../components/store/module-grid";
import { Offers } from "../../components/store/offers";
import { BillingToggle, PlanGrid, type Billing } from "../../components/store/plan-grid";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { store, type PublicStore } from "../../lib/store";

export default function PublicPlansPage() {
  const [data, setData] = useState<PublicStore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [billing, setBilling] = useState<Billing>("monthly");
  useEffect(() => {
    void store.catalog().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setData(res);
    });
  }, []);
  const plans = data?.products.filter((item) => item.type === "plan") ?? [];
  const modules = data?.products.filter((item) => item.type === "ai_module") ?? [];
  const extras =
    data?.products.filter((item) => ["addon", "marketplace_fee"].includes(item.type)) ?? [];
  const credits = data?.products.filter((item) => item.type === "ai_credit_pack") ?? [];
  return (
    <main className="vj-page" id="conteudo">
      <div className="vj-hub">
        <Breadcrumb items={[{ label: "Início", href: "/" }, { label: "Planos" }]} />
        <PageHeader
          title="Planos"
          description="Comece grátis. Mude ou cancele quando quiser, sem multa."
        />
        {error ? (
          <ErrorState title="Não foi possível carregar os planos">{error}</ErrorState>
        ) : null}
        {!data && !error ? <LoadingState label="Carregando planos" /> : null}
        {data ? (
          <>
            {!data.open ? (
              <Alert tone="info" title="Vendas ainda não abertas">
                Crie sua conta grátis agora. Você pode mudar de plano quando as vendas abrirem.
              </Alert>
            ) : null}
            <BillingToggle value={billing} onChange={setBilling} />
            <PlanGrid
              products={plans}
              billing={billing}
              action={(plan) =>
                plan.proposal ? (
                  <ButtonLink href={`/app/assinatura?plano=${plan.sku}`} variant="secondary">
                    Pedir proposta
                  </ButtonLink>
                ) : plan.free ? (
                  <ButtonLink href="/cadastro" variant="secondary">
                    Criar conta grátis
                  </ButtonLink>
                ) : plan.canBuy ? (
                  <ButtonLink href={`/app/assinatura?plano=${plan.sku}`}>Assinar</ButtonLink>
                ) : (
                  <span className="vj-state vj-state-neutral">Em breve</span>
                )
              }
            />
            <section className="vj-hub-group" aria-labelledby="especialistas">
              <h2 id="especialistas">Especialistas de IA</h2>
              <p>Some ao seu plano só os que você usa. Funcionam também no plano grátis.</p>
              <ModuleGrid
                products={modules}
                action={(item) =>
                  item.canBuy ? (
                    <ButtonLink href={`/app/assinatura?plano=${item.sku}`} variant="secondary">
                      Assinar
                    </ButtonLink>
                  ) : (
                    <span className="vj-state vj-state-neutral">Vendas fechadas</span>
                  )
                }
              />
            </section>
            {extras.length > 0 ? (
              <section className="vj-hub-group" aria-labelledby="adicionais">
                <h2 id="adicionais">Adicionais</h2>
                <ul className="vj-rows">
                  {extras.map((item) => (
                    <li key={item.sku}>
                      <div>
                        <strong>{item.name}</strong>
                        <p>{item.description}</p>
                      </div>
                      <span>
                        {item.proposal
                          ? "Sob proposta"
                          : `${money(item.monthlyCents ?? 0)} por mês`}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <Offers
              products={data.products}
              action={(item) =>
                item.proposal || item.canBuy ? (
                  <ButtonLink href={`/app/assinatura?plano=${item.sku}`} variant="secondary">
                    {item.proposal ? "Pedir proposta" : "Contratar"}
                  </ButtonLink>
                ) : (
                  <span className="vj-state vj-state-neutral">Em breve</span>
                )
              }
            />
            {credits.length > 0 ? (
              <section className="vj-hub-group" aria-labelledby="creditos">
                <h2 id="creditos">Créditos avulsos de IA</h2>
                <ul className="vj-rows">
                  {credits.map((item) => (
                    <li key={item.sku}>
                      <strong>{item.credits?.toLocaleString("pt-BR")} créditos</strong>
                      <span>{money(item.oneTimeCents ?? 0)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <section className="vj-hub-group" aria-labelledby="condicoes">
              <h2 id="condicoes">Cancelamento e reembolso</h2>
              <p>{data.refundPolicy}</p>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
