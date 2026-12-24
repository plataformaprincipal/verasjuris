"use client";

import { Button } from "@verasjuris/ui";
import { useState } from "react";
import { assistant, type AssistantAction } from "../../lib/assistant-app";
import { hubError, isApiFailure } from "../../lib/integration-hub";

const STATUS: Record<AssistantAction["status"], { tone: string; text: string }> = {
  proposed: { tone: "warning", text: "Esperando você confirmar" },
  running: { tone: "info", text: "Fazendo" },
  done: { tone: "success", text: "Feito" },
  failed: { tone: "error", text: "Não deu certo" },
  rejected: { tone: "neutral", text: "Cancelado" },
};

export function ActionCard({
  orgId,
  action,
  onChange,
}: {
  orgId: string;
  action: AssistantAction;
  onChange: (action: AssistantAction) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setError(null);
    const res = await assistant.decide(orgId, action.id, decision);
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else onChange(res);
  }
  const status = STATUS[action.status];
  return (
    <div className="vj-chat-action">
      <p>{action.summary}</p>
      <p className={`vj-state vj-state-${status.tone}`} role="status">
        {status.text}
      </p>
      {action.error || error ? <p className="vj-error-text">{error ?? action.error}</p> : null}
      {action.status === "proposed" ? (
        <div className="vj-inline-actions">
          <Button loading={busy} onClick={() => void decide("approve")}>
            Confirmar
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => void decide("reject")}>
            Cancelar
          </Button>
        </div>
      ) : action.status === "done" && action.href ? (
        <a href={action.href}>Ver</a>
      ) : null}
    </div>
  );
}
