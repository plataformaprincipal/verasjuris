"use client";

import {
  INTEGRATION_ACCESS_MODE_LABELS,
  INTEGRATION_CATEGORIES,
  INTEGRATION_CATEGORY_LABELS,
  INTEGRATION_MODULE_LABELS,
} from "@verasjuris/types";
import { Breadcrumb, EmptyState, ErrorState, LoadingState, PageHeader } from "@verasjuris/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConnectorDetail } from "../../../components/integration-hub/connector-detail";
import { HistoryPanel, RequestsPanel } from "../../../components/integration-hub/org-panels";
import {
  FilterBar,
  NO_FILTERS,
  StatusBadge,
  Tabs,
} from "../../../components/integration-hub/shared";
import {
  hub,
  hubError,
  isApiFailure,
  matchesSearch,
  type HubConnector,
} from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

const TABS = [
  { id: "catalog", label: "Catálogo" },
  { id: "requests", label: "Personalizadas" },
  { id: "history", label: "Histórico" },
] as const;

export default function IntegrationHubPage() {
  const org = useOrgContext();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("catalog");
  const [items, setItems] = useState<HubConnector[] | null>(null);
  const [credits, setCredits] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const { orgId, permissions, ready } = org;
  const canRead = permissions.includes("integration.read");
  const canManage = permissions.includes("integration.manage");

  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await hub.connectors(orgId);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setError(null);
    setItems(res.items);
    setCredits(res.creditBalance);
  }, [orgId]);

  useEffect(() => {
    if (ready && orgId && canRead) void load();
  }, [ready, orgId, canRead, load]);

  const groups = useMemo(() => {
    const visible = (items ?? []).filter(
      (item) =>
        matchesSearch(item, filters.search) &&
        (!filters.category || item.category === filters.category) &&
        (!filters.status || item.status === filters.status),
    );
    return INTEGRATION_CATEGORIES.map((category) => ({
      category,
      items: visible.filter((item) => item.category === category),
    })).filter((group) => group.items.length > 0);
  }, [items, filters]);

  if (!ready) return <LoadingState label="Carregando" />;
  if (!orgId) {
    return <EmptyState title="Nenhuma organização ativa">Escolha uma organização.</EmptyState>;
  }
  if (!canRead) {
    return (
      <EmptyState title="Sem permissão">
        Peça ao proprietário ou administrador da organização.
      </EmptyState>
    );
  }
  const current = items?.find((item) => item.key === selected);

  return (
    <div className="vj-stack">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Integrações" }]} />
      <PageHeader
        title="Central de Integrações"
        description={`Consultas e envios só acontecem quando você pede. Seu saldo: ${credits} crédito(s).`}
      />
      <Tabs
        label="Seções da Central"
        items={TABS}
        current={tab}
        onSelect={(id) => {
          setTab(id);
          setSelected(null);
        }}
      />
      {tab === "requests" ? <RequestsPanel orgId={orgId} canManage={canManage} /> : null}
      {tab === "history" ? <HistoryPanel orgId={orgId} canManage={canManage} /> : null}
      {tab === "catalog" && error ? <ErrorState title="Erro">{error}</ErrorState> : null}
      {tab === "catalog" && !items && !error ? (
        <LoadingState label="Carregando integrações" />
      ) : null}
      {tab === "catalog" && current ? (
        <ConnectorDetail
          key={current.key}
          orgId={orgId}
          connector={current}
          permissions={permissions}
          onBack={() => setSelected(null)}
          onChanged={() => void load()}
        />
      ) : null}
      {tab === "catalog" && items && !current ? (
        <>
          <FilterBar value={filters} onChange={setFilters} />
          {groups.length === 0 ? (
            <EmptyState title="Nada encontrado">
              Mude a busca ou peça uma integração personalizada.
            </EmptyState>
          ) : null}
          {groups.map((group) => (
            <section key={group.category} className="vj-stack">
              <h2 className="vj-section-title">{INTEGRATION_CATEGORY_LABELS[group.category]}</h2>
              <div className="vj-feature-grid">
                {group.items.map((item) => (
                  <article key={item.key} className="vj-card vj-stack">
                    <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
                      <h3 className="vj-card-title">{item.name}</h3>
                      <StatusBadge status={item.status} native={Boolean(item.nativePath)} />
                    </div>
                    <p>{item.purpose}</p>
                    <p className="vj-meta">
                      {INTEGRATION_ACCESS_MODE_LABELS[item.accessMode]}
                      {item.modules.length > 0
                        ? ` · ${item.modules.map((key) => INTEGRATION_MODULE_LABELS[key]).join(", ")}`
                        : ""}
                    </p>
                    <div>
                      <button
                        type="button"
                        className="vj-button vj-button-secondary"
                        aria-label={`Ver ${item.name}`}
                        onClick={() => setSelected(item.key)}
                      >
                        Ver
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </>
      ) : null}
    </div>
  );
}
