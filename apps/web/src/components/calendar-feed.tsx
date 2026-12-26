"use client";

import { Alert, Button } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { calendar } from "../lib/calendar";
import { hubError, isApiFailure } from "../lib/integration-hub";

/** Liga a agenda ao Google, à Apple e ao Outlook por um endereço secreto. */
export function CalendarFeed({ orgId }: { orgId: string }) {
  const [on, setOn] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void calendar.feed(orgId).then((res) => !isApiFailure(res) && setOn(res.on));
  }, [orgId]);
  const create = async () => {
    const res = await calendar.newFeed(orgId);
    if (isApiFailure(res)) return setError(hubError(res));
    setError(null);
    setOn(true);
    setUrl(res.url);
  };
  const webcal = url?.replace(/^https?:/, "webcal:");
  return (
    <details className="vj-card">
      <summary>Ver no Google Agenda, Apple ou Outlook</summary>
      <div className="vj-stack">
        <p>
          O VerasJuris cria um endereço secreto. A outra agenda lê compromissos, prazos e tarefas
          com data e atualiza sozinha. No Google, pode levar algumas horas.
        </p>
        {error ? <Alert tone="error" title={error} /> : null}
        {url && webcal ? (
          <>
            <input className="vj-input" aria-label="Endereço da agenda" readOnly value={url} />
            <p className="vj-meta">
              Quem tiver este endereço lê a sua agenda. Ele só aparece agora.
            </p>
            <div className="vj-inline-actions">
              <a
                className="vj-button vj-button-primary"
                href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Pôr no Google
              </a>
              <a className="vj-button vj-button-secondary" href={webcal}>
                Pôr na Apple ou Outlook
              </a>
              <Button
                variant="ghost"
                onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
              >
                {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>
          </>
        ) : (
          <div className="vj-inline-actions">
            <Button variant="secondary" onClick={() => void create()}>
              {on ? "Trocar o endereço" : "Criar endereço"}
            </Button>
            {on ? (
              <Button
                variant="ghost"
                onClick={async () => {
                  const res = await calendar.stopFeed(orgId);
                  if (isApiFailure(res)) setError(hubError(res));
                  else setOn(false);
                }}
              >
                Desligar
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </details>
  );
}
