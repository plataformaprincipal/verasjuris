"use client";

import { Alert, Button } from "@verasjuris/ui";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Conversation } from "../../lib/inbox";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import type { Media } from "../../lib/media";
import type { ApiFailure } from "../../lib/types";
import { MediaList, MediaPicker } from "../media/media";
import { VoiceNote } from "../media/voice-note";

type Result = Promise<Conversation | ApiFailure>;

const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Conversa usada nos pedidos, no atendimento, nas mensagens diretas e no painel do Admin. */
export function ThreadView({
  read,
  send,
  remove,
  header,
  onChange,
  asTeam = false,
}: {
  read: () => Result;
  send: (body: string, mediaIds: string[]) => Result;
  remove?: (messageId: string) => Promise<unknown>;
  header?: (thread: Conversation["thread"]) => ReactNode;
  onChange?: () => void;
  asTeam?: boolean;
}) {
  const inputId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Conversation | null>(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Media[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const readRef = useRef(read);
  readRef.current = read;

  const load = useCallback(async () => {
    const res = await readRef.current();
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, []);
  useEffect(() => {
    void load();
    // Só busca de novo com a tela aberta.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const count = data?.items.length ?? 0;
  useEffect(() => {
    if (count) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [count]);

  async function submit() {
    if (busy || (!text.trim() && !files.length)) return;
    setBusy(true);
    setError(null);
    const res = await send(
      text.trim(),
      files.map((file) => file.id),
    );
    setBusy(false);
    if (isApiFailure(res)) return setError(hubError(res));
    setData(res);
    setText("");
    setFiles([]);
    onChange?.();
  }

  return (
    <div className="vj-thread">
      {data && header ? header(data.thread) : null}
      <div className="vj-thread-list" ref={listRef} aria-live="polite">
        {!data && !error ? <p className="vj-meta">Carregando</p> : null}
        {data && !data.items.length ? <p className="vj-meta">Nenhuma mensagem ainda.</p> : null}
        {data?.items.map((item) => {
          const mine = asTeam ? item.fromTeam : item.mine;
          return (
            <article key={item.id} className={`vj-thread-item${mine ? " is-mine" : ""}`}>
              <p className="vj-meta">
                {mine && !asTeam ? "Você" : item.author}, {when(item.createdAt)}
              </p>
              {item.deleted ? (
                <p className="vj-meta">Mensagem apagada</p>
              ) : (
                <>
                  {item.body ? <p className="vj-chat-plain">{item.body}</p> : null}
                  <MediaList items={item.attachments} />
                  {remove &&
                  item.mine &&
                  !item.fromTeam &&
                  Date.now() - Date.parse(item.createdAt) < 3_600_000 ? (
                    <button
                      type="button"
                      className="vj-link-button"
                      onClick={async () => {
                        if (!window.confirm("Apagar esta mensagem?")) return;
                        await remove(item.id);
                        void load();
                      }}
                    >
                      Apagar
                    </button>
                  ) : null}
                </>
              )}
            </article>
          );
        })}
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-chat-compose"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="vj-visually-hidden" htmlFor={inputId}>
          Mensagem
        </label>
        <textarea
          id={inputId}
          rows={2}
          maxLength={8_000}
          placeholder={
            data?.thread.status === "closed" ? "Escreva para reabrir" : "Escreva sua mensagem"
          }
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="vj-chat-compose-bar">
          <MediaPicker value={files} onChange={setFiles} onError={setError} />
          <VoiceNote onError={setError} onDone={(media) => setFiles((all) => [...all, media])} />
          <span className="vj-chat-send">
            <Button type="submit" loading={busy} disabled={!text.trim() && !files.length}>
              Enviar
            </Button>
          </span>
        </div>
      </form>
    </div>
  );
}
