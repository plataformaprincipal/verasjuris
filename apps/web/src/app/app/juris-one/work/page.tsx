"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { ASSISTANT_CADENCES } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { ActionCard } from "../../../../components/assistant/action-card";
import { assistant, type AgentActivity } from "../../../../lib/assistant-app";
import { hubError, isApiFailure } from "../../../../lib/integration-hub";
import { useOrgContext } from "../../../../lib/use-org-context";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default function AgentPage() {
  const { orgId, ready } = useOrgContext();
  const [data, setData] = useState<AgentActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await assistant.activity(orgId);
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, [orgId]);
  useEffect(() => void load(), [load]);

  if (ready && !orgId) {
    return (
      <EmptyState title="Escolha uma organização">O agente trabalha por organização.</EmptyState>
    );
  }
  if (!data || !orgId) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando agente" />
    );
  }

  async function apply(
    action: Promise<AgentActivity | Awaited<ReturnType<typeof assistant.activity>>>,
  ) {
    setBusy(true);
    setError(null);
    const res = await action;
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return false;
    }
    setData(res);
    return true;
  }

  const waiting = data.actions.filter((item) => item.status === "proposed");
  const history = data.actions.filter((item) => item.status !== "proposed");

  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Painel", href: "/app" },
          { label: "Juris One", href: "/app/juris-one" },
          { label: "Agente" },
        ]}
      />
      <PageHeader
        title="Agente"
        description="Ele prepara cadastros, tarefas, prazos e relatórios. Nada é alterado sem o seu sim."
      />
      {error ? <Alert tone="error" title={error} /> : null}

      <section className="vj-stack" aria-labelledby="esperando">
        <h2 id="esperando" className="vj-section-title">
          Esperando você confirmar
        </h2>
        {waiting.length ? (
          <div className="vj-chat-actions">
            {waiting.map((action) => (
              <ActionCard
                key={action.id}
                orgId={orgId}
                action={action}
                onChange={() => void load()}
              />
            ))}
          </div>
        ) : (
          <p className="vj-meta">
            Nada pendente. <a href="/app/juris-one">Peça algo ao Juris One</a>.
          </p>
        )}
      </section>

      <section className="vj-stack" aria-labelledby="rotinas">
        <h2 id="rotinas" className="vj-section-title">
          Rotinas
        </h2>
        <p className="vj-meta">
          Pedidos que rodam sozinhos no horário marcado e avisam você. Cada uma usa créditos.
        </p>
        {data.schedules.map((item) => (
          <article key={item.id} className="vj-card vj-stack">
            <h3 className="vj-card-title">{item.title}</h3>
            <p>{item.prompt}</p>
            <p className="vj-meta">
              {ASSISTANT_CADENCES[item.cadence]}, às {item.hour}h.{" "}
              {item.active ? `Próxima: ${when(item.nextRunAt)}.` : "Pausada."}
              {item.lastRunAt ? ` Última: ${when(item.lastRunAt)}.` : ""}
            </p>
            {item.lastError ? <Alert tone="warning" title={item.lastError} /> : null}
            <div className="vj-inline-actions">
              {item.conversationId ? (
                <a
                  className="vj-button vj-button-secondary"
                  href={`/app/juris-one?conversa=${item.conversationId}`}
                >
                  Ver resultado
                </a>
              ) : null}
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void apply(
                    assistant.setSchedule(orgId, item.id, item.active ? "pause" : "resume"),
                  )
                }
              >
                {item.active ? "Pausar" : "Retomar"}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Apagar a rotina "${item.title}"?`))
                    void apply(assistant.setSchedule(orgId, item.id, "delete"));
                }}
              >
                Apagar
              </Button>
            </div>
          </article>
        ))}
        {adding ? (
          <form
            className="vj-card vj-stack vj-form-narrow"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const ok = await apply(
                assistant.createSchedule(orgId, {
                  title: form.get("title"),
                  prompt: form.get("prompt"),
                  cadence: form.get("cadence"),
                  hour: Number(form.get("hour")),
                }),
              );
              if (ok) setAdding(false);
            }}
          >
            <label className="vj-stack" htmlFor="r-titulo">
              Nome
              <Input id="r-titulo" name="title" required minLength={3} maxLength={120} />
            </label>
            <label className="vj-stack" htmlFor="r-pedido">
              O que fazer
              <Textarea
                id="r-pedido"
                name="prompt"
                required
                minLength={10}
                maxLength={4_000}
                rows={4}
                placeholder="Ex.: liste os prazos e audiências dos próximos 7 dias, por urgência."
              />
            </label>
            <label className="vj-stack" htmlFor="r-cadencia">
              Quando
              <Select id="r-cadencia" name="cadence" defaultValue="weekdays">
                {Object.entries(ASSISTANT_CADENCES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="vj-stack" htmlFor="r-hora">
              Hora de Brasília
              <Select id="r-hora" name="hour" defaultValue="8">
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {hour}h
                  </option>
                ))}
              </Select>
            </label>
            <div className="vj-inline-actions">
              <Button type="submit" loading={busy}>
                Criar rotina
              </Button>
              <Button variant="ghost" onClick={() => setAdding(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setAdding(true)}>
              Nova rotina
            </Button>
          </div>
        )}
      </section>

      <section className="vj-stack" aria-labelledby="historico">
        <h2 id="historico" className="vj-section-title">
          Histórico
        </h2>
        {history.length ? (
          <div className="vj-chat-actions">
            {history.map((action) => (
              <div key={action.id}>
                <ActionCard orgId={orgId} action={action} onChange={() => void load()} />
                <p className="vj-meta">{when(action.finishedAt ?? action.createdAt)}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="vj-meta">O que o agente fizer aparece aqui.</p>
        )}
      </section>
    </div>
  );
}
