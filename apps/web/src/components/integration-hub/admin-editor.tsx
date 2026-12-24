"use client";

import {
  INTEGRATION_ACCESS_MODE_LABELS,
  INTEGRATION_ACCESS_MODES,
  INTEGRATION_CATEGORIES,
  INTEGRATION_CATEGORY_LABELS,
  INTEGRATION_CREDENTIAL_SCOPES,
  INTEGRATION_PROTOCOLS,
  type IntegrationCredentialScope,
} from "@verasjuris/types";
import { Alert, Button, FormField, Input, Select, Textarea } from "@verasjuris/ui";
import { useState } from "react";
import {
  dateTime,
  hubAdmin,
  hubError,
  isApiFailure,
  readBase64,
  type HubAdminConnector,
  type HubTestResult,
} from "../../lib/integration-hub";
import { CredentialFields, ParamFields, StatusBadge } from "./shared";

const PLANS = [
  ["PLAN_PROFISSIONAL_LIVRE", "Gratuito"],
  ["PLAN_CIDADAO_PLUS", "Cidadão Plus"],
  ["PLAN_ESTUDANTE", "Estudante"],
  ["PLAN_PRO_INDIVIDUAL", "Profissional Individual"],
  ["PLAN_ESSENCIAL", "Escritório Essencial"],
  ["PLAN_PROFISSIONAL", "Escritório Profissional"],
  ["PLAN_AVANCADO", "Escritório Avançado"],
] as const;

const SCOPES: Record<IntegrationCredentialScope, string> = {
  none: "Nenhuma",
  organization: "De cada organização",
  platform: "Da plataforma",
  either: "Da organização ou da plataforma",
};

type Props = {
  connector: HubAdminConnector;
  onBack: () => void;
  onSaved: (connector: HubAdminConnector, message: string) => void;
};

export function AdminConnectorEditor({ connector, onBack, onSaved }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(
    task: () => ReturnType<typeof hubAdmin.update>,
    message: string,
  ): Promise<boolean> {
    setBusy(true);
    setError(null);
    const res = await task();
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return false;
    }
    onSaved(res.connector, message);
    return true;
  }

  const shared = { connector, busy, save };
  const platformCredential = ["platform", "either"].includes(connector.credentialScope);
  const callable = !["document_import", "external_redirect"].includes(connector.accessMode);
  return (
    <div className="vj-stack">
      <div>
        <Button variant="ghost" onClick={onBack}>
          Voltar à lista
        </Button>
      </div>
      <section className="vj-card vj-stack">
        <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
          <h2 className="vj-section-title">{connector.name}</h2>
          <StatusBadge status={connector.status} native={Boolean(connector.nativePath)} />
        </div>
        <p className="vj-meta">
          {connector.key} · {INTEGRATION_ACCESS_MODE_LABELS[connector.accessMode]}
        </p>
        {connector.missing.length > 0 ? (
          <Alert tone="warning" title="Falta configurar">
            {connector.missing.join(", ")}.
          </Alert>
        ) : null}
        {connector.statusNotes ? <p className="vj-hint">{connector.statusNotes}</p> : null}
        {connector.docsUrl ? (
          <a href={connector.docsUrl} target="_blank" rel="noopener noreferrer">
            Documentação oficial (nova aba)
          </a>
        ) : null}
      </section>
      {error ? <Alert tone="error" title={error} /> : null}
      {connector.nativePath ? null : <Lifecycle {...shared} />}
      {connector.auth.type === "oauth2_refresh_token" ? <OAuthApp connector={connector} /> : null}
      {platformCredential ? <PlatformCredential {...shared} /> : null}
      {callable && connector.operations.length > 0 && !connector.nativePath ? (
        <TestPanel connector={connector} onTested={() => onSaved(connector, "")} />
      ) : null}
      <Commercial {...shared} />
      <Technical {...shared} />
      <Duplicate {...shared} />
    </div>
  );
}

type PanelProps = {
  connector: HubAdminConnector;
  busy: boolean;
  save: (task: () => ReturnType<typeof hubAdmin.update>, message: string) => Promise<boolean>;
};

function Lifecycle({ connector, busy, save }: PanelProps) {
  const [notes, setNotes] = useState("");
  const [attested, setAttested] = useState<string[]>([]);
  const untested =
    connector.status === "configured" && Object.keys(connector.operationTests).length > 0
      ? connector.operations.filter((item) => item.mutating && !connector.operationTests[item.key])
      : [];
  const actions = (
    {
      structured: [["homologate", "Homologar"]],
      configured: [["homologate", "Homologar"]],
      homologated: [["activate", "Ativar para usuários"]],
      operational: [["deactivate", "Desativar"]],
      unavailable: [["restore", "Reabilitar"]],
    } as const
  )[connector.status];
  async function go(action: string, label: string) {
    if (
      await save(
        () => hubAdmin.transition(connector.key, action, notes, attested),
        `${label}: feito.`,
      )
    ) {
      setNotes("");
    }
  }
  return (
    <section className="vj-card vj-stack">
      <h3 className="vj-card-title">Homologação e ativação</h3>
      <p className="vj-hint">
        Configurar, testar com sucesso, homologar e só então ativar. Mudanças técnicas exigem um
        novo ciclo.
      </p>
      <FormField id="life-notes" label="Evidência ou motivo">
        <Textarea
          id="life-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </FormField>
      {untested.map((item) => (
        <label key={item.key} className="vj-inline-actions">
          <input
            type="checkbox"
            checked={attested.includes(item.key)}
            onChange={(e) =>
              setAttested(
                e.target.checked
                  ? [...attested, item.key]
                  : attested.filter((key) => key !== item.key),
              )
            }
          />
          Atesto que &quot;{item.name}&quot; foi aprovada no ambiente de homologação do fornecedor
        </label>
      ))}
      <div className="vj-form-actions">
        {actions.map(([action, label]) => (
          <Button
            key={action}
            loading={busy}
            disabled={notes.trim().length < 5}
            onClick={() => void go(action, label)}
          >
            {label}
          </Button>
        ))}
        {connector.status !== "unavailable" ? (
          <Button
            variant="danger"
            disabled={busy || notes.trim().length < 5}
            onClick={() => void go("mark_unavailable", "Indisponível")}
          >
            Marcar como indisponível
          </Button>
        ) : null}
      </div>
    </section>
  );
}

const OAUTH_CONSOLES: Record<string, { name: string; url: string }> = {
  google_drive: { name: "Google Cloud", url: "https://console.cloud.google.com/apis/credentials" },
  google_calendar: {
    name: "Google Cloud",
    url: "https://console.cloud.google.com/apis/credentials",
  },
  onedrive: { name: "Microsoft Entra", url: "https://entra.microsoft.com" },
  dropbox: { name: "Dropbox", url: "https://www.dropbox.com/developers/apps" },
};

/** Cadastro único do VerasJuris no provedor. Depois dele, cada usuário só clica em Entrar. */
function OAuthApp({ connector }: { connector: HubAdminConnector }) {
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(connector.hasPlatformCredential);
  const provider = OAUTH_CONSOLES[connector.key];
  if (!provider) return null;
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        void hubAdmin.saveOAuthApp(connector.key, clientId, clientSecret).then((res) => {
          setBusy(false);
          if (isApiFailure(res)) setError(hubError(res));
          else {
            setSaved(true);
            setClientSecret("");
          }
        });
      }}
    >
      <h3 className="vj-card-title">Login com {connector.name}</h3>
      {saved ? <Alert tone="success" title="Pronto: os usuários já podem entrar." /> : null}
      <ol className="vj-steps">
        <li>
          Abra o{" "}
          <a href={provider.url} target="_blank" rel="noopener noreferrer">
            painel do {provider.name}
          </a>{" "}
          e crie um aplicativo web chamado VerasJuris.
        </li>
        <li>
          Em endereço de retorno, cole{" "}
          <code style={{ overflowWrap: "anywhere" }}>
            {typeof window === "undefined" ? "" : window.location.origin}/app/conexoes/autorizado
          </code>
        </li>
        <li>Copie o identificador e o segredo para os campos abaixo.</li>
      </ol>
      <FormField id="oauth-id" label="Identificador do cliente (client ID)">
        <Input
          id="oauth-id"
          required
          autoComplete="off"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        />
      </FormField>
      <FormField
        id="oauth-secret"
        label="Segredo do cliente"
        hint="Guardado cifrado e nunca exibido."
      >
        <Input
          id="oauth-secret"
          type="password"
          required
          autoComplete="off"
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
        />
      </FormField>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Salvar
        </Button>
      </div>
    </form>
  );
}

function PlatformCredential({ connector, busy, save }: PanelProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <section className="vj-card">
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save(
            () => hubAdmin.saveCredentials(connector.key, values),
            "Credencial salva.",
          ).then((ok) => ok && setValues({}));
        }}
      >
        <h3 className="vj-card-title">Credencial da plataforma</h3>
        <p className="vj-hint">
          {connector.hasPlatformCredential ? "Já existe uma credencial salva. " : ""}
          Guardada cifrada e nunca exibida.
        </p>
        <CredentialFields
          idPrefix="platform"
          fields={connector.auth.fields}
          values={values}
          onChange={setValues}
        />
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Salvar credencial
          </Button>
          {connector.hasPlatformCredential ? (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Remover a credencial da plataforma?")) {
                  void save(
                    () => hubAdmin.removeCredentials(connector.key),
                    "Credencial removida.",
                  );
                }
              }}
            >
              Remover
            </Button>
          ) : null}
        </div>
      </form>
    </section>
  );
}

type TestFile = { name: string; mime: string; base64: string };

const readFile = async (file: File): Promise<TestFile> => ({
  name: file.name,
  mime: file.type || "application/octet-stream",
  base64: await readBase64(file),
});

function TestPanel({
  connector,
  onTested,
}: {
  connector: HubAdminConnector;
  onTested: () => void;
}) {
  const [operationKey, setOperationKey] = useState(connector.operations[0]?.key ?? "");
  const operation =
    connector.operations.find((item) => item.key === operationKey) ?? connector.operations[0];
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, TestFile>>({});
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HubTestResult | null>(null);
  if (!operation) return null;
  const needsCredential = connector.credentialScope !== "none" && !connector.hasPlatformCredential;

  async function run() {
    if (!operation) return;
    if (
      operation.mutating &&
      !window.confirm(
        "Este teste produz efeito real no sistema externo. Você está usando o ambiente de homologação do fornecedor?",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    const res = await hubAdmin.test(connector.key, operation.key, {
      params: Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "")),
      documents: files,
      ...(needsCredential ? { credentials } : {}),
      confirmExternalEffect: operation.mutating,
    });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setResult(res);
    if (res.status === "succeeded") onTested();
  }

  return (
    <section className="vj-card">
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <h3 className="vj-card-title">Testar</h3>
        <p className="vj-hint">
          Faz uma única chamada real. Consultas em fornecedores pagos podem ser cobradas por eles.
        </p>
        <FormField
          id="test-op"
          label="Operação"
          hint={
            connector.operationTests[operation.key]
              ? `Aprovada em ${dateTime(connector.operationTests[operation.key] ?? null)}.`
              : "Ainda sem teste aprovado: não é liberada aos usuários."
          }
        >
          <Select
            id="test-op"
            value={operation.key}
            onChange={(e) => {
              setOperationKey(e.target.value);
              setValues({});
              setFiles({});
              setResult(null);
            }}
          >
            {connector.operations.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
        {needsCredential ? (
          <CredentialFields
            idPrefix="test-cred"
            fields={connector.auth.fields}
            values={credentials}
            onChange={setCredentials}
          />
        ) : null}
        <ParamFields
          idPrefix="test"
          params={operation.params}
          values={values}
          onChange={setValues}
          renderDocument={(param, id) => (
            <input
              id={id}
              type="file"
              accept="application/pdf"
              required={param.required}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 3 * 1024 * 1024) {
                  setError("Use um arquivo de teste de até 3 MB.");
                  e.target.value = "";
                  return;
                }
                void readFile(file).then((item) =>
                  setFiles((current) => ({ ...current, [param.key]: item })),
                );
              }}
            />
          )}
        />
        {error ? <Alert tone="error" title={error} /> : null}
        {result ? (
          <div className="vj-stack" aria-live="polite">
            <Alert
              tone={result.status === "succeeded" ? "success" : "error"}
              title={
                result.status === "succeeded"
                  ? `Teste aprovado em ${result.latencyMs} ms`
                  : result.status === "uncertain"
                    ? "Resultado incerto"
                    : "Teste reprovado"
              }
            >
              {result.message}
            </Alert>
            {result.preview ? (
              <pre style={{ maxHeight: "20rem", overflow: "auto", whiteSpace: "pre-wrap" }}>
                {result.preview}
              </pre>
            ) : null}
          </div>
        ) : null}
        <div className="vj-form-actions">
          <Button type="submit" variant="secondary" loading={busy} loadingLabel="Testando">
            Executar teste
          </Button>
        </div>
      </form>
    </section>
  );
}

const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value));
const toCents = (value: string) => Math.round(Number(value.replace(",", ".")) * 100);

function Commercial({ connector, busy, save }: PanelProps) {
  const [form, setForm] = useState({
    creditsPerCall: String(connector.creditsPerCall),
    cost: (connector.costCents / 100).toFixed(2),
    price: (connector.priceCents / 100).toFixed(2),
    monthlyLimitOrg: connector.monthlyLimitOrg?.toString() ?? "",
    monthlyLimitUser: connector.monthlyLimitUser?.toString() ?? "",
    cacheMinutes: String(Math.round(connector.cacheTtlSeconds / 60)),
  });
  const [planLimits, setPlanLimits] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(connector.planLimits).map(([plan, limit]) => [plan, String(limit)]),
    ),
  );
  const field = (key: keyof typeof form, label: string, hint?: string) => (
    <FormField id={`com-${key}`} label={label} hint={hint}>
      <Input
        id={`com-${key}`}
        inputMode="decimal"
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </FormField>
  );
  const margin = toCents(form.price) - toCents(form.cost);
  return (
    <section className="vj-card">
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save(
            () =>
              hubAdmin.update(connector.key, {
                creditsPerCall: Number(form.creditsPerCall),
                costCents: toCents(form.cost),
                priceCents: toCents(form.price),
                monthlyLimitOrg: numberOrNull(form.monthlyLimitOrg),
                monthlyLimitUser: numberOrNull(form.monthlyLimitUser),
                cacheTtlSeconds: Number(form.cacheMinutes) * 60,
                planLimits: Object.fromEntries(
                  Object.entries(planLimits)
                    .filter(([, limit]) => limit.trim() !== "")
                    .map(([plan, limit]) => [plan, Number(limit)]),
                ),
              }),
            "Custos e limites salvos.",
          );
        }}
      >
        <h3 className="vj-card-title">Custos, preço e limites</h3>
        <div className="vj-feature-grid">
          {field("creditsPerCall", "Créditos por chamada")}
          {field("cost", "Custo do fornecedor (R$)")}
          {field(
            "price",
            "Preço ao cliente (R$)",
            Number.isFinite(margin) ? `Margem: R$ ${(margin / 100).toFixed(2)}` : undefined,
          )}
          {field("monthlyLimitOrg", "Limite mensal por organização", "Vazio = sem limite.")}
          {field("monthlyLimitUser", "Limite mensal por usuário", "Vazio = sem limite.")}
          {field("cacheMinutes", "Reaproveitar resposta por (minutos)", "0 = sempre consultar.")}
        </div>
        <fieldset className="vj-stack">
          <legend>Usos por mês em cada plano</legend>
          <p className="vj-hint">Vazio não limita. Zero bloqueia a integração naquele plano.</p>
          <div className="vj-filters">
            {PLANS.map(([sku, name]) => (
              <label key={sku} htmlFor={`com-${sku}`}>
                {name}
                <Input
                  id={`com-${sku}`}
                  type="number"
                  min={0}
                  value={planLimits[sku] ?? ""}
                  onChange={(e) => setPlanLimits({ ...planLimits, [sku]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <p className="vj-hint">
          O preço em reais fica registrado no uso; a cobrança automática em dinheiro não é feita por
          aqui.
        </p>
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Salvar custos e limites
          </Button>
        </div>
      </form>
    </section>
  );
}

function Technical({ connector, busy, save }: PanelProps) {
  const [form, setForm] = useState({
    name: connector.name,
    purpose: connector.purpose,
    category: connector.category as string,
    accessMode: connector.accessMode as string,
    protocol: connector.protocol as string,
    credentialScope: connector.credentialScope as string,
    officialUrl: connector.officialUrl ?? "",
    docsUrl: connector.docsUrl ?? "",
    baseUrl: connector.baseUrl ?? "",
    limitations: connector.limitations ?? "",
    timeoutMs: String(connector.timeoutMs),
    auth: JSON.stringify(connector.auth, null, 2),
    operations: JSON.stringify(connector.operations, null, 2),
  });
  const [jsonError, setJsonError] = useState<string | null>(null);
  const bind = (key: keyof typeof form) => ({
    id: `tec-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  const select = (key: keyof typeof form, label: string, options: Array<[string, string]>) => (
    <FormField id={`tec-${key}`} label={label}>
      <Select {...bind(key)}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </Select>
    </FormField>
  );

  function submit() {
    let auth: unknown;
    let operations: unknown;
    try {
      auth = JSON.parse(form.auth);
      operations = JSON.parse(form.operations);
    } catch {
      setJsonError("Autenticação ou operações não estão em JSON válido.");
      return;
    }
    setJsonError(null);
    void save(
      () =>
        hubAdmin.update(connector.key, {
          name: form.name,
          purpose: form.purpose,
          category: form.category,
          accessMode: form.accessMode,
          protocol: form.protocol,
          credentialScope: form.credentialScope,
          officialUrl: form.officialUrl || null,
          docsUrl: form.docsUrl || null,
          baseUrl: form.baseUrl || null,
          limitations: form.limitations || null,
          timeoutMs: Number(form.timeoutMs),
          auth,
          operations,
        }),
      "Configuração salva.",
    );
  }

  return (
    <details className="vj-card">
      <summary>Configuração técnica</summary>
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Alert tone="warning" title="Mudanças técnicas desativam a integração">
          Alterar endereço, autenticação ou operações exige novo teste e nova homologação. Trocar o
          endereço ou a autenticação também apaga as credenciais salvas.
        </Alert>
        <div className="vj-feature-grid">
          <FormField id="tec-name" label="Nome">
            <Input {...bind("name")} required />
          </FormField>
          {select(
            "category",
            "Área",
            INTEGRATION_CATEGORIES.map((key) => [key, INTEGRATION_CATEGORY_LABELS[key]]),
          )}
          {select(
            "accessMode",
            "Classificação",
            INTEGRATION_ACCESS_MODES.map((key) => [key, INTEGRATION_ACCESS_MODE_LABELS[key]]),
          )}
          {select(
            "protocol",
            "Protocolo",
            INTEGRATION_PROTOCOLS.map((key) => [
              key,
              key === "none" ? "Nenhum" : key.toUpperCase(),
            ]),
          )}
          {select(
            "credentialScope",
            "Credencial",
            INTEGRATION_CREDENTIAL_SCOPES.map((key) => [key, SCOPES[key]]),
          )}
          <FormField id="tec-timeoutMs" label="Tempo máximo (ms)">
            <Input {...bind("timeoutMs")} inputMode="numeric" />
          </FormField>
        </div>
        <FormField id="tec-purpose" label="Finalidade">
          <Textarea {...bind("purpose")} rows={2} />
        </FormField>
        <FormField id="tec-baseUrl" label="Endereço base da API">
          <Input {...bind("baseUrl")} type="url" placeholder="https://" />
        </FormField>
        <FormField id="tec-officialUrl" label="Site oficial">
          <Input {...bind("officialUrl")} type="url" placeholder="https://" />
        </FormField>
        <FormField id="tec-docsUrl" label="Documentação">
          <Input {...bind("docsUrl")} type="url" placeholder="https://" />
        </FormField>
        <FormField id="tec-limitations" label="Limitações exibidas ao usuário">
          <Textarea {...bind("limitations")} rows={2} />
        </FormField>
        <FormField
          id="tec-auth"
          label="Autenticação (JSON)"
          hint="Campos e modelos com {{cred.campo}}. Não coloque segredos aqui."
        >
          <Textarea {...bind("auth")} rows={10} spellCheck={false} />
        </FormField>
        <FormField
          id="tec-operations"
          label="Operações (JSON)"
          hint="Endpoints, parâmetros {{param.campo}}, corpo e mapeamento da resposta."
        >
          <Textarea {...bind("operations")} rows={16} spellCheck={false} />
        </FormField>
        {jsonError ? <Alert tone="error" title={jsonError} /> : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Salvar configuração
          </Button>
          {connector.source === "catalog" ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Descartar as mudanças técnicas e voltar ao padrão?")) {
                  void save(() => hubAdmin.restore(connector.key), "Definição padrão restaurada.");
                }
              }}
            >
              Restaurar padrão
            </Button>
          ) : null}
        </div>
      </form>
    </details>
  );
}

function Duplicate({ connector, busy, save }: PanelProps) {
  const [form, setForm] = useState({ key: "", name: "", baseUrl: "" });
  return (
    <details className="vj-card">
      <summary>Duplicar para outro tribunal ou unidade</summary>
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save(
            () =>
              hubAdmin.duplicate(connector.key, {
                key: form.key,
                name: form.name,
                ...(form.baseUrl ? { baseUrl: form.baseUrl } : {}),
              }),
            "Cópia criada.",
          );
        }}
      >
        <FormField id="dup-key" label="Chave" hint="Ex.: pje-tjpb">
          <Input
            id="dup-key"
            required
            value={form.key}
            onChange={(e) => setForm({ ...form, key: e.target.value })}
          />
        </FormField>
        <FormField id="dup-name" label="Nome" hint="Ex.: PJe – TJPB">
          <Input
            id="dup-name"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </FormField>
        <FormField id="dup-url" label="Endereço base da API (opcional)">
          <Input
            id="dup-url"
            type="url"
            placeholder="https://"
            value={form.baseUrl}
            onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
          />
        </FormField>
        <div className="vj-form-actions">
          <Button type="submit" variant="secondary" loading={busy}>
            Duplicar
          </Button>
        </div>
      </form>
    </details>
  );
}
