"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  ButtonLink,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { LEGAL_AREAS, legalAreaName } from "@verasjuris/validation";
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Radar } from "../../../components/practice/radar";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import { study, type InsightPage } from "../../../lib/study";
import { useOrgContext } from "../../../lib/use-org-context";

/** Um campo por área contratada. */
const SLOTS = LEGAL_AREAS.map((_area, index) => `Área-${index + 1}`);

export default function InsightsPage() {
  const { orgId } = useOrgContext();
  const [data, setData] = useState<InsightPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<{ area?: string; q?: string; page: number }>({ page: 1 });
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const total = [...counts.values()].reduce((sum, item) => sum + item, 0);
  useEffect(() => {
    void study
      .shelf()
      .then(
        (res) =>
          !isApiFailure(res) &&
          setCounts(new Map(res.insights.map((area) => [area.key, area.total]))),
      );
  }, []);
  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await study.insights(orgId, query);
    if (isApiFailure(res)) return setError(hubError(res));
    setError(null);
    setData(res);
  }, [orgId, query]);
  useEffect(() => void load(), [load]);
  if (!orgId || (!data && !error)) return <LoadingState label="Carregando entendimentos" />;
  const access = data?.access;
  const subscribed = access && (access.all || access.limit > 0);
  const areas = LEGAL_AREAS.filter((area) => access?.all || access?.chosen.includes(area.key));
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Entendimentos" }]} />
      <PageHeader
        title="Entendimentos"
        description="Decisões novas do STJ por área, com o texto oficial da ementa e o link do processo."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {access && !subscribed ? (
        <section className="vj-card vj-stack">
          <p>
            {total
              ? `${total.toLocaleString("pt-BR")} decisões para ler e pesquisar. Assine uma área ou todas.`
              : "Em breve. Estamos reunindo as primeiras decisões."}
          </p>
          <div className="vj-inline-actions" hidden={!total}>
            <ButtonLink href="/app/assinatura?plano=STUDY_ENT_AREA">Uma área</ButtonLink>
            <ButtonLink href="/app/assinatura?plano=STUDY_ENT_TODAS" variant="secondary">
              Todas as áreas
            </ButtonLink>
          </div>
        </section>
      ) : null}
      {access && !access.all && access.limit > 0 ? (
        <form
          className="vj-card vj-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const chosen = new FormData(event.currentTarget).getAll("area").map(String);
            const res = await study.chooseAreas(orgId, [...new Set(chosen.filter(Boolean))]);
            if (isApiFailure(res)) setError(hubError(res));
            else setQuery({ page: 1 });
          }}
        >
          <h2 className="vj-card-title">
            {access.limit === 1 ? "Sua área" : `Suas ${access.limit} áreas`}
          </h2>
          <div className="vj-filters">
            {SLOTS.slice(0, access.limit).map((slot, index) => (
              <label key={slot} htmlFor={slot}>
                {slot.replace("-", " ")}
                <Select id={slot} name="area" defaultValue={access.chosen[index] ?? ""}>
                  <option value="">Escolha</option>
                  {LEGAL_AREAS.map((area) => (
                    <option key={area.key} value={area.key}>
                      {area.name} ({counts.get(area.key) ?? 0})
                    </option>
                  ))}
                </Select>
              </label>
            ))}
          </div>
          <div>
            <Button type="submit" variant="secondary">
              Salvar
            </Button>
          </div>
        </form>
      ) : null}
      {subscribed && areas.length ? (
        <form
          className="vj-filters"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const area = String(form.get("area") ?? "");
            const q = String(form.get("q") ?? "").trim();
            setQuery({ page: 1, ...(area ? { area } : {}), ...(q ? { q } : {}) });
          }}
        >
          <label htmlFor="e-q">
            Procurar
            <Input id="e-q" name="q" minLength={3} maxLength={100} />
          </label>
          <label htmlFor="e-area">
            Área
            <Select id="e-area" name="area" defaultValue="">
              <option value="">Todas</option>
              {areas.map((area) => (
                <option key={area.key} value={area.key}>
                  {area.name}
                </option>
              ))}
            </Select>
          </label>
          <div className="vj-form-actions">
            <Button type="submit">Procurar</Button>
          </div>
        </form>
      ) : null}
      <Radar orgId={orgId} />
      {data?.items.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <h2 className="vj-card-title">{item.title}</h2>
          <p className="vj-meta">
            {[
              legalAreaName(item.areaKey),
              item.court,
              item.rapporteur && `Rel. ${item.rapporteur}`,
              item.decidedOn.split("-").reverse().join("/"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {item.thesis ? <p>{item.thesis}</p> : null}
          <details>
            <summary>Ler a ementa</summary>
            <p className="vj-prewrap">{item.summary}</p>
          </details>
          <p>
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              Ver no STJ <ExternalLink size={14} aria-hidden="true" />
              <span className="vj-visually-hidden">(abre em nova aba)</span>
            </a>
          </p>
        </article>
      ))}
      {subscribed && areas.length && data?.items.length === 0 ? (
        <p className="vj-meta">Nada encontrado.</p>
      ) : null}
      {data && (query.page > 1 || data.more) ? (
        <div className="vj-inline-actions">
          <Button
            variant="secondary"
            disabled={query.page === 1}
            onClick={() => setQuery({ ...query, page: query.page - 1 })}
          >
            Anteriores
          </Button>
          <Button
            variant="secondary"
            disabled={!data.more}
            onClick={() => setQuery({ ...query, page: query.page + 1 })}
          >
            Próximas
          </Button>
        </div>
      ) : null}
      {subscribed ? (
        <p className="vj-hint">
          Fonte: dados abertos do STJ (licença CC-BY). A separação por área é automática; confira o
          inteiro teor antes de citar.
        </p>
      ) : null}
    </div>
  );
}
