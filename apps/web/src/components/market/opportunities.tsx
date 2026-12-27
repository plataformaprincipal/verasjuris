"use client";

import { Alert, Button, Input, LoadingState, Textarea } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { market, type Opportunity } from "../../lib/market";
import { useFilters } from "./filters";
import { cents } from "./quote-form";

const filters = {
  id: "p",
  text: (item: Opportunity) => `${item.title} ${item.description} ${item.city ?? ""}`,
  choices: [
    { key: "category", label: "Categoria", of: (item: Opportunity) => item.category },
    { key: "state", label: "Estado", of: (item: Opportunity) => item.state },
    {
      key: "mine",
      label: "Proposta",
      of: (item: Opportunity) => (item.mine ? "Já enviada" : "Falta enviar"),
    },
  ],
  sorts: [
    {
      key: "high",
      label: "Maior orçamento",
      by: (a: Opportunity, b: Opportunity) => (b.budgetCents ?? 0) - (a.budgetCents ?? 0),
    },
  ],
};

export function Opportunities() {
  const [items, setItems] = useState<Opportunity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void market
      .opportunities()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setItems(res.items)));
  }, []);
  const { shown, bar } = useFilters(items, filters);
  if (!items) {
    return error ? (
      <Alert tone="info" title={error} />
    ) : (
      <LoadingState label="Carregando pedidos" />
    );
  }
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {items.length ? null : <p className="vj-meta">Nenhuma aceita agora.</p>}
      {bar}
      {shown.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <h2 className="vj-card-title">{item.title}</h2>
          <p className="vj-meta">
            {[
              item.category,
              [item.city, item.state].filter(Boolean).join(", "),
              item.budgetCents ? `até ${money(item.budgetCents)}` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="vj-prewrap">{item.description}</p>
          {item.mine ? (
            <p>
              Sua proposta: <strong>{money(item.mine.amountCents)}</strong>
            </p>
          ) : null}
          {answering === item.id ? (
            <form
              className="vj-stack vj-form-narrow"
              onSubmit={async (event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                setBusy(true);
                const res = await market.sendQuote(item.id, {
                  amountCents: cents(form.get("amount")),
                  message: form.get("message"),
                  ...(form.get("days") ? { days: Number(form.get("days")) } : {}),
                });
                setBusy(false);
                if (isApiFailure(res)) return setError(hubError(res));
                setError(null);
                setItems(res.items);
                setAnswering(null);
              }}
            >
              <label className="vj-stack" htmlFor="o-valor">
                Valor em R$
                <Input id="o-valor" name="amount" inputMode="decimal" required />
              </label>
              <label className="vj-stack" htmlFor="o-dias">
                Prazo em dias (opcional)
                <Input id="o-dias" name="days" type="number" min={1} max={365} />
              </label>
              <label className="vj-stack" htmlFor="o-texto">
                O que está incluído
                <Textarea
                  id="o-texto"
                  name="message"
                  required
                  minLength={10}
                  maxLength={6_000}
                  rows={4}
                  defaultValue={item.mine?.message ?? ""}
                />
              </label>
              <div className="vj-inline-actions">
                <Button type="submit" loading={busy}>
                  Enviar proposta
                </Button>
                <Button variant="ghost" onClick={() => setAnswering(null)}>
                  Cancelar
                </Button>
              </div>
            </form>
          ) : (
            <div>
              <Button
                variant={item.mine ? "secondary" : "primary"}
                onClick={() => setAnswering(item.id)}
              >
                {item.mine ? "Mudar proposta" : "Enviar proposta"}
              </Button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
