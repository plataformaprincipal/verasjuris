"use client";

import { Alert, Button, Textarea } from "@verasjuris/ui";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { assistant, downloadUrl, type ChatMessage } from "../../lib/assistant-app";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { useOrgContext } from "../../lib/use-org-context";
import { MicButton } from "../cases/mic";
import { ActionCard } from "./action-card";
import { Markdown } from "./markdown";

const IDEAS = [
  "O que preciso resolver hoje?",
  "Resuma o que está nesta tela",
  "Crie uma tarefa para amanhã",
];

/** Agente operacional: sabe a tela aberta, busca os dados e deixa pronto para confirmar. */
export function AgentPanel() {
  const pathname = usePathname();
  const { orgId } = useOrgContext();
  const [conversation, setConversation] = useState<string | null>(null);
  const [messages, setMessages] = useState<
    Array<Pick<ChatMessage, "id" | "role" | "content"> & Partial<ChatMessage>>
  >([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const count = messages.length;
  useEffect(() => {
    if (count) end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  async function send(content: string) {
    if (!orgId || !content.trim() || busy) return;
    const id = `local-${messages.length}`;
    setBusy(true);
    setError(null);
    setText("");
    setMessages((now) => [...now, { id, role: "user", content }]);
    const res = await assistant.send(orgId, {
      ...(conversation ? { conversationId: conversation } : {}),
      content,
      ...(/^\/[a-zA-Z0-9/_-]*$/.test(pathname) ? { screen: pathname } : {}),
      idempotencyKey: crypto.randomUUID(),
    });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      setMessages((now) => now.filter((item) => item.id !== id));
      setText(content);
      return;
    }
    setConversation(res.conversationId);
    setMessages((now) => [...now, res.message]);
  }

  return (
    <>
      <div className="vj-agent-talk" aria-live="polite">
        {messages.length ? null : (
          <>
            <p>Diga o que precisa. Eu busco, preparo e você só confirma.</p>
            <div className="vj-chip-grid">
              {IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  className="vj-chip"
                  onClick={() => void send(idea)}
                >
                  {idea}
                </button>
              ))}
            </div>
          </>
        )}
        {messages.map((message) => (
          <div key={message.id} className="vj-agent-line" data-by={message.role}>
            {message.role === "user" ? (
              <p className="vj-prewrap">{message.content}</p>
            ) : (
              <Markdown text={message.content} />
            )}
            {orgId
              ? message.files?.map((file) => (
                  <p key={file.documentId}>
                    <a href={downloadUrl(orgId, file.documentId)}>Baixar {file.name}</a>
                  </p>
                ))
              : null}
            {message.links?.map((link) => (
              <p key={link.href}>
                <a href={link.href}>{link.label}</a>
              </p>
            ))}
            {orgId
              ? message.actions?.map((action) => (
                  <ActionCard
                    key={action.id}
                    orgId={orgId}
                    action={action}
                    onChange={(next) =>
                      setMessages((now) =>
                        now.map((item) =>
                          item.id === message.id
                            ? {
                                ...item,
                                actions: (item.actions ?? []).map((a) =>
                                  a.id === next.id ? next : a,
                                ),
                              }
                            : item,
                        ),
                      )
                    }
                  />
                ))
              : null}
          </div>
        ))}
        {busy ? <p className="vj-meta">Trabalhando nisso</p> : null}
        <div ref={end} />
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void send(text);
        }}
      >
        <Textarea
          aria-label="O que você precisa?"
          rows={2}
          maxLength={6000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send(text);
            }
          }}
        />
        <div className="vj-inline-actions">
          <Button type="submit" loading={busy} disabled={!text.trim() || !orgId}>
            Enviar
          </Button>
          {orgId ? (
            <MicButton
              orgId={orgId}
              onText={(value) => setText((now) => [now, value].filter(Boolean).join(" "))}
              onError={setError}
            />
          ) : null}
          <a href="/app/juris-one">Abrir completo</a>
        </div>
      </form>
    </>
  );
}
