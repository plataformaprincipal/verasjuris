"use client";

import type { ReactNode } from "react";
import { money } from "../../lib/integration-hub";
import { limitText, type StoreProduct } from "../../lib/store";

export type Billing = "monthly" | "yearly";

export function BillingToggle({
  value,
  onChange,
}: {
  value: Billing;
  onChange: (v: Billing) => void;
}) {
  return (
    <fieldset className="vj-chips vj-plain">
      <legend className="vj-visually-hidden">Período de cobrança</legend>
      {(
        [
          ["monthly", "Mensal"],
          ["yearly", "Anual, 15% a menos"],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          className="vj-chip"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}

export function PlanGrid({
  products,
  billing,
  currentSku,
  action,
}: {
  products: StoreProduct[];
  billing: Billing;
  currentSku?: string | null;
  action: (product: StoreProduct) => ReactNode;
}) {
  return (
    <div className="vj-plan-grid">
      {products.map((plan) => {
        const yearly = billing === "yearly" && plan.yearlyCents;
        const price = yearly ? plan.yearlyCents! / 12 : plan.monthlyCents;
        const benefits = plan.limits.map(limitText).filter((text) => text !== null);
        return (
          <article key={plan.sku} className="vj-plan" aria-labelledby={`plan-${plan.sku}`}>
            <h3 id={`plan-${plan.sku}`}>{plan.name}</h3>
            <p className="vj-plan-price">
              {plan.proposal || price === null ? (
                <strong>Sob proposta</strong>
              ) : price === 0 ? (
                <strong>Grátis</strong>
              ) : (
                <>
                  <strong>{money(Math.round(price))}</strong> por mês
                </>
              )}
            </p>
            <p className="vj-meta">
              {yearly ? `${money(plan.yearlyCents!)} cobrados uma vez por ano` : "\u00a0"}
            </p>
            {benefits.length > 0 ? (
              <ul className="vj-plan-benefits">
                {benefits.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : (
              <p>{plan.description}</p>
            )}
            <div className="vj-plan-action">
              {currentSku === plan.sku ? (
                <span className="vj-state vj-state-success">Seu plano</span>
              ) : (
                action(plan)
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
