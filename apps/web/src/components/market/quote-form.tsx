"use client";

import { Alert, Button, Input, Select, Textarea } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { market, STATES, type Category, type MyQuote } from "../../lib/market";

export const cents = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "").trim();
  if (!text) return undefined;
  const number = Number(text.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(number) ? Math.round(number * 100) : undefined;
};

export function QuoteForm({
  offer,
  orgId,
  onDone,
  onCancel,
}: {
  offer?: { id: string; title: string };
  orgId: string;
  onDone: (items: MyQuote[]) => void;
  onCancel: () => void;
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!offer)
      void market.categories().then((res) => !isApiFailure(res) && setCategories(res.items));
  }, [offer]);
  return (
    <form
      className="vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (key: string) => String(form.get(key) ?? "").trim() || undefined;
        setBusy(true);
        const res = await market.requestQuote(orgId, {
          ...(offer ? { serviceId: offer.id } : { categoryId: text("categoryId") }),
          title: text("title"),
          description: text("description"),
          city: text("city"),
          state: text("state"),
          budgetCents: cents(form.get("budget")),
        });
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onDone(res.items);
      }}
    >
      {offer ? null : (
        <label className="vj-stack" htmlFor="q-area">
          Área
          <Select id="q-area" name="categoryId" required defaultValue="">
            <option value="" disabled>
              Escolha
            </option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      <label className="vj-stack" htmlFor="q-titulo">
        Título
        <Input
          id="q-titulo"
          name="title"
          required
          minLength={5}
          maxLength={160}
          defaultValue={offer?.title}
        />
      </label>
      <label className="vj-stack" htmlFor="q-texto">
        Do que você precisa
        <Textarea
          id="q-texto"
          name="description"
          required
          minLength={20}
          maxLength={6_000}
          rows={5}
          placeholder="Conte a situação sem nomes, CPF ou número de processo."
        />
      </label>
      <div className="vj-filters">
        <label htmlFor="q-cidade">
          Cidade (opcional)
          <Input id="q-cidade" name="city" maxLength={120} />
        </label>
        <label htmlFor="q-uf">
          Estado (opcional)
          <Select id="q-uf" name="state" defaultValue="">
            <option value="">Qualquer</option>
            {STATES.map((state) => (
              <option key={state}>{state}</option>
            ))}
          </Select>
        </label>
        <label htmlFor="q-valor">
          Até quanto quer pagar, R$ (opcional)
          <Input id="q-valor" name="budget" inputMode="decimal" />
        </label>
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy}>
          Enviar pedido
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
