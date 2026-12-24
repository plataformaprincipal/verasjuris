"use client";

import {
  INTEGRATION_ACCESS_MODE_LABELS,
  INTEGRATION_CATEGORY_LABELS,
  INTEGRATION_EXECUTION_STATUS_LABELS,
  INTEGRATION_REQUEST_STATUS_LABELS,
} from "@verasjuris/types";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import {
  dateTime,
  hubAdmin,
  hubError,
  isApiFailure,
  matchesSearch,
  money,
  type HubAdminConnector,
  type HubCourt,
  type HubHomologationReport,
  type HubRequest,
  type HubUsage,
} from "../../lib/integration-hub";
import { AdminSetup } from "./admin-setup";
import { AdminConnectorEditor } from "./admin-editor";
import { RequestHistory } from "./org-panels";
import { FilterBar, NO_FILTERS, StatusBadge } from "./shared";

export function AdminConnectors() {
  const [items, setItems] = useState<HubAdminConnector[] | null>(null);
  const [flags, setFlags] = useState({ liveCalls: true, encryptionReady: true });
  const [filters, setFilters] = useState(NO_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await hubAdmin.connectors();
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setItems(res.items);
    setFlags({ liveCalls: res.liveCalls, encryptionReady: res.encryptionReady });
  }, []);
  useEffect(() => void load(), [load]);

  if (error) return <Alert tone="error" title={error} />;
  if (!items) return <LoadingState label="Carregando integrações" />;
  const current = items.find((item) => item.key === selected);
  const down = items.filter((item) => item.down);
  const visible = items.filter(
    (item) =>
      matchesSearch(item, filters.search) &&
      (!filters.category || item.category === filters.category) &&
      (!filters.status || item.status === filters.status),
  );
  return (
    <div className="vj-stack">
      {!flags.encryptionReady ? (
        <Alert tone="warning" title="Falta a chave de criptografia">
          Defina APP_ENCRYPTION_KEY na API. Sem ela, credenciais não são salvas.
        </Alert>
      ) : null}
      {!flags.liveCalls ? (
        <Alert tone="info" title="Chamadas externas desligadas">
          Defina FEATURE_EXTERNAL_INTEGRATIONS=1 na API para permitir testes e uso.
        </Alert>
      ) : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {current ? (
        <AdminConnectorEditor
          key={`${current.key}-${current.updatedAt}-${current.status}`}
          connector={current}
          onBack={() => {
            setSelected(null);
            setNotice(null);
          }}
          onSaved={(connector, message) => {
            setNotice(message || null);
            setSelected(connector.key);
            void load();
          }}
        />
      ) : (
        <>
          <p>
            <strong>{items.filter((item) => item.status === "operational").length}</strong> no ar,{" "}
            <strong>{items.filter((item) => item.status === "homologated").length}</strong>{" "}
            homologadas,{" "}
            <strong>{items.filter((item) => item.status === "configured").length}</strong> em teste,
            de {items.length} no total.
          </p>
          {down.length > 0 ? (
            <Alert
              tone="warning"
              title={`${down.length === 1 ? "1 fonte fora do ar" : `${down.length} fontes fora do ar`}`}
            >
              {down
                .map((item) =>
                  item.lastWorkedAt
                    ? `${item.name} (funcionou em ${dateTime(item.lastWorkedAt)})`
                    : item.name,
                )
                .join(", ")}
              . Os usuários já veem o aviso na Central.
            </Alert>
          ) : null}
          <AdminSetup items={items} onDone={() => void load()} />
          <PublicHomologation onDone={() => void load()} />
          <CourtDirectory
            onCreated={(key) => {
              setSelected(key);
              void load();
            }}
          />
          <NewConnector
            onCreated={(key) => {
              setSelected(key);
              void load();
            }}
          />
          <FilterBar value={filters} onChange={setFilters} />
          <p className="vj-meta">{visible.length} integrações</p>
          <div className="vj-feature-grid">
            {visible.map((item) => (
              <article key={item.key} className="vj-card vj-stack">
                <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
                  <h2 className="vj-card-title">{item.name}</h2>
                  <StatusBadge status={item.status} native={Boolean(item.nativePath)} />
                </div>
                <p className="vj-meta">
                  {INTEGRATION_CATEGORY_LABELS[item.category]} ·{" "}
                  {INTEGRATION_ACCESS_MODE_LABELS[item.accessMode]}
                  {item.ownerOrganizationId ? " · privada" : ""}
                </p>
                <div>
                  <Button
                    variant="secondary"
                    aria-label={`Gerenciar ${item.name}`}
                    onClick={() => setSelected(item.key)}
                  >
                    Gerenciar
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const RESULTS: Record<
  HubHomologationReport["items"][number]["result"],
  { label: string; tone: "success" | "warning" | "error" }
> = {
  activated: { label: "Ativada", tone: "success" },
  already_active: { label: "Já ativa", tone: "success" },
  needs_credential: { label: "Falta credencial", tone: "warning" },
  failed: { label: "Reprovada", tone: "error" },
};

function PublicHomologation({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<HubHomologationReport | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setReport(null);
    const items: HubHomologationReport["items"] = [];
    for (const step of [hubAdmin.homologateNative, hubAdmin.homologatePublic]) {
      const res = await step();
      if (isApiFailure(res)) setError(hubError(res));
      else {
        items.push(...res.items);
        setReport({ items: [...items] });
      }
    }
    setBusy(false);
    onDone();
  }

  return (
    <section className="vj-card vj-stack">
      <h2 className="vj-card-title">Testar com prova real</h2>
      <p className="vj-hint">
        Consulta de verdade as fontes públicas, o DJEN, o INPI e o Datajud, e confere a leitura de
        CNIS, Registrato, PJe-Calc e Cálculo Jurídico com um PDF de modelo. Só ativa quem passar.
        Leva até três minutos.
      </p>
      <div className="vj-form-actions">
        <Button loading={busy} loadingLabel="Testando as fontes" onClick={() => void run()}>
          Testar e ativar todas
        </Button>
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {report ? (
        <ul className="vj-stack" aria-live="polite">
          {report.items.map((item) => (
            <li key={item.key}>
              <strong>{item.name}</strong>{" "}
              <Badge tone={RESULTS[item.result].tone}>{RESULTS[item.result].label}</Badge>
              {item.result === "already_active" ? null : (
                <span className="vj-hint"> {item.detail}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function CourtDirectory({ onCreated }: { onCreated: (key: string) => void }) {
  const [courts, setCourts] = useState<HubCourt[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void hubAdmin.courts().then((res) => {
      if (!isApiFailure(res)) setCourts(res.items);
    });
  }, []);
  const court = courts.find((item) => item.key === selected);

  async function add() {
    setBusy(true);
    setError(null);
    const res = await hubAdmin.addCourt(selected);
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else onCreated(res.connector.key);
  }

  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <h2 className="vj-card-title">Tribunais</h2>
      <p className="vj-hint">
        O endereço técnico já vem preenchido. Falta só a credencial do tribunal, o teste e a
        homologação.
      </p>
      <FormField id="court" label="Tribunal">
        <Select id="court" required value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Selecione</option>
          {courts.map((item) => (
            <option key={item.key} value={item.key} disabled={item.status !== null}>
              {item.name}
              {item.status === null ? "" : " (já adicionado)"}
            </option>
          ))}
        </Select>
      </FormField>
      {court ? (
        <p className="vj-hint">
          {court.access}{" "}
          {court.evidence === "pattern" ? "Endereço provável, a confirmar com o tribunal. " : ""}
          {court.queryOnly ? "Só consulta, por enquanto. " : ""}
          <a href={court.source} target="_blank" rel="noopener noreferrer">
            Ver fonte
          </a>
        </p>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        <Button type="submit" variant="secondary" loading={busy}>
          Adicionar tribunal
        </Button>
      </div>
    </form>
  );
}

function NewConnector({ onCreated }: { onCreated: (key: string) => void }) {
  const [form, setForm] = useState({ key: "", name: "", purpose: "", baseUrl: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bind = (key: keyof typeof form) => ({
    id: `new-${key}`,
    value: form[key],
    required: true,
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  return (
    <details className="vj-card">
      <summary>Cadastrar nova integração</summary>
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          void hubAdmin
            .create({ ...form, category: "custom", accessMode: "contracted_api", protocol: "rest" })
            .then((res) => {
              setBusy(false);
              if (isApiFailure(res)) setError(hubError(res));
              else onCreated(res.connector.key);
            });
        }}
      >
        <FormField id="new-key" label="Chave" hint="Letras minúsculas e hífen. Ex.: meu-erp">
          <Input {...bind("key")} />
        </FormField>
        <FormField id="new-name" label="Nome">
          <Input {...bind("name")} />
        </FormField>
        <FormField id="new-purpose" label="Finalidade">
          <Input {...bind("purpose")} />
        </FormField>
        <FormField id="new-baseUrl" label="Endereço base da API">
          <Input {...bind("baseUrl")} type="url" placeholder="https://" />
        </FormField>
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Cadastrar
          </Button>
        </div>
      </form>
    </details>
  );
}

export function AdminRequests() {
  const [items, setItems] = useState<HubRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await hubAdmin.requests();
    if (isApiFailure(res)) setError(hubError(res));
    setItems(isApiFailure(res) ? [] : res.items);
  }, []);
  useEffect(() => void load(), [load]);
  if (!items) return <LoadingState label="Carregando solicitações" />;
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {items.length === 0 ? (
        <EmptyState title="Nenhuma solicitação">
          Pedidos de integração personalizada aparecem aqui, com prazo de 48 horas.
        </EmptyState>
      ) : null}
      {items.map((item) => (
        <ReviewCard key={`${item.id}-${item.status}`} item={item} onDone={() => void load()} />
      ))}
    </div>
  );
}

function ReviewCard({ item, onDone }: { item: HubRequest; onDone: () => void }) {
  const [notes, setNotes] = useState("");
  const [technicalOk, setTechnicalOk] = useState(false);
  const [securityOk, setSecurityOk] = useState(false);
  const [connectorKey, setConnectorKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = ["submitted", "in_review", "needs_info"].includes(item.status);

  async function review(action: string) {
    setBusy(true);
    setError(null);
    const res = await hubAdmin.review(item.id, {
      action,
      notes,
      technicalOk,
      securityOk,
      ...(action === "approve" ? { connectorKey } : {}),
    });
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else onDone();
  }

  const id = `rev-${item.id}`;
  const ready = notes.trim().length >= 5;
  return (
    <article className="vj-card vj-stack">
      <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
        <h2 className="vj-card-title">{item.systemName}</h2>
        <Badge tone={item.overdue ? "error" : "neutral"}>
          {item.overdue ? "Prazo vencido" : INTEGRATION_REQUEST_STATUS_LABELS[item.status]}
        </Badge>
      </div>
      <p className="vj-meta">
        {item.organizationName} · {item.protocol.toUpperCase()}
        {item.dueAt ? ` · responder até ${dateTime(item.dueAt)}` : ""}
        {item.handlesPersonalData ? " · dados pessoais ou sigilosos" : ""}
      </p>
      <p>{item.purpose}</p>
      {[item.baseUrl, item.docsUrl, item.authDescription, item.desiredOperations]
        .filter(Boolean)
        .map((line) => (
          <p key={line} className="vj-hint" style={{ overflowWrap: "anywhere" }}>
            {line}
          </p>
        ))}
      <RequestHistory item={item} />
      {open ? (
        <>
          <label className="vj-inline-actions">
            <input
              type="checkbox"
              checked={technicalOk}
              onChange={(e) => setTechnicalOk(e.target.checked)}
            />
            Análise técnica concluída (API, autenticação, limites e custos)
          </label>
          <label className="vj-inline-actions">
            <input
              type="checkbox"
              checked={securityOk}
              onChange={(e) => setSecurityOk(e.target.checked)}
            />
            Análise de segurança concluída (LGPD, sigilo, origem e termos de uso)
          </label>
          <FormField id={`${id}-key`} label="Chave do conector (para aprovar)">
            <Input
              id={`${id}-key`}
              value={connectorKey}
              onChange={(e) => setConnectorKey(e.target.value)}
            />
          </FormField>
          <FormField id={`${id}-notes`} label="Parecer" hint="O solicitante verá este texto.">
            <Textarea
              id={`${id}-notes`}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </FormField>
          {error ? <Alert tone="error" title={error} /> : null}
          <div className="vj-form-actions">
            <Button
              loading={busy}
              disabled={!ready || !technicalOk || !securityOk || !connectorKey}
              onClick={() => void review("approve")}
            >
              Aprovar
            </Button>
            <Button
              variant="secondary"
              disabled={busy || !ready}
              onClick={() => void review("request_info")}
            >
              Pedir informações
            </Button>
            <Button
              variant="danger"
              disabled={busy || !ready}
              onClick={() => void review("reject")}
            >
              Recusar
            </Button>
          </div>
        </>
      ) : null}
    </article>
  );
}

export function AdminUsage() {
  const [usage, setUsage] = useState<HubUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void hubAdmin.usage().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setUsage(res);
    });
  }, []);
  if (error) return <Alert tone="error" title={error} />;
  if (!usage) return <LoadingState label="Carregando consumo" />;
  if (usage.recent.length === 0) {
    return <EmptyState title="Nenhum uso">As chamadas do mês aparecem aqui.</EmptyState>;
  }
  return (
    <div className="vj-stack">
      <h2 className="vj-section-title">Consumo deste mês</h2>
      <div className="vj-table-wrap" style={{ overflowX: "auto" }}>
        <table className="vj-table">
          <caption className="vj-visually-hidden">Consumo deste mês</caption>
          <thead>
            <tr>
              <th scope="col">Integração</th>
              <th scope="col">Chamadas</th>
              <th scope="col">Falhas</th>
              <th scope="col">Créditos</th>
              <th scope="col">Custo</th>
              <th scope="col">Preço</th>
              <th scope="col">Margem</th>
            </tr>
          </thead>
          <tbody>
            {usage.totals.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.name}</th>
                <td data-label="Chamadas">{row.calls}</td>
                <td data-label="Falhas">{row.failed + row.uncertain}</td>
                <td data-label="Créditos">{row.credits}</td>
                <td data-label="Custo">{money(row.costCents)}</td>
                <td data-label="Preço">{money(row.priceCents)}</td>
                <td data-label="Margem">{money(row.priceCents - row.costCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="vj-section-title">Disponibilidade nos últimos 30 dias</h2>
      <p className="vj-hint">Conta só chamadas reais, inclusive os testes do Admin.</p>
      <div className="vj-table-wrap" style={{ overflowX: "auto" }}>
        <table className="vj-table">
          <caption className="vj-visually-hidden">Disponibilidade nos últimos 30 dias</caption>
          <thead>
            <tr>
              <th scope="col">Integração</th>
              <th scope="col">Sucesso</th>
              <th scope="col">Tempo mediano</th>
              <th scope="col">Escritórios</th>
              <th scope="col">Último sucesso</th>
              <th scope="col">Última falha</th>
            </tr>
          </thead>
          <tbody>
            {usage.health.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.name}</th>
                <td data-label="Sucesso">
                  {Math.round((row.succeeded / row.calls) * 100)}% de {row.calls}
                </td>
                <td data-label="Tempo mediano">
                  {row.medianMs === null ? "—" : `${row.medianMs} ms`}
                </td>
                <td data-label="Escritórios">{row.organizations}</td>
                <td data-label="Último sucesso">
                  {row.lastSuccessAt ? dateTime(row.lastSuccessAt) : "—"}
                </td>
                <td data-label="Última falha">
                  {row.lastFailureAt ? dateTime(row.lastFailureAt) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="vj-section-title">Últimas chamadas</h2>
      <p className="vj-hint">Parâmetros e respostas não aparecem aqui, por sigilo profissional.</p>
      {usage.recent.map((row) => (
        <article key={row.id} className="vj-card">
          <strong>
            {row.connectorName} · {row.operationKey.replace(/_/g, " ")}
          </strong>
          <p className="vj-meta">
            {dateTime(row.startedAt)} · {row.organizationName ?? "Teste do Admin"} ·{" "}
            {INTEGRATION_EXECUTION_STATUS_LABELS[row.status]}
            {row.latencyMs === null ? "" : ` · ${row.latencyMs} ms`}
            {row.errorCode ? ` · ${row.errorCode}` : ""}
          </p>
        </article>
      ))}
    </div>
  );
}
