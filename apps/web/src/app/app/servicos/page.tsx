"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { JOB_STATUS, SESSION_STATUS } from "@verasjuris/validation";
import { useMemo, useState } from "react";
import { Imports } from "../../../components/business/imports";
import { Usage } from "../../../components/business/usage";
import { usePage } from "../../../components/business/use-page";
import { services, type Job, type UsageReport } from "../../../lib/business";
import { dateTime } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

const TONE = {
  open: "info",
  delivered: "warning",
  accepted: "success",
  cancelled: "neutral",
} as const;

export default function ServicesPage() {
  const org = useOrgContext();
  const load = useMemo(() => (org.orgId ? () => services.list(org.orgId!) : null), [org.orgId]);
  const page = usePage(load);
  if (org.ready && !org.orgId) {
    return <EmptyState title="Escolha uma organização">Os serviços são da organização.</EmptyState>;
  }
  if (!page.data) return page.pending;
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Serviços" }]} />
      <PageHeader title="Serviços" description="O que você contratou e em que ponto está." />
      {page.error ? <Alert tone="error" title={page.error} /> : null}
      {page.notice ? <Alert tone="success" title={page.notice} /> : null}
      {page.data.items.length === 0 ? (
        <EmptyState title="Nenhum serviço contratado">
          <a href="/app/assinatura#servicos">Veja implantação, migração e treinamento</a>
        </EmptyState>
      ) : null}
      {page.data.items.map((job) => (
        <JobCard key={job.id} job={job} orgId={org.orgId!} page={page} />
      ))}
    </div>
  );
}

function JobCard({
  job,
  orgId,
  page,
}: {
  job: Job;
  orgId: string;
  page: ReturnType<typeof usePage<{ items: Job[] }>>;
}) {
  const [returning, setReturning] = useState(false);
  const [asking, setAsking] = useState(false);
  const [report, setReport] = useState<UsageReport | null>(null);
  const act = async (
    key: string,
    action: () => ReturnType<typeof services.list>,
    done?: string,
  ) => {
    const res = await page.run(`${job.id}${key}`, action, done);
    if (res) page.setData(res);
    return Boolean(res);
  };
  const loading = (key: string) => page.busy === `${job.id}${key}`;
  const next = job.steps.findIndex((step) => !step.doneAt);
  return (
    <article className="vj-card vj-stack" aria-labelledby={`j-${job.id}`}>
      <h2 id={`j-${job.id}`} className="vj-card-title">
        {job.title}
      </h2>
      <p>
        <span className={`vj-state vj-state-${TONE[job.status]}`}>{JOB_STATUS[job.status]}</span>
        {job.status === "open" && job.dueAt
          ? `, entrega até ${new Date(job.dueAt).toLocaleDateString("pt-BR")}`
          : ""}
      </p>
      <ol className="vj-progress-steps">
        {job.steps.map((step, index) => (
          <li
            key={step.key}
            data-state={step.doneAt ? "done" : index === next ? "current" : "todo"}
            aria-current={index === next && job.status === "open" ? "step" : undefined}
          >
            {step.label}
            {step.doneAt ? <span className="vj-visually-hidden">, feito</span> : null}
          </li>
        ))}
      </ol>

      {job.sessions
        .filter((session) => session.status !== "cancelled")
        .map((session) => (
          <div key={session.id} className="vj-stack">
            <strong>Encontro on-line: {SESSION_STATUS[session.status].toLowerCase()}</strong>
            {session.startsAt ? (
              <p>
                {dateTime(session.startsAt)}, {session.durationMinutes} minutos
              </p>
            ) : (
              <p>Você sugeriu: {session.options.map((option) => dateTime(option)).join("; ")}</p>
            )}
            {["requested", "confirmed"].includes(session.status) ? (
              <div className="vj-form-actions">
                {session.meetingUrl && session.status === "confirmed" ? (
                  <a
                    className="vj-button vj-button-primary"
                    href={session.meetingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Entrar na reunião
                  </a>
                ) : null}
                <Button
                  variant="ghost"
                  loading={loading(session.id)}
                  onClick={() => {
                    if (window.confirm("Desmarcar este encontro? Você pode sugerir outro horário."))
                      void act(
                        session.id,
                        () => services.cancel(orgId, job.id, session.id),
                        "Encontro desmarcado.",
                      );
                  }}
                >
                  Desmarcar
                </Button>
              </div>
            ) : null}
          </div>
        ))}

      {job.status === "open" && job.sessionsLeft > 0 ? (
        asking ? (
          <form
            className="vj-stack vj-form-narrow"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const options = form
                .getAll("option")
                .filter(Boolean)
                .map((value) => new Date(String(value)).toISOString());
              const ok = await act(
                "pedido",
                () => services.ask(orgId, job.id, { options, note: form.get("note") }),
                "Pedido enviado. Avisamos por e-mail quando o horário for confirmado.",
              );
              if (ok) setAsking(false);
            }}
          >
            {["Melhor horário", "Segunda opção", "Terceira opção"].map((label, index) => (
              <FormField
                key={label}
                id={`h-${job.id}-${index}`}
                label={index ? `${label} (se quiser)` : label}
              >
                <Input
                  id={`h-${job.id}-${index}`}
                  name="option"
                  type="datetime-local"
                  required={index === 0}
                />
              </FormField>
            ))}
            <FormField id={`n-${job.id}`} label="O que você quer ver (se quiser)">
              <Textarea id={`n-${job.id}`} name="note" rows={3} maxLength={1_000} />
            </FormField>
            <div className="vj-form-actions">
              <Button type="submit" loading={loading("pedido")}>
                Sugerir horários
              </Button>
              <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                Voltar
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setAsking(true)}>
              Marcar encontro ({job.sessionsLeft}{" "}
              {job.sessionsLeft === 1 ? "disponível" : "disponíveis"})
            </Button>
          </div>
        )
      ) : null}

      {job.importRows > 0 && job.status !== "cancelled" ? (
        <details open={job.status === "open"}>
          <summary>
            <strong>Planilhas</strong>, até {job.importRows.toLocaleString("pt-BR")} linhas
          </summary>
          <Imports jobId={job.id} orgId={orgId} sku={job.sku} open={job.status === "open"} />
        </details>
      ) : null}
      {report ? <Usage report={report} /> : null}

      {job.deliveryNote ? (
        <div className="vj-stack">
          <strong>Entrega</strong>
          <p className="vj-preline">{job.deliveryNote}</p>
        </div>
      ) : null}
      {job.status === "delivered" && returning ? (
        <form
          className="vj-stack vj-form-narrow"
          onSubmit={async (event) => {
            event.preventDefault();
            const reason = new FormData(event.currentTarget).get("reason");
            const ok = await act(
              "volta",
              () => services.decide(orgId, job.id, { accept: false, reason }),
              "Pedido enviado à equipe.",
            );
            if (ok) setReturning(false);
          }}
        >
          <FormField id={`r-${job.id}`} label="O que falta?">
            <Textarea
              id={`r-${job.id}`}
              name="reason"
              rows={4}
              required
              minLength={10}
              maxLength={4_000}
            />
          </FormField>
          <div className="vj-form-actions">
            <Button type="submit" loading={loading("volta")}>
              Pedir ajuste
            </Button>
            <Button type="button" variant="ghost" onClick={() => setReturning(false)}>
              Voltar
            </Button>
          </div>
        </form>
      ) : null}
      <div className="vj-form-actions">
        {job.status === "delivered" && !returning ? (
          <>
            <Button
              loading={loading("aceite")}
              onClick={() =>
                void act(
                  "aceite",
                  () => services.decide(orgId, job.id, { accept: true }),
                  "Serviço concluído. Obrigado.",
                )
              }
            >
              Está tudo certo
            </Button>
            <Button variant="secondary" onClick={() => setReturning(true)}>
              Ainda falta algo
            </Button>
          </>
        ) : null}
        {job.sku === "SRV_REVISAO_OPERACIONAL" && !report ? (
          <Button
            variant="secondary"
            loading={loading("uso")}
            onClick={() =>
              void page
                .run(`${job.id}uso`, () => services.report(orgId, job.id))
                .then((res) => res && setReport(res))
            }
          >
            Ver relatório de uso
          </Button>
        ) : null}
        {job.threadId ? (
          <a className="vj-button vj-button-ghost" href={`/app/mensagens?conversa=${job.threadId}`}>
            Conversar com a equipe
          </a>
        ) : null}
      </div>
    </article>
  );
}
