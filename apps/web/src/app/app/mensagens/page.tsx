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
import { SUPPORT_STATUS } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { CallButtons } from "../../../components/inbox/calls";
import { GroupPeople, NewGroupChat } from "../../../components/inbox/group-chat";
import { ThreadView } from "../../../components/inbox/thread";
import { MediaPicker } from "../../../components/media/media";
import { inbox, type ThreadRow } from "../../../lib/inbox";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import type { Media } from "../../../lib/media";

const KINDS = [
  ["", "Todas"],
  ["order", "Pedidos"],
  ["support", "Atendimento"],
  ["direct", "Diretas"],
  ["group", "Grupos"],
] as const;

export default function MessagesPage() {
  const [data, setData] = useState<{
    items: ThreadRow[];
    partner: boolean;
    urgentMinutes: number | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [grouping, setGrouping] = useState(false);

  const load = useCallback(async () => {
    const res = await inbox.list();
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setKind(params.get("tipo") ?? "");
    setOpen(params.get("conversa"));
    setAsking(params.has("novo"));
    void load();
  }, [load]);

  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando mensagens" />
    );
  }
  const items = data.items.filter((item) => !kind || item.kind === kind);

  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Mensagens" }]} />
      <PageHeader
        title="Mensagens"
        description="Pedidos, atendimento VerasJuris e conversas da rede."
      />
      <div className="vj-inline-actions">
        {KINDS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="vj-chat-switch"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {label}
          </button>
        ))}
        <Button
          onClick={() => {
            setAsking(true);
            setGrouping(false);
            setOpen(null);
          }}
        >
          Falar com o atendimento
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setGrouping(true);
            setAsking(false);
            setOpen(null);
          }}
        >
          Conversa em grupo
        </Button>
      </div>
      <div className={`vj-inbox${open || asking || grouping ? " is-open" : ""}`}>
        <nav aria-label="Conversas">
          {items.length ? (
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={open === item.id ? "true" : undefined}
                    onClick={() => {
                      setAsking(false);
                      setGrouping(false);
                      setOpen(item.id);
                    }}
                  >
                    <span>
                      <strong>{item.with}</strong>
                      {item.unread ? (
                        <span className="vj-count" title="Não lidas">
                          {item.unread}
                        </span>
                      ) : null}
                    </span>
                    <span>{item.kind === "direct" ? item.preview : item.subject}</span>
                    <span className="vj-meta">
                      {new Date(item.lastMessageAt).toLocaleDateString("pt-BR")}
                      {item.kind === "support"
                        ? `, ${SUPPORT_STATUS[item.status as keyof typeof SUPPORT_STATUS] ?? ""}`
                        : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="vj-meta">Nenhuma conversa aqui.</p>
          )}
        </nav>
        <div className="vj-inbox-main">
          {asking ? (
            <NewSupport
              partner={data.partner}
              urgentMinutes={data.urgentMinutes}
              onCancel={() => setAsking(false)}
              onOpened={(id) => {
                setAsking(false);
                setOpen(id);
                void load();
              }}
            />
          ) : grouping ? (
            <NewGroupChat
              onCancel={() => setGrouping(false)}
              onOpened={(id) => {
                setGrouping(false);
                setOpen(id);
                void load();
              }}
            />
          ) : open ? (
            <ThreadView
              key={open}
              read={() => inbox.read(open)}
              send={(body, media) => inbox.send(open, body, media)}
              remove={(id) => inbox.remove(id)}
              onChange={() => void load()}
              header={(thread) => (
                <header className="vj-inbox-head">
                  <button type="button" className="vj-link-button" onClick={() => setOpen(null)}>
                    Voltar
                  </button>
                  <h2 className="vj-card-title">
                    {thread.kind === "direct"
                      ? data.items.find((item) => item.id === thread.id)?.with
                      : thread.subject}
                  </h2>
                  {thread.kind === "support" ? null : <CallButtons threadId={thread.id} />}
                  {thread.kind === "group" ? (
                    <GroupPeople
                      threadId={thread.id}
                      onLeft={() => {
                        setOpen(null);
                        void load();
                      }}
                    />
                  ) : null}
                  {thread.engagementId ? (
                    <a href={`/app/marketplace/pedidos/${thread.engagementId}`}>Ver pedido</a>
                  ) : null}
                  {thread.kind === "support" && thread.status !== "closed" ? (
                    <Button
                      variant="ghost"
                      onClick={async () => {
                        await inbox.close(thread.id);
                        void load();
                      }}
                    >
                      Encerrar
                    </Button>
                  ) : null}
                </header>
              )}
            />
          ) : (
            <EmptyState title="Escolha uma conversa">
              Ou fale com o atendimento VerasJuris.
            </EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}

function NewSupport({
  partner,
  urgentMinutes,
  onOpened,
  onCancel,
}: {
  partner: boolean;
  /** Só para quem tem Suporte Crítico. */
  urgentMinutes: number | null;
  onOpened: (id: string) => void;
  onCancel: () => void;
}) {
  const [files, setFiles] = useState<Media[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="vj-stack vj-form-narrow"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        const res = await inbox.support({
          audience: form.get("audience") ?? "client",
          urgent: form.has("urgent"),
          subject: form.get("subject"),
          body: form.get("body"),
          mediaIds: files.map((file) => file.id),
        });
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onOpened(res.thread.id);
      }}
    >
      <h2 className="vj-card-title">Falar com o atendimento</h2>
      {partner ? (
        <label className="vj-stack" htmlFor="s-canal">
          Você fala como
          <Select id="s-canal" name="audience" defaultValue="client">
            <option value="client">Cliente ou usuário</option>
            <option value="partner">Profissional parceiro</option>
          </Select>
        </label>
      ) : null}
      <label className="vj-stack" htmlFor="s-assunto">
        Assunto
        <Input
          id="s-assunto"
          name="subject"
          required
          minLength={3}
          maxLength={160}
          defaultValue={new URLSearchParams(window.location.search).get("assunto") ?? ""}
        />
      </label>
      <label className="vj-stack" htmlFor="s-texto">
        O que aconteceu
        <Textarea id="s-texto" name="body" required minLength={5} maxLength={8_000} rows={5} />
      </label>
      {urgentMinutes === null ? null : (
        <label className="vj-check">
          <input type="checkbox" name="urgent" />
          <span>É urgente. Primeira resposta em até {urgentMinutes} minutos.</span>
        </label>
      )}
      <p className="vj-meta">
        Não envie dados do seu processo aqui. Para isso, use a conversa com o seu advogado.
      </p>
      <MediaPicker value={files} onChange={setFiles} onError={setError} />
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy}>
          Enviar
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
