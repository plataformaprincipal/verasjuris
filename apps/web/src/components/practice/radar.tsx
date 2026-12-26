"use client";

import { Alert, Button, Input, Select } from "@verasjuris/ui";
import { LEGAL_AREAS, legalAreaName } from "@verasjuris/validation";
import { useCallback } from "react";
import { practice } from "../../lib/practice";
import { usePage } from "../business/use-page";

/** Aviso diário quando entra decisão nova no assunto. Faz parte da GestaoJuris. */
export function Radar({ orgId }: { orgId: string }) {
  const { data, setData, error, busy, run } = usePage(
    useCallback(() => practice.panel(orgId), [orgId]),
  );
  if (!data) return null;
  return (
    <section className="vj-card vj-stack" aria-labelledby="radar">
      <h2 id="radar" className="vj-card-title">
        Radar de jurisprudência
      </h2>
      {error ? <Alert tone="error" title={error} /> : null}
      {data.open ? (
        <>
          <ul className="vj-rows">
            {data.radar.map((item) => (
              <li key={item.id}>
                <span>
                  {[item.terms, item.area ? legalAreaName(item.area) : null]
                    .filter(Boolean)
                    .join(", ")}
                </span>
                <Button
                  variant="ghost"
                  loading={busy === item.id}
                  onClick={() =>
                    void run(item.id, () => practice.removeRadar(orgId, item.id)).then(
                      (res) => res && setData(res),
                    )
                  }
                >
                  Remover
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="vj-filters"
            onSubmit={(event) => {
              event.preventDefault();
              const element = event.currentTarget;
              const form = new FormData(element);
              void run("add", () =>
                practice.addRadar(orgId, {
                  terms: String(form.get("terms")).trim() || null,
                  area: String(form.get("area")) || null,
                }),
              ).then((res) => {
                if (!res) return;
                setData(res);
                element.reset();
              });
            }}
          >
            <label htmlFor="d-terms">
              Palavras
              <Input id="d-terms" name="terms" maxLength={100} placeholder="Ex.: dano moral" />
            </label>
            <label htmlFor="d-area">
              Área
              <Select id="d-area" name="area" defaultValue="">
                <option value="">Todas</option>
                {LEGAL_AREAS.map((area) => (
                  <option key={area.key} value={area.key}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </label>
            <div className="vj-form-actions">
              <Button type="submit" variant="secondary" loading={busy === "add"}>
                Avisar por e-mail
              </Button>
            </div>
          </form>
          <p className="vj-hint">Um aviso por dia, só quando houver decisão nova.</p>
        </>
      ) : (
        <p>
          Receba por e-mail as decisões novas do seu assunto.{" "}
          <a href="/app/gestao">Faz parte da GestaoJuris</a>
        </p>
      )}
    </section>
  );
}
