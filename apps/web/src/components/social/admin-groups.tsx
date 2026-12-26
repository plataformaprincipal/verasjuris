"use client";

import { Alert, Button } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { api, hubError, isApiFailure } from "../../lib/integration-hub";
import { network, type GroupRow } from "../../lib/network";

/** Lista dos grupos para a moderação: nome e tamanho, nunca o que se escreve dentro dos fechados. */
export function AdminGroups() {
  const [items, setItems] = useState<GroupRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await network.groups("");
    if (isApiFailure(res)) setError(hubError(res));
    else setItems(res.items);
  }, []);
  useEffect(() => void load(), [load]);
  return (
    <section className="vj-stack" aria-labelledby="grupos">
      <h2 id="grupos" className="vj-section-title">
        Grupos
      </h2>
      {error ? <Alert tone="error" title={error} /> : null}
      {items.length ? null : <p className="vj-meta">Nenhum grupo ainda.</p>}
      <ul className="vj-rows">
        {items.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{item.name}</strong>
              <p className="vj-meta">
                {item.members} {item.members === 1 ? "pessoa" : "pessoas"}
                {item.privacy === "private" ? ", fechado" : ""}
              </p>
            </div>
            <Button
              variant="danger"
              onClick={async () => {
                const reason = window.prompt(`Motivo para encerrar ${item.name}`);
                if (!reason) return;
                const res = await api(`/platform/social/groups/${item.id}/remove`, "POST", {
                  reason,
                });
                if (isApiFailure(res)) return setError(hubError(res));
                setError(null);
                void load();
              }}
            >
              Encerrar
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
