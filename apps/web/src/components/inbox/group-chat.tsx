"use client";

import { Alert, Button, Input, LoadingState } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { inbox } from "../../lib/inbox";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { network, type Person } from "../../lib/network";

/** Conexões aceitas: são as pessoas que podem ser convidadas sem mais nada. */
function useFriends() {
  const [friends, setFriends] = useState<Person[] | null>(null);
  useEffect(() => {
    void network
      .connections()
      .then((res) =>
        setFriends(
          isApiFailure(res)
            ? []
            : res.items.filter((item) => item.status === "accepted").map((item) => item.user),
        ),
      );
  }, []);
  return friends;
}

export function NewGroupChat({
  onOpened,
  onCancel,
}: {
  onOpened: (id: string) => void;
  onCancel: () => void;
}) {
  const friends = useFriends();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!friends) return <LoadingState label="Carregando conexões" />;
  return (
    <form
      className="vj-stack vj-form-narrow"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        const res = await inbox.newGroup(
          String(form.get("subject")),
          form.getAll("person").map(String),
        );
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onOpened(res.thread.id);
      }}
    >
      <h2 className="vj-card-title">Nova conversa em grupo</h2>
      <label className="vj-stack" htmlFor="g-nome">
        Nome
        <Input id="g-nome" name="subject" required minLength={2} maxLength={120} />
      </label>
      {friends.length ? (
        <fieldset className="vj-stack">
          <legend>Pessoas</legend>
          {friends.map((person) => (
            <label key={person.userId} className="vj-check">
              <input type="checkbox" name="person" value={person.userId} />
              {person.displayName}
            </label>
          ))}
        </fieldset>
      ) : (
        <p>
          Primeiro <a href="/explorar?aba=pessoas">conecte-se com alguém na rede</a>.
        </p>
      )}
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy} disabled={!friends.length}>
          Criar conversa
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export function GroupPeople({ threadId, onLeft }: { threadId: string; onLeft: () => void }) {
  const friends = useFriends();
  const [data, setData] = useState<{
    mine: boolean;
    items: Array<{ userId: string; name: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await inbox.people(threadId);
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, [threadId]);
  useEffect(() => void load(), [load]);
  const out = friends?.filter((one) => !data?.items.some((item) => item.userId === one.userId));
  return (
    <details>
      <summary>Pessoas{data ? ` (${data.items.length})` : ""}</summary>
      {error ? <Alert tone="error" title={error} /> : null}
      <ul className="vj-rows">
        {data?.items.map((item) => (
          <li key={item.userId}>
            <span>{item.name}</span>
            {data.mine ? (
              <Button
                variant="ghost"
                onClick={async () => {
                  const res = await inbox.removePerson(threadId, item.userId);
                  if (isApiFailure(res)) setError(hubError(res));
                  else if (res.left) onLeft();
                  else void load();
                }}
              >
                Tirar
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {data?.mine && out?.length ? (
        <div className="vj-inline-actions">
          {out.slice(0, 20).map((person) => (
            <button
              key={person.userId}
              type="button"
              className="vj-chat-switch"
              onClick={async () => {
                const res = await inbox.addPerson(threadId, person.userId);
                if (isApiFailure(res)) setError(hubError(res));
                else setData(res);
              }}
            >
              Convidar {person.displayName}
            </button>
          ))}
        </div>
      ) : null}
    </details>
  );
}
