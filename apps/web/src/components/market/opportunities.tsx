"use client";

import { Alert, Button, Input, LoadingState, Textarea } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { market, type Opportunity } from "../../lib/market";
import { cents } from "./quote-form";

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
  if (!items) {
    return error ? (
      <Alert tone="info" title={error}>
        <a href="?aba=vender">Ver meu perfil de profissional</a>
      </Alert>
    ) : (
      <LoadingState label="Carregando pedidos" />
    );
  }
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {items.length ? null : <p className="vj-meta">Nenhum pedido aberto agora.</p>}
      {items.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <h2 className="vj-card-title">{item.title}</h2>
          <p className="vj-meta">
            {[
              item.category,
              [item.city, item.state].filter(Boolean).join(", "),
              item.direct ? "pedido feito a você" : "",
              item.budgetCents ? `até ${money(item.budgetCents)}` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="vj-prewrap">{item.description}</p>
          {item.mine ? (
            <p>
              Seu orçamento: <strong>{money(item.mine.amountCents)}</strong>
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
                  Enviar orçamento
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
                {item.mine ? "Mudar orçamento" : "Enviar orçamento"}
              </Button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
