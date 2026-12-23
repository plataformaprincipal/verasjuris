"use client";

import { FILING_OPERATIONS, INTEGRATION_ACCESS_MODE_LABELS } from "@verasjuris/types";
import { Alert, Button, FormField, Input, Select } from "@verasjuris/ui";
import { useEffect, useRef, useState } from "react";
import { fetchDocuments, type DocumentSummary } from "../../lib/documents";
import {
  hub,
  hubError,
  isApiFailure,
  money,
  readConfirmation,
  type HubConfirmation,
  type HubConnector,
  type HubResult,
} from "../../lib/integration-hub";
import { ImportPanel } from "./import-panel";
import { CredentialFields, ParamFields, ResultView, StatusBadge } from "./shared";

type Props = {
  orgId: string;
  connector: HubConnector;
  permissions: string[];
  onBack: () => void;
  onChanged: () => void;
};

export function ConnectorDetail({ orgId, connector, permissions, onBack, onChanged }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const operational = connector.status === "operational";
  const isFiling = connector.operations.some((item) => item.key === FILING_OPERATIONS.intermediate);

  return (
    <div className="vj-stack">
      <div>
        <Button variant="ghost" onClick={onBack}>
          Voltar à lista
        </Button>
      </div>
      <section className="vj-card vj-stack">
        <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
          <h2 ref={heading} tabIndex={-1} className="vj-section-title">
            {connector.name}
          </h2>
          <StatusBadge status={connector.status} native={Boolean(connector.nativePath)} />
        </div>
        <p>{connector.purpose}</p>
        <p className="vj-meta">{INTEGRATION_ACCESS_MODE_LABELS[connector.accessMode]}</p>
        {connector.limitations ? <p className="vj-hint">{connector.limitations}</p> : null}
        <div className="vj-inline-actions">
          {connector.nativePath ? (
            <a className="vj-button vj-button-primary" href={connector.nativePath}>
              Abrir no VerasJuris
            </a>
          ) : null}
          {isFiling ? (
            <a className="vj-button vj-button-primary" href="/app/peticionar">
              Peticionar
            </a>
          ) : null}
          {connector.officialUrl ? (
            <a
              className="vj-button vj-button-secondary"
              href={connector.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir site oficial (nova aba)
            </a>
          ) : null}
        </div>
      </section>

      {connector.callable && !operational ? (
        <Alert tone="info" title="Ainda não disponível">
          Esta conexão está preparada, mas falta concluir a homologação. Até lá, nenhuma consulta é
          feita.
        </Alert>
      ) : null}

      {connector.credential && permissions.includes("integration.credential.manage") ? (
        <Credentials orgId={orgId} connector={connector} onChanged={onChanged} />
      ) : null}
      {!connector.callable && permissions.includes("integration.manage") ? (
        <ImportPanel orgId={orgId} connector={connector} />
      ) : null}
      {connector.callable && operational && permissions.includes("integration.manage") ? (
        <RunOperation orgId={orgId} connector={connector} onChanged={onChanged} />
      ) : null}
      {operational && connector.callable && permissions.includes("integration.webhook.manage") ? (
        <WebhookForm orgId={orgId} connector={connector} />
      ) : null}
    </div>
  );
}

function Credentials({ orgId, connector, onChanged }: Omit<Props, "permissions" | "onBack">) {
  const credential = connector.credential!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    const result = await task();
    setBusy(false);
    if (isApiFailure(result as never)) {
      setError(hubError(result as never));
      return;
    }
    setValues({});
    onChanged();
  }

  return (
    <section className="vj-card">
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void act(() => hub.saveCredentials(orgId, connector.key, values));
        }}
      >
        <h3 className="vj-card-title">Credencial da organização</h3>
        <p className="vj-hint">
          {credential.connected
            ? "Há uma credencial salva. Preencha de novo para substituir."
            : credential.required
              ? "Necessária para usar esta integração."
              : "Opcional: use o seu próprio contrato com o fornecedor."}{" "}
          Os dados são guardados cifrados e não voltam a ser exibidos.
        </p>
        <CredentialFields
          idPrefix="cred"
          fields={credential.fields}
          values={values}
          onChange={setValues}
        />
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Salvar credencial
          </Button>
          {credential.connected ? (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Remover a credencial desta organização?")) {
                  void act(() => hub.removeCredentials(orgId, connector.key));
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

function RunOperation({ orgId, connector, onChanged }: Omit<Props, "permissions" | "onBack">) {
  // Peticionamento tem tela própria, com autorização do advogado e assinatura.
  const available = connector.operations.filter(
    (item) => item.available && !Object.values(FILING_OPERATIONS).includes(item.key),
  );
  const [operationKey, setOperationKey] = useState(available[0]?.key ?? "");
  const operation = available.find((item) => item.key === operationKey);
  const [values, setValues] = useState<Record<string, string>>({});
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<HubConfirmation | null>(null);
  const [result, setResult] = useState<HubResult | null>(null);
  /** A mesma chave vale para o mesmo formulário: reenviar não duplica o ato. */
  const idempotencyKey = useRef(crypto.randomUUID());
  const needsDocuments = operation?.params.some((item) => item.type === "document") ?? false;

  useEffect(() => {
    if (!needsDocuments || documents) return;
    void fetchDocuments(orgId, { limit: 100 }).then((res) =>
      setDocuments(isApiFailure(res) ? [] : res.items),
    );
  }, [needsDocuments, documents, orgId]);

  function change(next: Record<string, string>) {
    setValues(next);
    setPending(null);
    idempotencyKey.current = crypto.randomUUID();
  }

  async function run(confirm?: HubConfirmation) {
    if (!operation) return;
    setBusy(true);
    setError(null);
    setResult(null);
    const params = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ""));
    const res = await hub.execute(orgId, connector.key, operation.key, {
      params,
      ...(operation.mutating ? { idempotencyKey: idempotencyKey.current } : {}),
      ...(confirm ? { confirm } : {}),
    });
    setBusy(false);
    if (isApiFailure(res)) {
      const quote = readConfirmation(res);
      setPending(quote);
      if (!quote) setError(hubError(res));
      return;
    }
    setPending(null);
    setResult(res);
    onChanged();
  }

  if (!operation) return null;
  const outcome = result?.execution;
  return (
    <section className="vj-card">
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <h3 className="vj-card-title">Usar agora</h3>
        <FormField id="hub-operation" label="Operação" hint={operation.description ?? undefined}>
          <Select
            id="hub-operation"
            value={operationKey}
            onChange={(e) => {
              setOperationKey(e.target.value);
              change({});
              setResult(null);
              setError(null);
            }}
          >
            {available.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
        <ParamFields
          idPrefix="param"
          params={operation.params}
          values={values}
          onChange={change}
          renderDocument={(param, id) => (
            <Select
              id={id}
              value={values[param.key] ?? ""}
              required={param.required}
              onChange={(e) => change({ ...values, [param.key]: e.target.value })}
            >
              <option value="">
                {documents === null ? "Carregando documentos…" : "Selecione um documento"}
              </option>
              {(documents ?? []).map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title}
                </option>
              ))}
            </Select>
          )}
        />
        {error ? <Alert tone="error" title={error} /> : null}
        {pending ? (
          <fieldset className="vj-stack" style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="vj-visually-hidden">Confirmação</legend>
            <Alert tone="warning" title="Confirme antes de enviar">
              {[
                pending.credits > 0 ? `Usa ${pending.credits} crédito(s).` : "",
                pending.priceCents > 0 ? `Preço: ${money(pending.priceCents)}.` : "",
                pending.externalEffect
                  ? `O envio produz efeito em ${connector.name} e não pode ser desfeito por aqui.`
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
            </Alert>
            <div className="vj-form-actions">
              <Button loading={busy} onClick={() => void run(pending)}>
                Confirmar e enviar
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => setPending(null)}>
                Cancelar
              </Button>
            </div>
          </fieldset>
        ) : (
          <div className="vj-form-actions">
            <Button type="submit" loading={busy} loadingLabel="Consultando">
              {operation.mutating ? "Revisar envio" : "Consultar"}
            </Button>
          </div>
        )}
      </form>
      {result && outcome ? (
        <div className="vj-stack" aria-live="polite">
          <Alert
            tone={
              outcome.status === "failed"
                ? "error"
                : outcome.status === "uncertain"
                  ? "warning"
                  : "success"
            }
            title={
              outcome.status === "failed"
                ? "Não concluída"
                : outcome.status === "uncertain"
                  ? "Resultado incerto"
                  : result.replayed
                    ? "Este envio já tinha sido feito"
                    : result.cached
                      ? "Resposta recente reaproveitada, sem nova cobrança"
                      : "Concluída"
            }
          >
            {outcome.message}
          </Alert>
          <ResultView output={result.output} data={result.data} />
        </div>
      ) : null}
    </section>
  );
}

function WebhookForm({ orgId, connector }: { orgId: string; connector: HubConnector }) {
  const [signatureHeader, setSignatureHeader] = useState("");
  const [signingSecret, setSigningSecret] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    setError(null);
    const res = await hub.createWebhook(orgId, connector.key, {
      ...(signatureHeader ? { signatureHeader } : {}),
      ...(signingSecret ? { signingSecret } : {}),
    });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setSigningSecret("");
    setUrl(`${window.location.origin}/api${res.path}`);
  }

  return (
    <details className="vj-card">
      <summary>Receber avisos deste sistema (webhook)</summary>
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <p className="vj-hint">
          Gera um endereço para o fornecedor avisar o VerasJuris. Os avisos são apenas registrados.
          Se o fornecedor assina com HMAC SHA-256, informe o cabeçalho e o segredo.
        </p>
        <FormField id="wh-header" label="Cabeçalho da assinatura (opcional)">
          <Input
            id="wh-header"
            value={signatureHeader}
            onChange={(e) => setSignatureHeader(e.target.value)}
          />
        </FormField>
        <FormField id="wh-secret" label="Segredo da assinatura (opcional)">
          <Input
            id="wh-secret"
            type="password"
            autoComplete="off"
            value={signingSecret}
            onChange={(e) => setSigningSecret(e.target.value)}
          />
        </FormField>
        {error ? <Alert tone="error" title={error} /> : null}
        {url ? (
          <Alert tone="success" title="Copie agora: o endereço não será exibido de novo">
            <code style={{ overflowWrap: "anywhere" }}>{url}</code>
          </Alert>
        ) : null}
        <div className="vj-form-actions">
          <Button type="submit" variant="secondary" loading={busy}>
            Gerar endereço
          </Button>
        </div>
      </form>
    </details>
  );
}
