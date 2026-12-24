"use client";

import { AI_MODULES, type AiModule } from "@verasjuris/validation";
import type { ReactNode } from "react";
import { money } from "../../lib/integration-hub";
import type { StoreProduct } from "../../lib/store";

/** Especialistas por assunto. Preço e créditos vêm da loja; o texto, do catálogo. */
export function ModuleGrid({
  products,
  action,
}: {
  products: StoreProduct[];
  action: (product: StoreProduct, item: AiModule) => ReactNode;
}) {
  const bySku = new Map(products.map((item) => [item.sku, item]));
  const groups = [...new Set(AI_MODULES.map((item) => item.group))];
  return groups.map((group) => {
    const items = AI_MODULES.filter((item) => item.group === group && bySku.has(item.sku));
    return items.length === 0 ? null : (
      <section key={group} className="vj-hub-group" aria-label={group}>
        <h3>{group}</h3>
        <div className="vj-plan-grid">
          {items.map((item) => {
            const product = bySku.get(item.sku)!;
            const credits = product.limits.find((limit) => limit.key === "ai.credits_monthly");
            return (
              <article key={item.sku} className="vj-plan" aria-labelledby={`esp-${item.sku}`}>
                <h4 id={`esp-${item.sku}`}>{item.name}</h4>
                <p className="vj-plan-price">
                  <strong>{money(product.monthlyCents ?? 0)}</strong> por mês
                </p>
                <p>{item.text}</p>
                <ul className="vj-plan-benefits">
                  {item.points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                  {credits?.value ? (
                    <li>{credits.value.toLocaleString("pt-BR")} créditos de IA por mês</li>
                  ) : null}
                </ul>
                <div className="vj-plan-action">{action(product, item)}</div>
              </article>
            );
          })}
        </div>
      </section>
    );
  });
}
