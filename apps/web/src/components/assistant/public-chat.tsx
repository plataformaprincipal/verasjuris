"use client";

import { Alert, Button, LoadingState } from "@verasjuris/ui";
import { useEffect, useId, useRef, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { publicAi, type PublicTurn } from "../../lib/public-ai";
import { useLocale } from "../locale-provider";
import { Markdown } from "./markdown";

/** Conversa grátis para quem ainda não tem conta. O limite diário é do servidor. */
export function PublicChat({ ideas = [] }: { ideas?: string[] }) {
  const { locale } = useLocale();
  const inputId = useId();
  const endRef = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<Array<PublicTurn & { id: number }>>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const count = turns.length;
  useEffect(() => {
    if (count) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [count]);

  async function send(content: string) {
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    setText("");
    const history = turns.map(({ role, content: said }) => ({ role, content: said }));
    setTurns((now) => [...now, { id: now.length, role: "user", content }]);
    const res = await publicAi.chat(content, history, locale);
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      setTurns((now) => now.slice(0, -1));
      setText(content);
      return;
    }
    setLeft(res.remainingToday);
    setTurns((now) => [...now, { id: now.length, role: "assistant", content: res.reply }]);
  }

  return (
    <div className="vj-stack">
      {turns.length ? (
        <div className="vj-public-chat" aria-live="polite">
          {turns.map((turn) => (
            <article key={turn.id} className={`vj-chat-message vj-chat-${turn.role}`}>
              {turn.role === "user" ? (
                <p className="vj-chat-plain">{turn.content}</p>
              ) : (
                <Markdown text={turn.content} />
              )}
            </article>
          ))}
          <div ref={endRef} />
        </div>
      ) : (
        <div className="vj-inline-actions">
          {ideas.map((idea) => (
            <button
              key={idea}
              type="button"
              className="vj-chat-switch"
              onClick={() => void send(idea)}
            >
              {idea}
            </button>
          ))}
        </div>
      )}
      {busy ? <LoadingState label="Escrevendo a resposta" /> : null}
      {error ? (
        <Alert tone="warning" title={error}>
          <a href="/cadastro">Criar conta grátis</a>
        </Alert>
      ) : null}
      <form
        className="vj-chat-compose"
        onSubmit={(event) => {
          event.preventDefault();
          void send(text.trim());
        }}
      >
        <label className="vj-visually-hidden" htmlFor={inputId}>
          Sua pergunta
        </label>
        <textarea
          id={inputId}
          rows={2}
          maxLength={2_000}
          placeholder="Escreva sua dúvida"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send(text.trim());
            }
          }}
        />
        <div className="vj-chat-compose-bar">
          <span className="vj-meta">
            {left === null
              ? "Grátis, com limite por dia. Não envie dados pessoais."
              : `Restam ${left} hoje.`}
          </span>
          <span className="vj-chat-send">
            <Button type="submit" disabled={!text.trim() || busy}>
              Enviar
            </Button>
          </span>
        </div>
      </form>
      <p className="vj-meta">A IA pode errar e não substitui um advogado.</p>
    </div>
  );
}
