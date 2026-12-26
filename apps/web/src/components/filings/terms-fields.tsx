"use client";

import { FormField, Input, Select } from "@verasjuris/ui";
import { FILING_PROFESSIONALS, SHARE_BASES, type FilingTerms } from "@verasjuris/validation";
import { useState } from "react";
import { cents } from "../market/quote-form";

const reais = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : (value / 100).toFixed(2).replace(".", ",");

/** Preço, percentual e quem assina: os mesmos campos no catálogo e no orçamento. */
export function TermsFields({ terms }: { terms: FilingTerms | null }) {
  const [base, setBase] = useState(terms?.shareBase ?? "gain");
  const [who, setWho] = useState(terms?.professional ?? "none");
  const lawyer = who === "advogado";
  const shared = base !== "none" && !lawyer;
  return (
    <>
      <FormField id="x-who" label="Quem assina">
        <Select
          id="x-who"
          name="professional"
          value={who}
          onChange={(e) => setWho(e.target.value as typeof who)}
        >
          {Object.entries(FILING_PROFESSIONALS).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField
        id="x-fixed"
        label="Preço fixo, em R$"
        hint="Vazio: sob orçamento. Zero: só o percentual."
      >
        <Input
          id="x-fixed"
          name="fixed"
          inputMode="decimal"
          defaultValue={reais(terms?.fixedCents)}
        />
      </FormField>
      {lawyer ? (
        <p className="vj-hint">
          Serviço de advogado não tem percentual para a plataforma. É regra da OAB.
        </p>
      ) : (
        <FormField id="x-base" label="Percentual sobre">
          <Select
            id="x-base"
            name="shareBase"
            value={base}
            onChange={(e) => setBase(e.target.value as typeof base)}
          >
            {Object.entries(SHARE_BASES).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      {shared ? (
        <div className="vj-filters">
          <label htmlFor="x-bps">
            Percentual, em %
            <Input
              id="x-bps"
              name="share"
              type="number"
              min={0}
              max={50}
              step={0.1}
              defaultValue={(terms?.shareBps ?? 1_000) / 100}
            />
          </label>
          <label htmlFor="x-min">
            Mínimo, em R$
            <Input
              id="x-min"
              name="min"
              inputMode="decimal"
              defaultValue={reais(terms?.minCents)}
            />
          </label>
          <label htmlFor="x-cap">
            Máximo, em R$
            <Input
              id="x-cap"
              name="cap"
              inputMode="decimal"
              defaultValue={reais(terms?.capCents)}
            />
          </label>
        </div>
      ) : null}
    </>
  );
}

export function readTerms(form: FormData): FilingTerms {
  const professional = form.get("professional") as FilingTerms["professional"];
  const shareBase = (form.get("shareBase") ?? "none") as FilingTerms["shareBase"];
  const amount = (name: string) => (form.get(name) ? (cents(form.get(name)) ?? null) : null);
  return {
    professional,
    shareBase,
    fixedCents: amount("fixed"),
    shareBps: shareBase === "none" ? 0 : Math.round(Number(form.get("share") ?? 0) * 100),
    minCents: amount("min"),
    capCents: amount("cap"),
  };
}
export const readLines = (value: FormDataEntryValue | null) =>
  String(value ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
