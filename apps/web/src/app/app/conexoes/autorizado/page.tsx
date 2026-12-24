"use client";

import { Alert, ButtonLink, LoadingState } from "@verasjuris/ui";
import { useEffect, useRef, useState } from "react";
import { hub, hubError, isApiFailure } from "../../../../lib/integration-hub";

/** Volta do Google, da Microsoft ou do Dropbox depois que a pessoa autoriza. */
export default function OAuthReturnPage() {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    const state = query.get("state");
    const code = query.get("code");
    window.history.replaceState(null, "", window.location.pathname);
    if (!state || !code) {
      setResult({ ok: false, message: "A autorização foi cancelada. Nada foi conectado." });
      return;
    }
    void hub.completeOAuth({ state, code }).then((res) =>
      setResult(
        isApiFailure(res)
          ? { ok: false, message: hubError(res) }
          : {
              ok: res.ok,
              message: `${res.connection.connectorName}: ${res.message}`,
            },
      ),
    );
  }, []);

  if (!result) return <LoadingState label="Concluindo a conexão" />;
  return (
    <div className="vj-stack">
      <Alert tone={result.ok ? "success" : "error"} title={result.message} />
      <div>
        <ButtonLink href="/app/conexoes">Ver minhas conexões</ButtonLink>
      </div>
    </div>
  );
}
