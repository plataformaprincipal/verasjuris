"use client";

import { ButtonLink } from "@verasjuris/ui";
import { STUDY_INSTITUTION_MIN } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { isApiFailure, money } from "../../lib/integration-hub";
import { store, type StoreProduct } from "../../lib/store";
import { study, type Shelf } from "../../lib/study";

/** Só aparece com botão de compra o que já foi revisado e está à venda. */
export function StudyShelf() {
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  useEffect(() => {
    void study.shelf().then((res) => !isApiFailure(res) && setShelf(res));
    void store
      .catalog()
      .then(
        (res) =>
          !isApiFailure(res) && setProducts(res.products.filter((item) => item.type === "study")),
      );
  }, []);
  if (!shelf) return null;
  const total = shelf.insights.reduce((sum, area) => sum + area.total, 0);
  return (
    <>
      <section className="vj-stack" aria-labelledby="materiais">
        <h2 id="materiais" className="vj-section-title">
          Materiais e trilhas
        </h2>
        <div className="vj-plan-grid">
          {shelf.formats.map((format) => (
            <article key={format.key} className="vj-plan" aria-labelledby={`e-${format.key}`}>
              <h3 id={`e-${format.key}`}>{format.name}</h3>
              <p className="vj-plan-price">
                <strong>{money(format.priceCents)}</strong>
              </p>
              <p>{format.text}</p>
              <ul className="vj-plan-benefits">
                {format.items.map((item) => (
                  <li key={item.id}>
                    <a href={`/educacao/cursos/${item.slug}`}>{item.title}</a>,{" "}
                    {money(item.priceCents)}
                  </li>
                ))}
              </ul>
              <div className="vj-plan-action">
                {format.items.length ? null : (
                  <span className="vj-state vj-state-neutral">Em breve</span>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
      {products.length ? (
        <section className="vj-stack" aria-labelledby="entendimentos">
          <h2 id="entendimentos" className="vj-section-title">
            Entendimentos e turmas
          </h2>
          {total ? (
            <p>
              {total.toLocaleString("pt-BR")} decisões do STJ em {shelf.insights.length} áreas, com
              fonte e link. Quem já assina pode{" "}
              <a href="/app/entendimentos">abrir os entendimentos</a>.
            </p>
          ) : null}
          <div className="vj-plan-grid">
            {products.map((item) => (
              <article key={item.sku} className="vj-plan" aria-labelledby={`p-${item.sku}`}>
                <h3 id={`p-${item.sku}`}>{item.name}</h3>
                <p className="vj-plan-price">
                  <strong>{money(item.monthlyCents ?? 0)}</strong>
                  {item.sku === "STUDY_INSTITUICAO"
                    ? ` por aluno, por mês. Mínimo de ${STUDY_INSTITUTION_MIN}`
                    : " por mês"}
                </p>
                <p>{item.description}</p>
                <span />
                <div className="vj-plan-action">
                  {item.canBuy ? (
                    <ButtonLink href={`/app/assinatura?plano=${item.sku}`} variant="secondary">
                      Assinar
                    </ButtonLink>
                  ) : (
                    <span className="vj-state vj-state-neutral">Em breve</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
