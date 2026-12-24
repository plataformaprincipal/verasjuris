"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import type { AssistedGuide } from "@verasjuris/validation";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { OrgGate } from "../../../../components/assisted/org-gate";
import { assisted, formatDate } from "../../../../lib/assisted";
import { hub, hubError, isApiFailure } from "../../../../lib/integration-hub";

export default function GuidePage() {
  const { key } = useParams<{ key: string }>();
  return (
    <OrgGate>
      {({ orgId, canWrite }) => <Guide orgId={orgId} canWrite={canWrite} guideKey={key} />}
    </OrgGate>
  );
}

function Guide({
  orgId,
  canWrite,
  guideKey,
}: {
  orgId: string;
  canWrite: boolean;
  guideKey: string;
}) {
  const router = useRouter();
  const [guide, setGuide] = useState<AssistedGuide | null | undefined>();
  const [name, setName] = useState("");
  const [actingAs, setActingAs] = useState<"self" | "representative">("self");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([assisted.guides(orgId), hub.connectors(orgId)]).then(([list, catalog]) => {
      if (isApiFailure(list)) {
        setError(hubError(list));
        return;
      }
      setGuide(list.items.find((item) => item.key === guideKey) ?? null);
      if (!isApiFailure(catalog)) {
        setName(catalog.items.find((item) => item.key === guideKey)?.name ?? "");
      }
    });
  }, [orgId, guideKey]);

  async function start(serviceKey: string) {
    setBusy(serviceKey);
    setError(null);
    const res = await assisted.create(orgId, { guideKey, serviceKey, actingAs });
    if (isApiFailure(res)) {
      setBusy(null);
      setError(hubError(res));
      return;
    }
    router.push(`/app/assistido/pedido/${res.request.id}`);
  }

  if (error && !guide) return <ErrorState title="Não foi possível carregar">{error}</ErrorState>;
  if (guide === undefined) return <LoadingState label="Carregando roteiro" />;
  if (guide === null) {
    return (
      <EmptyState title="Roteiro em revisão">
        Volte mais tarde ou <a href="/app/assistido">escolha outro</a>.
      </EmptyState>
    );
  }
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Painel", href: "/app" },
          { label: "Assistido", href: "/app/assistido" },
          { label: name || "Roteiro" },
        ]}
      />
      <PageHeader title={name || "Roteiro"} description="Escolha o que você precisa fazer." />
      {guide.notices.length > 0 ? (
        <Alert tone="info" title="Antes de começar">
          <ul className="vj-notice-list">
            {guide.notices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {canWrite ? (
        <fieldset className="vj-chips" aria-label="Para quem é o pedido">
          <button
            type="button"
            className="vj-chip"
            aria-pressed={actingAs === "self"}
            onClick={() => setActingAs("self")}
          >
            É para mim
          </button>
          <button
            type="button"
            className="vj-chip"
            aria-pressed={actingAs === "representative"}
            onClick={() => setActingAs("representative")}
          >
            Represento outra pessoa
          </button>
        </fieldset>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <ul className="vj-plain-list">
        {guide.services.map((item) => (
          <li key={item.key} className="vj-card vj-service">
            <div>
              <h2 className="vj-card-title">{item.name}</h2>
              <p>{item.summary}</p>
            </div>
            {canWrite ? (
              <Button
                loading={busy === item.key}
                loadingLabel="Abrindo"
                disabled={busy !== null}
                aria-label={`Começar: ${item.name}`}
                onClick={() => void start(item.key)}
              >
                Começar
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <Sources guide={guide} />
    </div>
  );
}

function Sources({ guide }: { guide: AssistedGuide }) {
  return (
    <details>
      <summary>Fontes oficiais, conferidas em {formatDate(guide.checkedAt)}</summary>
      <ul className="vj-sources">
        {guide.sources.map((url) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer">
              {new URL(url).hostname}
              {new URL(url).pathname.replace(/\/$/, "")}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
