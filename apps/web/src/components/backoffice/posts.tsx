"use client";

import { Alert, Input, LoadingState } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { people, type Posts } from "../../lib/backoffice";
import { dateTime, hubError, isApiFailure } from "../../lib/integration-hub";
import { ConfirmButton } from "./confirm";

/** Publicações públicas, para tirar do ar ou devolver sem esperar denúncia. */
export function PostsPanel() {
  const [q, setQ] = useState("");
  const [data, setData] = useState<Posts | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void people.posts(q).then((res) => {
        if (isApiFailure(res)) setError(hubError(res));
        else {
          setError(null);
          setData(res);
        }
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  return (
    <section className="vj-stack" aria-labelledby="publicacoes">
      <h2 id="publicacoes" className="vj-section-title">
        Publicações
      </h2>
      <div className="vj-list-bar">
        <Input
          type="search"
          aria-label="Buscar publicações"
          placeholder="Buscar por texto ou autor"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {!data ? error ? null : <LoadingState label="Carregando publicações" /> : null}
      {data?.items.length === 0 ? <p>Nenhuma publicação encontrada.</p> : null}
      <ul className="vj-rows">
        {data?.items.map((item) => (
          <li key={item.id}>
            <div translate="no">
              <strong>{item.author}</strong>
              <p className="vj-clamp">{item.body}</p>
              <p className="vj-meta">
                {dateTime(item.createdAt)}
                {item.removed ? ". Fora do ar" : ""}
              </p>
            </div>
            <ConfirmButton
              label={item.removed ? "Devolver ao ar" : "Tirar do ar"}
              title={item.removed ? "Devolver esta publicação?" : "Tirar esta publicação do ar?"}
              text={
                item.removed
                  ? "Ela volta a aparecer para todos."
                  : "Ninguém mais verá a publicação. Você pode devolver depois."
              }
              reason
              danger={!item.removed}
              onConfirm={async (reason) => {
                const res = await people.moderate(
                  item.id,
                  item.removed ? "restore" : "remove",
                  reason,
                );
                if (isApiFailure(res)) setError(hubError(res));
                else {
                  setQ("");
                  setData(res);
                }
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
