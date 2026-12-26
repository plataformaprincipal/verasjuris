"use client";

import {
  INTEGRATION_CATEGORIES,
  INTEGRATION_CATEGORY_LABELS,
  INTEGRATION_GROUPS,
  integrationGroup,
  type IntegrationGroup,
} from "@verasjuris/types";
import {
  Alert,
  Breadcrumb,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AccessPicker } from "../../../components/integration-hub/access-picker";
import { Certificates } from "../../../components/integration-hub/certificates";
import { ConnectForm } from "../../../components/integration-hub/connect-form";
import {
  dateTime,
  hub,
  hubError,
  isApiFailure,
  matchesSearch,
  type HubCertificate,
  type HubConnectable,
  type HubConnection,
} from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

type Data = {
  connections: HubConnection[];
  available: HubConnectable[];
  certificates: HubCertificate[];
};

const STATES = {
  active: { tone: "success", text: "Ativa" },
  failed: { tone: "error", text: "Precisa de atenção" },
  pending: { tone: "warning", text: "Falta testar" },
} as const;

export default function ConnectionsPage() {
  const { orgId, permissions, ready } = useOrgContext();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<HubConnectable | null>(null);
  const canRead = permissions.includes("integration.read");
  const canConnect = permissions.includes("integration.credential.manage");

  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await hub.connections(orgId);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setError(null);
    setData(res);
  }, [orgId]);
  useEffect(() => {
    if (ready && canRead) void load();
  }, [ready, canRead, load]);

  // Atalho vindo da Central: /app/conexoes?conectar=clicksign
  useEffect(() => {
    if (!data) return;
    const key = new URLSearchParams(window.location.search).get("conectar");
    const item = data.available.find((entry) => entry.key === key);
    if (!item) return;
    setSelected(item);
    window.history.replaceState(null, "", window.location.pathname);
  }, [data]);

  const close = useCallback(() => setSelected(null), []);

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
  // Sem o cadastro do VerasJuris no provedor, o serviço aparece como Assistido na Central.
  const found = (data?.available ?? []).filter(
    (item) => item.oauth?.ready !== false && matchesSearch(item, search),
  );

  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Painel", href: "/app" },
          { label: "Integrações", href: "/app/integracoes" },
          { label: "Minhas conexões" },
        ]}
      />
      <PageHeader
        title="Minhas conexões"
        description="Suas contas e seu certificado. O VerasJuris trabalha com o seu acesso, só quando você pede."
      />
      {error ? <ErrorState title="Não foi possível carregar">{error}</ErrorState> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {!data && !error ? <LoadingState label="Carregando conexões" /> : null}
      {data ? (
        <>
          <Certificates
            orgId={orgId}
            items={data.certificates}
            canManage={permissions.includes("integration.manage")}
            onChanged={() => void load()}
          />
          <section className="vj-hub-group" aria-labelledby="conectadas">
            <h2 id="conectadas">Contas conectadas</h2>
            {data.connections.length === 0 ? (
              <p className="vj-hint">
                Nenhuma ainda. Escolha um serviço abaixo: leva um minuto e o acesso é testado na
                hora.
              </p>
            ) : (
              <ul className="vj-conn-list">
                {data.connections.map((item) => (
                  <ConnectionRow
                    key={item.connectorKey}
                    orgId={orgId}
                    item={item}
                    canManage={canConnect}
                    onChanged={() => void load()}
                  />
                ))}
              </ul>
            )}
          </section>
          {canConnect ? (
            <section className="vj-hub-group" aria-labelledby="conectar">
              <h2 id="conectar">Conectar uma conta</h2>
              <div className="vj-hub-search">
                <Search size={18} aria-hidden="true" />
                <Input
                  type="search"
                  aria-label="Buscar serviço ou tribunal"
                  placeholder="Buscar serviço ou tribunal"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {found.length === 0 ? <p className="vj-hint">Nada encontrado.</p> : null}
              {(Object.keys(INTEGRATION_GROUPS) as IntegrationGroup[]).map((group) =>
                found.some((item) => integrationGroup(item.category) === group) ? (
                  <section
                    key={group}
                    className="vj-hub-group"
                    aria-label={INTEGRATION_GROUPS[group].name}
                  >
                    <h2>{INTEGRATION_GROUPS[group].name}</h2>
                    <p className="vj-hint">{INTEGRATION_GROUPS[group].text}</p>
                    {INTEGRATION_CATEGORIES.filter((key) => integrationGroup(key) === group).map(
                      (category) => {
                        const items = found.filter((item) => item.category === category);
                        if (items.length === 0) return null;
                        return (
                          <div key={category} className="vj-hub-group">
                            <h3 className="vj-card-title">
                              {INTEGRATION_CATEGORY_LABELS[category]}
                            </h3>
                            <div className="vj-hub-grid">
                              {items.map((item) => (
                                <button
                                  key={item.key}
                                  type="button"
                                  className="vj-hub-tile"
                                  onClick={() => {
                                    setNotice(null);
                                    setSelected(item);
                                  }}
                                >
                                  <strong>{item.name}</strong>
                                  <p>{item.purpose}</p>
                                  <span className="vj-hub-tile-foot">
                                    <span className="vj-state vj-state-info">Conectar</span>
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      },
                    )}
                  </section>
                ) : null,
              )}
            </section>
          ) : null}
        </>
      ) : null}
      <Dialog
        open={selected !== null}
        title={selected ? `Conectar ${selected.name}` : ""}
        onClose={close}
      >
        {selected && data ? (
          <ConnectForm
            key={selected.key}
            orgId={orgId}
            item={selected}
            certificates={data.certificates.filter((item) => item.daysLeft >= 0)}
            onCancel={close}
            onConnected={(message) => {
              setSelected(null);
              setNotice(message);
              window.scrollTo({ top: 0 });
              void load();
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function ConnectionRow({
  orgId,
  item,
  canManage,
  onChanged,
}: {
  orgId: string;
  item: HubConnection;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [panel, setPanel] = useState<"test" | "access" | null>(null);
  const [processNumber, setProcessNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = STATES[item.status];

  async function act(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    const res = await task();
    setBusy(false);
    if (isApiFailure(res as never)) {
      setError(hubError(res as never));
      return;
    }
    setPanel(null);
    onChanged();
  }

  return (
    <li className="vj-conn-row">
      <div className="vj-conn-main">
        <h3>{item.connectorName}</h3>
        <p className={`vj-state vj-state-${state.tone}`}>{state.text}</p>
        <p className="vj-hint">
          {[
            item.accountLabel,
            item.usesCertificate ? "com certificado digital" : null,
            item.allowedUserIds ? `${item.allowedUserIds.length} pessoa(s) autorizada(s)` : null,
            item.lastTestedAt ? `testada em ${dateTime(item.lastTestedAt)}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {item.status === "failed" && item.lastTestMessage ? <p>{item.lastTestMessage}</p> : null}
      </div>
      {canManage ? (
        <div className="vj-inline-actions">
          <Button
            variant="ghost"
            loading={busy && panel === null}
            aria-label={`Testar ${item.connectorName}`}
            onClick={() =>
              item.needsProcessNumber
                ? setPanel(panel === "test" ? null : "test")
                : void act(() => hub.retest(orgId, item.connectorKey))
            }
          >
            Testar
          </Button>
          <Button
            variant="ghost"
            aria-expanded={panel === "access"}
            aria-label={`Quem pode usar ${item.connectorName}`}
            onClick={() => setPanel(panel === "access" ? null : "access")}
          >
            Quem pode usar
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            aria-label={`Desconectar ${item.connectorName}`}
            onClick={() => {
              if (window.confirm(`Desconectar ${item.connectorName}? O acesso guardado é apagado.`))
                void act(() => hub.removeCredentials(orgId, item.connectorKey));
            }}
          >
            Desconectar
          </Button>
        </div>
      ) : null}
      {panel === "test" ? (
        <form
          className="vj-conn-wide vj-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void act(() => hub.retest(orgId, item.connectorKey, processNumber));
          }}
        >
          <FormField
            id={`test-${item.connectorKey}`}
            label="Um processo em que você atua neste tribunal"
          >
            <Input
              id={`test-${item.connectorKey}`}
              inputMode="numeric"
              required
              value={processNumber}
              onChange={(e) => setProcessNumber(e.target.value)}
            />
          </FormField>
          <div>
            <Button type="submit" loading={busy} loadingLabel="Testando o acesso">
              Testar agora
            </Button>
          </div>
        </form>
      ) : null}
      {panel === "access" ? (
        <div className="vj-conn-wide">
          <AccessPicker
            orgId={orgId}
            name={item.connectorName}
            allowed={item.allowedUserIds}
            everyone="Todos com permissão de usar integrações"
            onSave={async (ids) => {
              const res = await hub.connectionAccess(orgId, item.connectorKey, ids);
              if (isApiFailure(res)) return hubError(res);
              setPanel(null);
              onChanged();
              return null;
            }}
          />
        </div>
      ) : null}
      {error ? (
        <div className="vj-conn-wide">
          <Alert tone="error" title={error} />
        </div>
      ) : null}
    </li>
  );
}
