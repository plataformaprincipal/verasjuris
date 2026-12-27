"use client";

import { Alert, Button, LoadingState } from "@verasjuris/ui";
import { Accessibility, Bell, Bot, MessageSquare } from "lucide-react";
import { useEffect, useState } from "react";
import { OPEN_A11Y_EVENT } from "./accessibility-panel";
import { OPEN_AGENT_EVENT } from "./verasjuris-assistant";
import { api, hubError, isApiFailure } from "../lib/integration-hub";

type Counts = { notices: number; messages: number };
type Notice = {
  id: string;
  title: string;
  message: string;
  href: string | null;
  read: boolean;
  at: string;
};

const badge = (value: number) =>
  value ? <span className="vj-count">{value > 99 ? "99+" : value}</span> : null;

/** Sino e mensagens no topo. Confere a cada minuto, só com a tela aberta. */
export function TopBell() {
  const [counts, setCounts] = useState<Counts>({ notices: 0, messages: 0 });
  useEffect(() => {
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await api<Counts>("/notices/count");
      if (!isApiFailure(res)) setCounts(res);
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <>
      <button
        type="button"
        className="vj-top-link"
        aria-label="Agente operacional"
        title="Agente operacional"
        onClick={() => window.dispatchEvent(new Event(OPEN_AGENT_EVENT))}
      >
        <Bot size={20} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="vj-top-link"
        aria-label="Acessibilidade"
        onClick={() => window.dispatchEvent(new Event(OPEN_A11Y_EVENT))}
      >
        <Accessibility size={20} aria-hidden="true" />
      </button>
      <a
        className="vj-top-link"
        href="/app/mensagens"
        aria-label={`Mensagens, ${counts.messages} não lidas`}
      >
        <MessageSquare size={20} aria-hidden="true" />
        {badge(counts.messages)}
      </a>
      <a
        className="vj-top-link"
        href="/app/avisos"
        aria-label={`Avisos, ${counts.notices} não lidos`}
      >
        <Bell size={20} aria-hidden="true" />
        {badge(counts.notices)}
      </a>
    </>
  );
}

export function NoticeList({ limit }: { limit?: number }) {
  const [items, setItems] = useState<Notice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<{ items: Notice[] }>("/notices").then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setItems(res.items);
    });
  }, []);
  if (!items) {
    return error ? (
      <Alert tone="error" title={error} />
    ) : (
      <LoadingState label="Carregando avisos" />
    );
  }
  if (!items.length) return <p className="vj-meta">Nenhum aviso.</p>;
  return (
    <div className="vj-stack">
      {!limit && items.some((item) => !item.read) ? (
        <div>
          <Button
            variant="secondary"
            onClick={async () => {
              const res = await api("/notices/read", "POST", {});
              if (!isApiFailure(res)) setItems(items.map((item) => ({ ...item, read: true })));
            }}
          >
            Marcar tudo como lido
          </Button>
        </div>
      ) : null}
      <ul className="vj-notices">
        {(limit ? items.slice(0, limit) : items).map((item) => (
          <li key={item.id} className={item.read ? undefined : "is-new"}>
            {item.href ? <a href={item.href}>{item.title}</a> : <strong>{item.title}</strong>}
            {item.read ? null : <span className="vj-visually-hidden">Novo</span>}
            <span>{item.message}</span>
            <span className="vj-meta">
              {new Date(item.at).toLocaleString("pt-BR", {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
