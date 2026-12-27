"use client";

import { KIT_KEYS, KITS, SERVICE_TEMPLATES } from "@verasjuris/validation";
import type { ReactNode } from "react";
import { money } from "../../lib/integration-hub";
import { limitText, type StoreProduct } from "../../lib/store";

const GROUPS = [
  ["escritorio", "Para o escritório", ["practice"]],
  ["estrategia", "Strategic Intelligence", ["strategic"]],
  ["kits", "Kits para o seu caso", ["case_kit"]],
  ["estudos", "Estudos e entendimentos", ["study"]],
  ["servicos", "Serviços feitos com você", ["service"]],
  ["api", "API para o seu sistema", ["api_package"]],
  ["empresas", "Para grandes empresas", ["enterprise", "white_label"]],
] as const;

export const OFFER_TYPES: ReadonlySet<string> = new Set(GROUPS.flatMap(([, , types]) => types));

/** Serviços, API e recursos corporativos. O texto vem do que será entregue de verdade. */
export function Offers({
  products,
  action,
}: {
  products: StoreProduct[];
  action: (product: StoreProduct) => ReactNode;
}) {
  return GROUPS.map(([id, label, types]) => {
    const items = products.filter((item) => (types as readonly string[]).includes(item.type));
    return items.length === 0 ? null : (
      <section key={id} className="vj-hub-group" aria-labelledby={id}>
        <h2 id={id}>{label}</h2>
        <div className="vj-plan-grid">
          {items.map((item) => {
            const template = SERVICE_TEMPLATES[item.sku];
            const kit = KIT_KEYS.map((key) => KITS[key]).find((entry) => entry.sku === item.sku);
            const points =
              template?.points ??
              kit?.includes ??
              item.limits
                .filter((limit) => item.type !== "study" || limit.key !== "seats")
                .map(limitText)
                .filter((text) => text);
            const price = item.oneTimeCents ?? item.monthlyCents;
            return (
              <article key={item.sku} className="vj-plan" aria-labelledby={`of-${item.sku}`}>
                <h3 id={`of-${item.sku}`}>{item.name}</h3>
                <p className="vj-plan-price">
                  {item.proposal ? (
                    <strong>Sob proposta</strong>
                  ) : (
                    <>
                      <strong>{money(price ?? 0)}</strong>
                      {item.oneTimeCents === null
                        ? item.sku === "STUDY_INSTITUICAO"
                          ? " por aluno, por mês"
                          : " por mês"
                        : ""}
                    </>
                  )}
                </p>
                <p>{item.description}</p>
                <ul className="vj-plan-benefits">
                  {points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
                <div className="vj-plan-action">{action(item)}</div>
              </article>
            );
          })}
        </div>
      </section>
    );
  });
}
