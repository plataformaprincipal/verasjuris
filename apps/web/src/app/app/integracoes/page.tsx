"use client";

import {
  Breadcrumb,
  ButtonLink,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { ConnectorDetail } from "../../../components/integration-hub/connector-detail";
import { HistoryPanel, RequestsPanel } from "../../../components/integration-hub/org-panels";
import { Tabs } from "../../../components/integration-hub/shared";
import { CentralCatalog } from "../../../components/integration-hub/central";
import { hub, hubError, isApiFailure, type HubConnector } from "../../../lib/integration-hub";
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
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Integrações" }]} />
      <PageHeader
        title="Central de Integrações"
        description={`Consulte, conecte, protocole e acompanhe em um só lugar. Saldo: ${credits} crédito(s).`}
        actions={
          <ButtonLink href="/app/conexoes" variant="secondary">
            Minhas conexões
          </ButtonLink>
        }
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
        <CentralCatalog items={items} onOpen={setSelected} onRequest={() => setTab("requests")} />
      ) : null}
    </div>
  );
}
