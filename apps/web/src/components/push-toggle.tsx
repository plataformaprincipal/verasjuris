"use client";

import { Alert, Button } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { pushState, turnPushOff, turnPushOn, type PushState } from "../lib/push";

const TEXT: Record<PushState, string> = {
  unsupported: "Este navegador não mostra avisos no aparelho.",
  install:
    "No iPhone e no iPad: toque em Compartilhar, depois em Adicionar à Tela de Início, e ligue os avisos por lá.",
  blocked: "Os avisos estão bloqueados. Libere nas configurações do navegador.",
  off: "Receba avisos mesmo com o VerasJuris fechado.",
  on: "Avisos ligados neste aparelho.",
};

export function PushToggle() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => void pushState().then(setState), []);
  if (!state) return null;
  const run = async (action: () => Promise<PushState>) => {
    setBusy(true);
    setError(false);
    try {
      setState(await action());
    } catch {
      setError(true);
    }
    setBusy(false);
  };
  return (
    <section className="vj-card vj-inline-actions" aria-label="Avisos no aparelho">
      <span>{TEXT[state]}</span>
      {state === "off" ? (
        <Button loading={busy} onClick={() => void run(turnPushOn)}>
          Ligar avisos
        </Button>
      ) : state === "on" ? (
        <Button variant="ghost" loading={busy} onClick={() => void run(turnPushOff)}>
          Desligar
        </Button>
      ) : null}
      {error ? <Alert tone="error" title="Não foi possível ligar agora. Tente de novo." /> : null}
    </section>
  );
}
