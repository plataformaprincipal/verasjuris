"use client";

import { Alert, Breadcrumb, Button, Input, LoadingState, PageHeader, Select } from "@verasjuris/ui";
import { EVIDENCE_KINDS, OUTCOMES, STRATEGIC_PLANS } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { usePage } from "../../../../components/business/use-page";
import { BuyHere } from "../../../../components/practice/shared";
import { money } from "../../../../lib/integration-hub";
import { strategic } from "../../../../lib/strategic";
import { useOrgContext } from "../../../../lib/use-org-context";

const BY = {
  court: "Tribunal",
  body: "Vara, câmara ou turma",
  author: "Quem decidiu",
  class: "Tipo de decisão",
  month: "Mês",
  evidence: "Prova citada",
};
const day = (value: string | null) => value?.split("-").reverse().join("/") ?? "sem data";
const percent = (value: number) => `${(value * 100).toFixed(1).replace(".", ",")}%`;

export default function CentralPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Strategic Intelligence", href: "/app/estrategia" },
          { label: "Central de números" },
        ]}
      />
      <PageHeader
        title="Central de números"
        description="Decisões públicas já lidas aqui, com a amostra e a margem de cada número."
        actions={
          <a className="vj-button vj-button-secondary" href="/app/jurimetria">
            Jurimetria por pessoa
          </a>
        }
      />
      {orgId ? <Numbers orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Numbers({ orgId }: { orgId: string }) {
  const [query, setQuery] = useState("by=court");
  const load = useCallback(() => strategic.central(orgId, "by=court"), [orgId]);
  const { data, setData, error, busy, run, pending } = usePage(load);
  if (!data) return pending;
  const search = async (next: string) => {
    const res = await run("search", () => strategic.central(orgId, next));
    if (res) {
      setQuery(next);
      setData(res);
    }
  };
  return (
    <>
      <dl className="vj-figures">
        <div>
          <dt>Decisões na base</dt>
          <dd>{data.base.total.toLocaleString("pt-BR")}</dd>
        </div>
        <div>
          <dt>Já lidas e classificadas</dt>
          <dd>{data.base.read.toLocaleString("pt-BR")}</dd>
        </div>
        <div>
          <dt>Período</dt>
          <dd>{data.base.total ? `${day(data.base.first)} a ${day(data.base.last)}` : "Vazia"}</dd>
        </div>
      </dl>
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-card vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          const entries = [...new FormData(event.currentTarget)].filter(([, value]) => value);
          void search(new URLSearchParams(entries as Array<[string, string]>).toString());
        }}
      >
        <fieldset className="vj-plain vj-filters" disabled={!data.open}>
          <label htmlFor="c-by">
            Agrupar por
            <Select id="c-by" name="by" defaultValue="court">
              {Object.entries(BY).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
          <label htmlFor="c-court">
            Tribunal
            <Select id="c-court" name="court" defaultValue="">
              <option value="">Todos</option>
              {data.courts.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
            </Select>
          </label>
          <label htmlFor="c-subject">
            Assunto
            <Input id="c-subject" name="subject" minLength={2} maxLength={100} />
          </label>
          <label htmlFor="c-author">
            Quem decidiu
            <Input id="c-author" name="author" minLength={3} maxLength={120} />
          </label>
          <label htmlFor="c-outcome">
            Resultado
            <Select id="c-outcome" name="outcome" defaultValue="">
              <option value="">Todos</option>
              {Object.entries(OUTCOMES).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
          <label htmlFor="c-evidence">
            Prova citada
            <Select id="c-evidence" name="evidence" defaultValue="">
              <option value="">Todas</option>
              {Object.entries(EVIDENCE_KINDS).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
          <label htmlFor="c-from">
            De
            <Input id="c-from" name="from" type="date" />
          </label>
          <label htmlFor="c-to">
            Até
            <Input id="c-to" name="to" type="date" />
          </label>
        </fieldset>
        {data.open ? (
          <div className="vj-inline-actions">
            <Button type="submit" loading={busy === "search"}>
              Aplicar filtros
            </Button>
            {data.rows.length ? (
              <>
                <a
                  className="vj-button vj-button-secondary"
                  href={strategic.centralUrl(orgId, "xlsx", query)}
                >
                  Baixar em Excel
                </a>
                <a
                  className="vj-button vj-button-secondary"
                  href={strategic.centralUrl(orgId, "csv", query)}
                >
                  Baixar em CSV
                </a>
              </>
            ) : null}
          </div>
        ) : (
          <p className="vj-hint">Os filtros e a exportação fazem parte dos planos Strategic.</p>
        )}
      </form>
      {data.rows.length ? (
        <div className="vj-table-wrap">
          <table className="vj-table">
            <caption className="vj-sr-only">Números por {BY[data.by as keyof typeof BY]}</caption>
            <thead>
              <tr>
                <th scope="col">{BY[data.by as keyof typeof BY]}</th>
                <th scope="col">Decisões</th>
                <th scope="col">Decidiram o pedido</th>
                <th scope="col">Acolhimento</th>
                <th scope="col">Faixa de 95%</th>
                <th scope="col">Confiança</th>
                <th scope="col">Valor do meio</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.label}>
                  <td data-label={BY[data.by as keyof typeof BY]}>{row.label}</td>
                  <td data-label="Decisões">{row.total}</td>
                  <td data-label="Decidiram o pedido">{row.decided}</td>
                  <td data-label="Acolhimento">
                    {row.rate === null ? "Amostra pequena" : percent(row.rate)}
                  </td>
                  <td data-label="Faixa de 95%">
                    {row.low === null
                      ? "Sem cálculo"
                      : `${percent(row.low)} a ${percent(row.high!)}`}
                  </td>
                  <td data-label="Confiança">{row.confidence}</td>
                  <td data-label="Valor do meio">
                    {row.middleCents === null ? "Sem dados" : money(row.middleCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Alert tone="info" title="Nenhuma decisão lida com estes filtros">
          A base cresce a cada análise feita na plataforma, só com decisões públicas.
        </Alert>
      )}
      <p className="vj-hint">
        É a amostra que já lemos, não o total de cada tribunal. Processo em segredo não entra, e
        documento de cliente nunca vira estatística.
      </p>
      {data.open ? null : (
        <BuyHere
          orgId={orgId}
          skus={STRATEGIC_PLANS.map(([sku]) => sku)}
          onPaid={() => void search("by=court")}
        />
      )}
    </>
  );
}
