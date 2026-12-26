"use client";

import { Alert, Badge, Button, Input, LoadingState, Select } from "@verasjuris/ui";
import { legalAreaName } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { marketAdmin, type RoutingDesk } from "../../lib/market-admin";

const STATE: Record<string, readonly [string, "success" | "warning" | "info" | "error"]> = {
  searching: ["Procurando", "info"],
  offered: ["Esperando resposta", "info"],
  accepted: ["Aceita", "success"],
  no_partner: ["Sem parceiro", "error"],
  legal_hold: ["Esperando validação jurídica", "warning"],
};
const ANSWER: Record<string, string> = {
  offered: "recebeu",
  accepted: "aceitou",
  declined: "recusou",
  expired: "não respondeu",
  released: "liberada",
};
const PARTNER = {
  pending: ["Para conferir", "warning"],
  approved: ["Aprovado", "success"],
  rejected: ["Não aprovado", "neutral"],
  suspended: ["Suspenso", "error"],
} as const;
const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Supervisão do encaminhamento: a equipe acompanha, redistribui e bloqueia. */
export function Routing({ view }: { view: "routing" | "partners" | "rules" }) {
  const [data, setData] = useState<RoutingDesk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void marketAdmin
      .routing()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setData(res)));
  }, []);
  if (!data) {
    return error ? <Alert tone="error" title={error} /> : <LoadingState label="Carregando" />;
  }
  const run = async (action: Promise<Awaited<ReturnType<typeof marketAdmin.routing>>>) => {
    setSaved(false);
    const res = await action;
    if (isApiFailure(res)) return setError(hubError(res));
    setError(null);
    setData(res);
    setSaved(true);
  };
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {saved ? <Alert tone="success" title="Salvo" /> : null}
      {view === "routing" ? (
        <Requests data={data} run={run} />
      ) : view === "partners" ? (
        <Partners data={data} run={run} />
      ) : (
        <Rules data={data} run={run} />
      )}
    </div>
  );
}

type Props = {
  data: RoutingDesk;
  run: (action: Promise<Awaited<ReturnType<typeof marketAdmin.routing>>>) => Promise<void>;
};

function Requests({ data, run }: Props) {
  if (!data.requests.length) return <p className="vj-meta">Nenhuma solicitação ainda.</p>;
  return (
    <ul className="vj-rows">
      {data.requests.map((item) => {
        const [label, tone] = STATE[item.routingStatus] ?? [item.routingStatus, "info"];
        const able = data.partners.filter(
          (partner) =>
            partner.status === "approved" &&
            partner.categoryIds.includes(item.categoryId) &&
            (!item.areaKey || partner.areaKeys.includes(item.areaKey)),
        );
        return (
          <li key={item.id}>
            <div className="vj-stack">
              <strong>{item.title}</strong>
              <p className="vj-meta">
                {[item.category, item.area, item.state, when(item.createdAt)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <span className={`vj-state vj-state-${tone}`}>
                {item.status === "open" || item.status === "receiving_proposals"
                  ? label
                  : item.status === "cancelled"
                    ? "Cancelada"
                    : "Contratada"}
              </span>
              {item.history.map((step) => (
                <p key={step.at} className="vj-meta">
                  {when(step.at)}: {step.partner} {ANSWER[step.status]}
                  {step.manual ? ", encaminhada pela equipe" : ""}
                  {step.reason ? `. ${step.reason}` : ""}
                </p>
              ))}
            </div>
            {item.status === "open" ? (
              <form
                className="vj-inline-actions"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void run(marketAdmin.assign(item.id, String(form.get("partner")) || null));
                }}
              >
                <label className="vj-visually-hidden" htmlFor={`r-${item.id}`}>
                  Encaminhar a
                </label>
                <Select id={`r-${item.id}`} name="partner" defaultValue="">
                  <option value="">Procurar de novo</option>
                  {able.map((partner) => (
                    <option key={partner.userId} value={partner.userId}>
                      {partner.name} ({partner.open}/{partner.capacity})
                    </option>
                  ))}
                </Select>
                <Button type="submit" variant="secondary">
                  Encaminhar
                </Button>
              </form>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Partners({ data, run }: Props) {
  if (!data.partners.length) return <p className="vj-meta">Nenhum parceiro cadastrado.</p>;
  const review = (id: string, action: "approve" | "reject" | "suspend") => {
    const notes = action === "approve" ? "" : window.prompt("Motivo (o parceiro lê)");
    if (notes !== null) void run(marketAdmin.review(id, action, notes));
  };
  return (
    <ul className="vj-rows">
      {data.partners.map((item) => {
        const [label, tone] = PARTNER[item.status];
        return (
          <li key={item.userId}>
            <div className="vj-stack">
              <span>
                <strong>{item.name}</strong> <Badge tone={tone}>{label}</Badge>
              </span>
              <p className="vj-meta">
                {[item.profession, item.registration, item.remote ? "on-line" : "", ...item.states]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {item.areaKeys.length ? (
                <p className="vj-meta">Áreas: {item.areaKeys.map(legalAreaName).join(", ")}</p>
              ) : null}
              {item.presentation ? <p>{item.presentation}</p> : null}
              <p className="vj-meta">
                {item.open} de {item.capacity} em andamento, {item.received} recebidas, {item.late}{" "}
                sem resposta{item.available ? "" : ". Não está recebendo"}
              </p>
            </div>
            <div className="vj-inline-actions">
              {item.status === "approved" ? null : (
                <Button onClick={() => review(item.userId, "approve")}>Aprovar</Button>
              )}
              {item.status === "pending" ? (
                <Button variant="secondary" onClick={() => review(item.userId, "reject")}>
                  Recusar
                </Button>
              ) : item.status === "approved" ? (
                <Button variant="danger" onClick={() => review(item.userId, "suspend")}>
                  Suspender
                </Button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Rules({ data, run }: Props) {
  const { settings } = data;
  return (
    <form
      className="vj-card vj-stack vj-form-narrow"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(
          marketAdmin.saveRules({
            mode: settings.mode,
            auto: form.get("auto") === "on",
            responseHours: Number(form.get("hours")),
            legal: form.get("legal") === "on",
            legalReviewer: String(form.get("reviewer") ?? ""),
          }),
        );
      }}
    >
      <label className="vj-check">
        <input type="checkbox" name="auto" defaultChecked={settings.auto} />
        Encaminhar automaticamente
      </label>
      <label className="vj-stack" htmlFor="g-horas">
        Prazo para o parceiro responder, em horas
        <Input
          id="g-horas"
          name="hours"
          type="number"
          min={1}
          max={168}
          required
          defaultValue={settings.responseHours}
        />
      </label>
      <Alert tone="warning" title="Advocacia: só depois da validação jurídica">
        Uma decisão do Tribunal de Ética da OAB/SP, de 2025, tratou como captação indevida a
        plataforma que aproxima cliente e advogado. Ligue só com o parecer em mãos.
      </Alert>
      <label className="vj-check">
        <input type="checkbox" name="legal" defaultChecked={settings.legal} />
        Encaminhar casos a advogados
      </label>
      <label className="vj-stack" htmlFor="g-resp">
        Advogado que validou o modelo, com OAB
        <Input id="g-resp" name="reviewer" maxLength={200} defaultValue={settings.legalReviewer} />
      </label>
      <div>
        <Button type="submit">Salvar regras</Button>
      </div>
    </form>
  );
}
