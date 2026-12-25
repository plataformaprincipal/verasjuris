"use client";

import { Alert, Button, FormField, Input, PageHeader, Textarea } from "@verasjuris/ui";
import { JOB_STATUS, SESSION_STATUS } from "@verasjuris/validation";
import { useState } from "react";
import { Imports } from "../../../../components/business/imports";
import { Usage } from "../../../../components/business/usage";
import { usePage } from "../../../../components/business/use-page";
import { servicesAdmin, type AdminJob, type UsageReport } from "../../../../lib/business";
import { dateTime } from "../../../../lib/integration-hub";

type Page = ReturnType<typeof usePage<{ items: AdminJob[] }>>;

/** Converte para o formato do campo de data e hora, no fuso de quem usa. */
const localInput = (iso: string) => {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export default function AdminServicesPage() {
  const page: Page = usePage(servicesAdmin.list);
  const [closed, setClosed] = useState(false);
  if (!page.data) return page.pending;
  const items = page.data.items.filter((job) =>
    closed
      ? ["accepted", "cancelled"].includes(job.status)
      : ["open", "delivered"].includes(job.status),
  );
  return (
    <div className="vj-hub">
      <PageHeader
        title="Serviços contratados"
        description="Trabalhos pagos. Os que vencem primeiro aparecem no alto."
      />
      {page.error ? <Alert tone="error" title={page.error} /> : null}
      <div className="vj-inline-actions">
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            className="vj-chat-switch"
            aria-pressed={closed === value}
            onClick={() => setClosed(value)}
          >
            {value ? "Encerrados" : "Em andamento"}
          </button>
        ))}
      </div>
      {items.length === 0 ? <p>Nenhum serviço aqui.</p> : null}
      {items.map((job) => (
        <JobAdmin key={job.id} job={job} page={page} />
      ))}
    </div>
  );
}

function JobAdmin({ job, page }: { job: AdminJob; page: Page }) {
  const [report, setReport] = useState<UsageReport | null>(null);
  const act = async (key: string, action: () => ReturnType<typeof servicesAdmin.list>) => {
    const res = await page.run(`${job.id}${key}`, action);
    if (res) page.setData(res);
  };
  const loading = (key: string) => page.busy === `${job.id}${key}`;
  const open = job.status === "open";
  return (
    <article className="vj-card vj-stack">
      <h2 className="vj-card-title">
        {job.title}: {job.organization}
      </h2>
      <p>
        <span
          className={`vj-state vj-state-${job.late ? "error" : open ? "info" : job.status === "accepted" ? "success" : "neutral"}`}
        >
          {job.late
            ? "Atrasado"
            : job.status === "delivered"
              ? "Entregue, espera o cliente"
              : JOB_STATUS[job.status]}
        </span>
        {job.dueAt ? `, prazo ${new Date(job.dueAt).toLocaleDateString("pt-BR")}` : ""}
        {job.email ? `, ${job.email}` : ""}
      </p>
      <fieldset className="vj-stack vj-plain" disabled={!open}>
        <legend className="vj-visually-hidden">Etapas</legend>
        {job.steps.map((step) => (
          <label key={step.key} className="vj-check">
            <input
              type="checkbox"
              checked={step.doneAt !== null}
              onChange={(event) =>
                void act("etapa", () =>
                  servicesAdmin.update(job.id, {
                    steps: [{ key: step.key, done: event.target.checked }],
                  }),
                )
              }
            />
            <span>{step.label}</span>
          </label>
        ))}
      </fieldset>
      {job.sessions
        .filter((session) => session.status !== "cancelled")
        .map((session) => (
          <div key={session.id} className="vj-stack">
            <strong>Encontro: {SESSION_STATUS[session.status].toLowerCase()}</strong>
            {session.note ? <p className="vj-preline">{session.note}</p> : null}
            {session.startsAt ? <p>{dateTime(session.startsAt)}</p> : null}
            {session.status === "requested" ? (
              <form
                className="vj-stack vj-form-narrow"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void act(session.id, () =>
                    servicesAdmin.confirm(job.id, session.id, {
                      startsAt: new Date(String(form.get("startsAt"))).toISOString(),
                      durationMinutes: Number(form.get("duration")),
                      meetingUrl: form.get("meetingUrl"),
                    }),
                  );
                }}
              >
                <p>Sugestões: {session.options.map((option) => dateTime(option)).join("; ")}</p>
                <FormField id={`q-${session.id}`} label="Dia e hora">
                  <Input
                    id={`q-${session.id}`}
                    name="startsAt"
                    type="datetime-local"
                    required
                    defaultValue={session.options[0] ? localInput(session.options[0]) : ""}
                  />
                </FormField>
                <FormField id={`d-${session.id}`} label="Duração em minutos">
                  <Input
                    id={`d-${session.id}`}
                    name="duration"
                    type="number"
                    min={15}
                    max={480}
                    defaultValue={60}
                    required
                  />
                </FormField>
                <FormField id={`u-${session.id}`} label="Link da reunião">
                  <Input
                    id={`u-${session.id}`}
                    name="meetingUrl"
                    type="url"
                    placeholder="https://"
                    required
                  />
                </FormField>
                <div>
                  <Button type="submit" loading={loading(session.id)}>
                    Confirmar encontro
                  </Button>
                </div>
              </form>
            ) : null}
            {session.status === "confirmed" ? (
              <div className="vj-form-actions">
                <Button
                  variant="secondary"
                  onClick={() =>
                    void act(session.id, () => servicesAdmin.close(job.id, session.id, true))
                  }
                >
                  Marcar como realizado
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm("Cancelar o encontro? O cliente poderá sugerir outro."))
                      void act(session.id, () => servicesAdmin.close(job.id, session.id, false));
                  }}
                >
                  Cancelar encontro
                </Button>
              </div>
            ) : null}
          </div>
        ))}
      {job.importRows > 0 ? (
        <details>
          <summary>Planilhas do cliente</summary>
          <Imports jobId={job.id} orgId={null} sku={job.sku} open={open} />
        </details>
      ) : null}
      {report ? <Usage report={report} /> : null}
      {open ? (
        <details>
          <summary>Entregar</summary>
          <form
            className="vj-stack vj-form-narrow"
            onSubmit={(event) => {
              event.preventDefault();
              const note = String(new FormData(event.currentTarget).get("note"));
              void act("entrega", () => servicesAdmin.deliver(job.id, note));
            }}
          >
            <FormField
              id={`e-${job.id}`}
              label="O que foi entregue"
              hint="O cliente recebe este texto e diz se aceita."
            >
              <Textarea
                id={`e-${job.id}`}
                name="note"
                rows={5}
                required
                minLength={10}
                maxLength={6_000}
              />
            </FormField>
            <div>
              <Button type="submit" loading={loading("entrega")}>
                Entregar ao cliente
              </Button>
            </div>
          </form>
        </details>
      ) : null}
      <div className="vj-form-actions">
        {open ? (
          <Button
            variant="secondary"
            onClick={() =>
              void act("meu", () => servicesAdmin.update(job.id, { assignToMe: true }))
            }
          >
            Assumir
          </Button>
        ) : null}
        <Button
          variant="ghost"
          onClick={() =>
            void page
              .run(`${job.id}uso`, () => servicesAdmin.report(job.id))
              .then((res) => res && setReport(res))
          }
        >
          Uso nos últimos 90 dias
        </Button>
        {job.threadId ? (
          <a className="vj-button vj-button-ghost" href={`/admin/suporte?conversa=${job.threadId}`}>
            Abrir conversa
          </a>
        ) : null}
      </div>
    </article>
  );
}
