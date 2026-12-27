"use client";

import {
  Alert,
  Badge,
  Breadcrumb,
  Button,
  Dialog,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { OPPORTUNITY_STATUS, type OpportunityStatus } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { usePage } from "../../../../components/business/use-page";
import { cents } from "../../../../components/market/quote-form";
import { money } from "../../../../lib/integration-hub";
import { strategic, type Opportunity } from "../../../../lib/strategic";
import { useOrgContext } from "../../../../lib/use-org-context";

const RISK = { baixo: "Risco baixo", medio: "Risco médio", alto: "Risco alto" };
const MONEY = [
  ["potentialCents", "Potencial"],
  ["recognizedCents", "Reconhecido"],
  ["receivedCents", "Recebido"],
  ["feeCents", "Honorários contratados"],
] as const;

export default function OpportunitiesPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Strategic Intelligence", href: "/app/estrategia" },
          { label: "Oportunidades" },
        ]}
      />
      <PageHeader
        title="Oportunidades econômicas"
        description="Do achado ao recebimento, sem misturar o que é possível com o que já entrou."
      />
      {orgId ? <Board orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Board({ orgId }: { orgId: string }) {
  const load = useCallback(() => strategic.opportunities(orgId), [orgId]);
  const { data, setData, error, busy, run, pending } = usePage(load);
  const [editing, setEditing] = useState<Opportunity | "new" | null>(null);
  const [status, setStatus] = useState("");
  if (!data) return pending;
  const current = editing === "new" ? null : editing;
  const shown = data.items.filter((item) => !status || item.status === status);
  return (
    <>
      <dl className="vj-figures">
        <div>
          <dt>Potencial, ainda sem decisão</dt>
          <dd>{money(data.total.potential)}</dd>
        </div>
        <div>
          <dt>Reconhecido em decisão ou acordo</dt>
          <dd>{money(data.total.recognized)}</dd>
        </div>
        <div>
          <dt>Recebido</dt>
          <dd>{money(data.total.received)}</dd>
        </div>
        <div>
          <dt>Honorários contratados</dt>
          <dd>{money(data.total.fee)}</dd>
        </div>
      </dl>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <label htmlFor="o-status">
          Situação{" "}
          <Select id="o-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todas</option>
            {Object.entries(OPPORTUNITY_STATUS).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        <Button onClick={() => setEditing("new")}>Lançar oportunidade</Button>
      </div>
      {shown.length ? (
        <ul className="vj-rows vj-card">
          {shown.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <p className="vj-meta">
                  {[
                    item.tool,
                    RISK[item.risk],
                    item.dueOn && `até ${item.dueOn.split("-").reverse().join("/")}`,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
                {item.basis ? <p>{item.basis}</p> : null}
                {item.recordId ? (
                  <p>
                    <a href={`/app/estrategia/${item.recordId}`}>Ver a análise</a>
                  </p>
                ) : null}
              </div>
              <div className="vj-inline-actions">
                <span>
                  {item.potentialCents === null ? "Valor a calcular" : money(item.potentialCents)}
                </span>
                <Badge
                  tone={
                    item.status === "recebido"
                      ? "success"
                      : item.status === "descartado"
                        ? "neutral"
                        : "warning"
                  }
                >
                  {OPPORTUNITY_STATUS[item.status as OpportunityStatus] ?? item.status}
                </Badge>
                <Button variant="secondary" onClick={() => setEditing(item)}>
                  Atualizar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Alert tone="info" title="Nada por aqui ainda">
          As análises de direitos, tributos, INSS e patrimônio enchem este painel.
        </Alert>
      )}
      <Dialog
        open={editing !== null}
        title={current ? "Atualizar oportunidade" : "Lançar oportunidade"}
        onClose={() => setEditing(null)}
      >
        <form
          key={current?.id ?? "new"}
          className="vj-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<
              string,
              string
            >;
            const res = await run("save", () =>
              strategic.saveOpportunity(orgId, current?.id ?? null, {
                title: form.title,
                basis: form.basis,
                risk: form.risk,
                status: form.status,
                dueOn: form.dueOn || null,
                ...Object.fromEntries(
                  MONEY.map(([key]) => [key, form[key] ? cents(form[key]) : null]),
                ),
              }),
            );
            if (res) {
              setData(res);
              setEditing(null);
            }
          }}
        >
          <FormField id="o-title" label="O que é">
            <Input
              id="o-title"
              name="title"
              required
              minLength={3}
              maxLength={200}
              defaultValue={current?.title}
            />
          </FormField>
          <FormField id="o-basis" label="Fundamento">
            <Textarea
              id="o-basis"
              name="basis"
              rows={2}
              maxLength={1000}
              defaultValue={current?.basis}
            />
          </FormField>
          <div className="vj-filters">
            <label htmlFor="o-st">
              Situação
              <Select id="o-st" name="status" defaultValue={current?.status ?? "potencial"}>
                {Object.entries(OPPORTUNITY_STATUS).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </Select>
            </label>
            <label htmlFor="o-risk">
              Risco
              <Select id="o-risk" name="risk" defaultValue={current?.risk ?? "medio"}>
                {Object.entries(RISK).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </Select>
            </label>
            <label htmlFor="o-due">
              Prazo
              <Input id="o-due" name="dueOn" type="date" defaultValue={current?.dueOn ?? ""} />
            </label>
            {MONEY.map(([key, name]) => (
              <label key={key} htmlFor={`o-${key}`}>
                {name} (R$)
                <Input
                  id={`o-${key}`}
                  name={key}
                  inputMode="decimal"
                  defaultValue={
                    current?.[key] === null || !current
                      ? ""
                      : (current[key] / 100).toFixed(2).replace(".", ",")
                  }
                />
              </label>
            ))}
          </div>
          <div className="vj-inline-actions">
            <Button type="submit" loading={busy === "save"}>
              Salvar
            </Button>
            {current ? (
              <Button
                type="button"
                variant="ghost"
                onClick={async () => {
                  if (!window.confirm("Apagar esta oportunidade?")) return;
                  const res = await run("save", () =>
                    strategic.removeOpportunity(orgId, current.id),
                  );
                  if (res) {
                    setData(res);
                    setEditing(null);
                  }
                }}
              >
                Apagar
              </Button>
            ) : null}
          </div>
        </form>
      </Dialog>
      <p className="vj-hint">Controle interno. A plataforma não cobra nada sobre estes valores.</p>
    </>
  );
}
