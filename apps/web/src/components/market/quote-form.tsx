"use client";

import { Alert, Button, Input, LoadingState, Select, Textarea } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { AreaOptions } from "../cases/area-options";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { market, STATES, type Category, type MyQuote } from "../../lib/market";

/** "1.250,50" → 125050. */
export function cents(value: FormDataEntryValue | null): number | undefined {
  const text = String(value ?? "")
    .replace(/[^\d,]/g, "")
    .replace(",", ".");
  return text ? Math.round(Number(text) * 100) : undefined;
}

/** Pedido ao marketplace centralizado: serviço, questionário e relato. */
export function QuoteForm({
  orgId,
  title,
  areaKey,
  onDone,
  onCancel,
}: {
  orgId: string;
  title?: string;
  areaKey?: string;
  onDone: (items: MyQuote[]) => void;
  onCancel: () => void;
}) {
  const [data, setData] = useState<{ items: Category[]; legalOpen: boolean } | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void market
      .categories()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setData(res)));
  }, []);
  if (!data) {
    return error ? <Alert tone="error" title={error} /> : <LoadingState label="Carregando" />;
  }
  const available = data.items.filter((item) => data.legalOpen || !item.regulated);
  const chosen = available.find((item) => item.id === categoryId);
  return (
    <form
      className="vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (key: string) => String(form.get(key) ?? "").trim() || undefined;
        setBusy(true);
        const res = await market.requestQuote(orgId, {
          categoryId,
          areaKey: text("area"),
          title: text("title"),
          description: text("description"),
          city: text("city"),
          state: text("state"),
          budgetCents: cents(form.get("budget")),
          answers: (chosen?.questions ?? []).flatMap((question, index) => {
            const answer = text(`q${index}`);
            return answer ? [{ question, answer }] : [];
          }),
        });
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onDone(res.items);
      }}
    >
      {data.legalOpen ? null : (
        <Alert tone="info" title="Encaminhamento a advogados ainda não disponível">
          Por enquanto, a plataforma encaminha os serviços da lista abaixo.
        </Alert>
      )}
      <label className="vj-stack" htmlFor="q-area">
        Serviço
        <Select
          id="q-area"
          required
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
        >
          <option value="" disabled>
            Escolha
          </option>
          {available.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      </label>
      {chosen?.regulated ? (
        <label className="vj-stack" htmlFor="q-direito">
          Área do direito
          <Select id="q-direito" name="area" required defaultValue={areaKey ?? ""}>
            <option value="" disabled>
              Escolha
            </option>
            <AreaOptions />
          </Select>
        </label>
      ) : null}
      <label className="vj-stack" htmlFor="q-titulo">
        Título
        <Input
          id="q-titulo"
          name="title"
          required
          minLength={5}
          maxLength={160}
          defaultValue={title}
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
      {chosen?.questions.map((question, index) => (
        <label
          key={`${chosen.id}-${question}`}
          className="vj-stack"
          htmlFor={`q-${chosen.id}-${index}`}
        >
          {question}
          <Input id={`q-${chosen.id}-${index}`} name={`q${index}`} maxLength={500} />
        </label>
      ))}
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
      <p className="vj-meta">
        O relato vai a um profissional por vez. Seu nome só aparece depois da contratação.
      </p>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy}>
          Enviar solicitação
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
