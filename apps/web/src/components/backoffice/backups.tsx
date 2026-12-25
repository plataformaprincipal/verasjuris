"use client";

import { Alert, Button } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { api, dateTime, hubError, isApiFailure } from "../../lib/integration-hub";

type Backup = { id: string; at: string; ok: boolean; detail: string; rows: number; bytes: number };
type View = { items: Backup[] };
const size = (bytes: number) =>
  `${(bytes / 1_048_576).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;

export function BackupsPanel() {
  const [data, setData] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api<View>("/platform/backups").then((res) =>
      isApiFailure(res) ? setError(hubError(res)) : setData(res),
    );
  }, []);
  return (
    <section className="vj-card vj-stack" aria-labelledby="copias">
      <h2 id="copias" className="vj-card-title">
        Cópias de segurança
      </h2>
      <p>
        Uma por dia, cifrada, com as últimas 14 guardadas. Baixe uma de vez em quando e guarde fora
        daqui. Os arquivos enviados pelos clientes não entram nesta cópia.
      </p>
      {error ? <Alert tone="error" title={error} /> : null}
      {data?.items.length === 0 ? <p>A primeira sai na próxima meia hora.</p> : null}
      <ul className="vj-rows">
        {data?.items.slice(0, 5).map((item) => (
          <li key={item.id}>
            <div>
              <strong>{dateTime(item.at)}</strong>
              <p>
                <span className={`vj-state vj-state-${item.ok ? "success" : "error"}`}>
                  {item.ok ? "Conferida" : "Falhou"}
                </span>
                {item.ok
                  ? `. ${item.rows.toLocaleString("pt-BR")} registros, ${size(item.bytes)}`
                  : `. ${item.detail}`}
              </p>
            </div>
            {item.ok ? (
              <a
                className="vj-button vj-button-secondary"
                href={`/api/v1/platform/backups/${item.id}`}
                download
              >
                Baixar
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      <div>
        <Button
          variant="secondary"
          loading={busy}
          loadingLabel="Copiando"
          onClick={() => {
            setBusy(true);
            setError(null);
            void api<View>("/platform/backups", "POST", {}).then((res) => {
              setBusy(false);
              if (isApiFailure(res)) setError(hubError(res));
              else setData(res);
            });
          }}
        >
          Fazer cópia agora
        </Button>
      </div>
    </section>
  );
}
