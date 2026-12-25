"use client";

import { Alert, Badge, EmptyState, Input, LoadingState, PageHeader, Select } from "@verasjuris/ui";
import { SUPPORT_PRIORITY, SUPPORT_STATUS } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { ThreadView } from "../../../../components/inbox/thread";
import { supportAdmin, type SupportRow } from "../../../../lib/inbox";
import { dateTime, hubError, isApiFailure } from "../../../../lib/integration-hub";

export default function AdminSupportPage() {
  const [data, setData] = useState<{
    totals: Record<string, number>;
    items: SupportRow[];
  } | null>(null);
  const [filter, setFilter] = useState({ status: "", audience: "", q: "" });
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await supportAdmin.list(filter);
    if (isApiFailure(res)) setError(hubError(res));
    else {
      setError(null);
      setData(res);
    }
  }, [filter]);
  useEffect(() => setOpen(new URLSearchParams(window.location.search).get("conversa")), []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);
  const current = data?.items.find((item) => item.id === open);
  const change = async (body: Record<string, unknown>) => {
    const res = await supportAdmin.update(open!, body);
    if (isApiFailure(res)) setError(hubError(res));
    else void load();
  };
  return (
    <div className="vj-stack">
      <PageHeader
        title="Suporte"
        description="Atendimento a clientes e a parceiros. Conversas entre cliente e profissional não aparecem aqui."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-filters">
        <label htmlFor="sp-q">
          Procurar
          <Input
            id="sp-q"
            type="search"
            value={filter.q}
            onChange={(event) => setFilter({ ...filter, q: event.target.value })}
          />
        </label>
        <label htmlFor="sp-st">
          Situação
          <Select
            id="sp-st"
            value={filter.status}
            onChange={(event) => setFilter({ ...filter, status: event.target.value })}
          >
            <option value="">Todas</option>
            {Object.entries(SUPPORT_STATUS).map(([key, label]) => (
              <option key={key} value={key}>
                {label} ({data?.totals[key] ?? 0})
              </option>
            ))}
          </Select>
        </label>
        <label htmlFor="sp-ca">
          Canal
          <Select
            id="sp-ca"
            value={filter.audience}
            onChange={(event) => setFilter({ ...filter, audience: event.target.value })}
          >
            <option value="">Todos</option>
            <option value="client">Clientes</option>
            <option value="partner">Parceiros</option>
          </Select>
        </label>
      </div>
      {!data ? <LoadingState label="Carregando atendimentos" /> : null}
      {data ? (
        <div className={`vj-inbox${open ? " is-open" : ""}`}>
          <nav aria-label="Atendimentos">
            {data.items.length ? (
              <ul>
                {data.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={open === item.id ? "true" : undefined}
                      onClick={() => setOpen(item.id)}
                    >
                      <span>
                        <strong>{item.person}</strong>{" "}
                        {item.urgent && !item.answered ? (
                          <Badge tone="error">Urgente até {dateTime(item.dueAt)}</Badge>
                        ) : item.priority === "high" ? (
                          <Badge tone="error">Alta</Badge>
                        ) : null}
                      </span>
                      <span>{item.subject}</span>
                      <span className="vj-meta">
                        {item.audience === "partner" ? "Parceiro" : "Cliente"},{" "}
                        {SUPPORT_STATUS[item.status as keyof typeof SUPPORT_STATUS]}
                        {item.assignedTo ? `, com ${item.assignedTo}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="vj-meta">Nenhum atendimento.</p>
            )}
          </nav>
          <div className="vj-inbox-main">
            {open && current ? (
              <ThreadView
                key={open}
                asTeam
                read={() => supportAdmin.read(open)}
                send={(body, media) => supportAdmin.send(open, body, media)}
                onChange={() => void load()}
                header={() => (
                  <header className="vj-inbox-head">
                    <button type="button" className="vj-link-button" onClick={() => setOpen(null)}>
                      Voltar
                    </button>
                    <div>
                      <h2 className="vj-card-title">{current.subject}</h2>
                      <p className="vj-meta">
                        {current.person}, {current.email}
                        {current.engagementId ? `. Pedido ${current.engagementId.slice(0, 8)}` : ""}
                      </p>
                    </div>
                    <Select
                      aria-label="Prioridade"
                      value={current.priority}
                      onChange={(event) => void change({ priority: event.target.value })}
                    >
                      {Object.entries(SUPPORT_PRIORITY).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      className="vj-chat-switch"
                      onClick={() => void change({ assignToMe: true })}
                    >
                      Assumir
                    </button>
                    <button
                      type="button"
                      className="vj-chat-switch"
                      onClick={() =>
                        void change({
                          status: current.status === "closed" ? "waiting_team" : "closed",
                        })
                      }
                    >
                      {current.status === "closed" ? "Reabrir" : "Encerrar"}
                    </button>
                  </header>
                )}
              />
            ) : (
              <EmptyState title="Escolha um atendimento">
                Os que esperam resposta vêm primeiro.
              </EmptyState>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
