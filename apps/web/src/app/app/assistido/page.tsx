"use client";

import { INTEGRATION_CATEGORIES, INTEGRATION_CATEGORY_LABELS } from "@verasjuris/types";
import { Breadcrumb, ErrorState, Input, LoadingState, PageHeader } from "@verasjuris/ui";
import {
  ASSISTED_OUTCOME_LABELS,
  ASSISTED_STATUS_LABELS,
  type AssistedGuide,
} from "@verasjuris/validation";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { OrgGate } from "../../../components/assisted/org-gate";
import { assisted, dueText, dueTone, type AssistedSummary } from "../../../lib/assisted";
import {
  hub,
  hubError,
  isApiFailure,
  matchesSearch,
  type HubConnector,
} from "../../../lib/integration-hub";

type Item = AssistedSummary & { nextDueOn: string | null };

export default function AssistedPage() {
  return <OrgGate>{({ orgId }) => <Home orgId={orgId} />}</OrgGate>;
}

function Home({ orgId }: { orgId: string }) {
  const [guides, setGuides] = useState<Array<{ guide: AssistedGuide; info: HubConnector }> | null>(
    null,
  );
  const [requests, setRequests] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    void Promise.all([assisted.guides(orgId), hub.connectors(orgId), assisted.list(orgId)]).then(
      ([list, catalog, mine]) => {
        const failure = [list, catalog, mine].find((res) => isApiFailure(res as never));
        if (failure || isApiFailure(list) || isApiFailure(catalog) || isApiFailure(mine)) {
          setError(hubError(failure as never));
          return;
        }
        const info = new Map(catalog.items.map((item) => [item.key, item]));
        setGuides(
          list.items.flatMap((guide) => {
            const connector = info.get(guide.key);
            return connector ? [{ guide, info: connector }] : [];
          }),
        );
        setRequests(mine.items);
      },
    );
  }, [orgId]);

  const visible = (guides ?? []).filter(({ guide, info }) =>
    matchesSearch(
      {
        key: guide.key,
        name: info.name,
        purpose: `${info.purpose} ${guide.services.map((item) => item.name).join(" ")}`,
      },
      search,
    ),
  );
  const open = requests.filter((item) => item.status !== "closed");
  const closed = requests.filter((item) => item.status === "closed");
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Assistido" }]} />
      <PageHeader
        title="Pedidos assistidos"
        description="Você responde perguntas simples, recebe o texto pronto e a lista de documentos, e envia no site oficial com o seu login."
      />
      {error ? <ErrorState title="Não foi possível carregar">{error}</ErrorState> : null}
      {!guides && !error ? <LoadingState label="Carregando roteiros" /> : null}
      {open.length > 0 ? <RequestList title="Em andamento" items={open} /> : null}
      {guides ? (
        <div className="vj-hub-search">
          <Search size={18} aria-hidden="true" />
          <Input
            type="search"
            aria-label="Buscar roteiro"
            placeholder="O que você precisa? Ex.: aposentadoria, certidão, plano de saúde"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      ) : null}
      {guides && visible.length === 0 ? <p className="vj-hint">Nada encontrado.</p> : null}
      {INTEGRATION_CATEGORIES.map((category) => {
        const group = visible.filter(({ info }) => info.category === category);
        if (group.length === 0) return null;
        return (
          <section key={category} className="vj-hub-group" aria-labelledby={`as-${category}`}>
            <h2 id={`as-${category}`}>{INTEGRATION_CATEGORY_LABELS[category]}</h2>
            <div className="vj-hub-grid">
              {group.map(({ guide, info }) => (
                <a key={guide.key} className="vj-hub-tile" href={`/app/assistido/${guide.key}`}>
                  <strong>{info.name}</strong>
                  <p>{guide.services.map((item) => item.name).join(" · ")}</p>
                </a>
              ))}
            </div>
          </section>
        );
      })}
      {closed.length > 0 ? <RequestList title="Encerrados" items={closed} /> : null}
    </div>
  );
}

function RequestList({ title, items }: { title: string; items: Item[] }) {
  return (
    <section className="vj-hub-group" aria-label={title}>
      <h2>{title}</h2>
      <ul className="vj-plain-list">
        {items.map((item) => (
          <li key={item.id}>
            <a className="vj-hub-tile vj-row-link" href={`/app/assistido/pedido/${item.id}`}>
              <strong>{item.title}</strong>
              <span className="vj-hub-tile-foot">
                {item.nextDueOn ? (
                  <span
                    className={`vj-state vj-state-${dueTone({ dueOn: item.nextDueOn, actor: "party" })}`}
                  >
                    {dueText({ dueOn: item.nextDueOn, actor: "party" })}
                  </span>
                ) : (
                  <span className="vj-state vj-state-neutral">
                    {item.outcome
                      ? ASSISTED_OUTCOME_LABELS[item.outcome]
                      : ASSISTED_STATUS_LABELS[item.status]}
                  </span>
                )}
                {item.protocolNumber ? (
                  <span className="vj-mode">Protocolo {item.protocolNumber}</span>
                ) : null}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
