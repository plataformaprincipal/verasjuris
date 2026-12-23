"use client";

import {
  INTEGRATION_EXECUTION_STATUS_LABELS,
  INTEGRATION_REQUEST_SLA_HOURS,
  INTEGRATION_REQUEST_STATUS_LABELS,
} from "@verasjuris/types";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import {
  dateTime,
  hub,
  hubError,
  isApiFailure,
  money,
  type HubExecutionRow,
  type HubRequest,
  type HubWebhook,
} from "../../lib/integration-hub";
import { ResultView } from "./shared";

const EMPTY = {
  systemName: "",
  purpose: "",
  protocol: "unknown",
  baseUrl: "",
  docsUrl: "",
  authDescription: "",
  desiredOperations: "",
  handlesPersonalData: "",
};

export function RequestsPanel({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const [items, setItems] = useState<HubRequest[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [replies, setReplies] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const res = await hub.requests(orgId);
    if (isApiFailure(res)) setError(hubError(res));
    setItems(isApiFailure(res) ? [] : res.items);
  }, [orgId]);
  useEffect(() => void load(), [load]);

  async function act(task: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await task();
    setBusy(false);
    if (isApiFailure(res as never)) {
      setError(hubError(res as never));
      return false;
    }
    setNotice(success);
    await load();
    return true;
  }

  async function submit() {
    const optional = Object.fromEntries(
      (["baseUrl", "docsUrl", "authDescription", "desiredOperations"] as const)
        .filter((key) => form[key].trim())
        .map((key) => [key, form[key].trim()]),
    );
    const sent = await act(
      () =>
        hub.createRequest(orgId, {
          systemName: form.systemName,
          purpose: form.purpose,
          protocol: form.protocol,
          handlesPersonalData: form.handlesPersonalData === "yes",
          ...optional,
        }),
      `Solicitação enviada. A análise sai em até ${INTEGRATION_REQUEST_SLA_HOURS} horas.`,
    );
    if (sent) setForm(EMPTY);
  }

  const text = (key: keyof typeof EMPTY) => ({
    id: `req-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <div className="vj-stack">
      {canManage ? (
        <section className="vj-card">
          <form
            className="vj-stack"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <h2 className="vj-section-title">Pedir uma integração personalizada</h2>
            <p className="vj-hint">
              O pedido passa por análise técnica e de segurança em até{" "}
              {INTEGRATION_REQUEST_SLA_HOURS} horas. O uso só é liberado depois da homologação. Não
              envie senhas ou chaves aqui.
            </p>
            <FormField id="req-systemName" label="Nome do sistema">
              <Input {...text("systemName")} required />
            </FormField>
            <FormField id="req-purpose" label="O que você precisa fazer">
              <Textarea {...text("purpose")} rows={3} required minLength={10} />
            </FormField>
            <FormField id="req-protocol" label="Tipo de conexão">
              <Select {...text("protocol")}>
                <option value="unknown">Não sei</option>
                <option value="rest">API REST</option>
                <option value="graphql">GraphQL</option>
                <option value="soap">SOAP</option>
                <option value="webhook">Webhook</option>
              </Select>
            </FormField>
            <FormField id="req-baseUrl" label="Endereço da API (opcional)">
              <Input {...text("baseUrl")} type="url" placeholder="https://" />
            </FormField>
            <FormField id="req-docsUrl" label="Documentação (opcional)">
              <Input {...text("docsUrl")} type="url" placeholder="https://" />
            </FormField>
            <FormField id="req-authDescription" label="Como o sistema autentica (opcional)">
              <Input {...text("authDescription")} />
            </FormField>
            <FormField id="req-desiredOperations" label="Operações desejadas (opcional)">
              <Textarea {...text("desiredOperations")} rows={2} />
            </FormField>
            <FormField id="req-handlesPersonalData" label="Trata dados pessoais ou sigilosos?">
              <Select {...text("handlesPersonalData")} required>
                <option value="">Selecione</option>
                <option value="yes">Sim</option>
                <option value="no">Não</option>
              </Select>
            </FormField>
            <div className="vj-form-actions">
              <Button type="submit" loading={busy}>
                Enviar solicitação
              </Button>
            </div>
          </form>
        </section>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {items === null ? <LoadingState label="Carregando solicitações" /> : null}
      {items?.length === 0 ? (
        <EmptyState title="Nenhuma solicitação">Os pedidos aparecem aqui.</EmptyState>
      ) : null}
      {items?.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
            <h3 className="vj-card-title">{item.systemName}</h3>
            <Badge>{INTEGRATION_REQUEST_STATUS_LABELS[item.status]}</Badge>
          </div>
          <p>{item.purpose}</p>
          <p className="vj-meta">
            Enviada em {dateTime(item.createdAt)}
            {item.dueAt ? ` · análise até ${dateTime(item.dueAt)}` : ""}
          </p>
          <RequestHistory item={item} />
          {canManage && item.status === "needs_info" ? (
            <form
              className="vj-stack"
              onSubmit={(event) => {
                event.preventDefault();
                void act(
                  () => hub.replyRequest(orgId, item.id, replies[item.id] ?? ""),
                  "Resposta enviada.",
                );
              }}
            >
              <FormField id={`reply-${item.id}`} label="Sua resposta">
                <Textarea
                  id={`reply-${item.id}`}
                  rows={2}
                  required
                  value={replies[item.id] ?? ""}
                  onChange={(e) => setReplies({ ...replies, [item.id]: e.target.value })}
                />
              </FormField>
              <div className="vj-form-actions">
                <Button type="submit" loading={busy}>
                  Responder
                </Button>
              </div>
            </form>
          ) : null}
          {canManage && ["submitted", "in_review", "needs_info"].includes(item.status) ? (
            <div>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Cancelar o pedido de ${item.systemName}?`)) {
                    void act(() => hub.cancelRequest(orgId, item.id), "Solicitação cancelada.");
                  }
                }}
              >
                Cancelar pedido
              </Button>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}

export function RequestHistory({ item }: { item: HubRequest }) {
  if (item.history.length === 0) return null;
  return (
    <ul className="vj-stack">
      {item.history.map((entry) => (
        <li key={`${entry.at}-${entry.event}`} className="vj-hint">
          {dateTime(entry.at)} · {entry.by === "admin" ? "VerasJuris" : "Você"}: {entry.notes}
        </li>
      ))}
    </ul>
  );
}

export function HistoryPanel({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const [items, setItems] = useState<HubExecutionRow[] | null>(null);
  const [webhooks, setWebhooks] = useState<HubWebhook[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [runs, hooks] = await Promise.all([hub.executions(orgId), hub.webhooks(orgId)]);
    if (isApiFailure(runs)) setError(hubError(runs));
    setItems(isApiFailure(runs) ? [] : runs.items);
    if (!isApiFailure(hooks)) setWebhooks(hooks.items);
  }, [orgId]);
  useEffect(() => void load(), [load]);

  if (items === null) return <LoadingState label="Carregando histórico" />;
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {items.length === 0 ? (
        <EmptyState title="Nenhum uso ainda">
          Cada consulta ou envio fica registrado aqui.
        </EmptyState>
      ) : null}
      {items.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
            <strong>
              {item.connectorName} · {item.operationKey.replace(/_/g, " ")}
            </strong>
            <Badge
              tone={
                item.status === "failed"
                  ? "error"
                  : item.status === "uncertain"
                    ? "warning"
                    : "neutral"
              }
            >
              {INTEGRATION_EXECUTION_STATUS_LABELS[item.status]}
            </Badge>
          </div>
          <p className="vj-meta">
            {dateTime(item.startedAt)} · {item.credits} crédito(s)
            {item.priceCents > 0 ? ` · ${money(item.priceCents)}` : ""}
          </p>
          {item.message ? <p className="vj-hint">{item.message}</p> : null}
          <ResultView output={item.output ?? null} data={null} />
        </article>
      ))}
      {webhooks.length > 0 ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-section-title">Webhooks</h2>
          {webhooks.map((item) => (
            <div key={item.id} className="vj-inline-actions">
              <span>
                {item.connectorName} · {item.active ? "ativo" : "desativado"} · último aviso:{" "}
                {dateTime(item.lastReceivedAt)}
                {item.signed ? "" : " · sem assinatura"}
              </span>
              {canManage && item.active ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (!window.confirm("Desativar este endereço? Ele não volta a funcionar."))
                      return;
                    void hub.deactivateWebhook(orgId, item.id).then(load);
                  }}
                >
                  Desativar
                </Button>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
