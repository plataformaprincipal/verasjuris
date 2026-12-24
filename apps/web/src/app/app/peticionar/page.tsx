"use client";

import {
  FILING_OPERATIONS,
  FILING_PURPOSE_LABELS,
  INTEGRATION_FILING_STATUS_LABELS,
  type IntegrationFilingStatus,
} from "@verasjuris/types";
import {
  Alert,
  Badge,
  Breadcrumb,
  Button,
  EmptyState,
  FormField,
  Input,
  Select,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { FilingForm } from "../../../components/integration-hub/filing-form";
import { fetchDocuments, type DocumentSummary } from "../../../lib/documents";
import {
  dateTime,
  formatProcessNumber,
  hub,
  hubError,
  isApiFailure,
  money,
  readBase64,
  type HubConnector,
  type HubCertificate,
  type HubFiling,
  type HubFilingEvent,
} from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

const TONES: Record<IntegrationFilingStatus, "neutral" | "success" | "warning" | "error"> = {
  draft: "neutral",
  sending: "warning",
  protocolled: "success",
  rejected: "error",
  uncertain: "warning",
};

type Lawyer = { name: string; oab: string } | null;

export default function FilingPage() {
  const { ready, orgId, permissions } = useOrgContext();
  const [connectors, setConnectors] = useState<HubConnector[]>([]);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [filings, setFilings] = useState<HubFiling[] | null>(null);
  const [lawyer, setLawyer] = useState<Lawyer>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const canRead = permissions.includes("integration.read");
  const canManage = permissions.includes("integration.manage");

  const load = useCallback(async () => {
    if (!orgId) return;
    const [list, catalog, docs] = await Promise.all([
      hub.filings(orgId),
      hub.connectors(orgId),
      fetchDocuments(orgId, { limit: 100 }),
    ]);
    if (isApiFailure(list)) {
      setError(hubError(list));
      setFilings([]);
      return;
    }
    setError(null);
    setFilings(list.items);
    setLawyer(list.lawyer);
    if (!isApiFailure(catalog)) {
      setConnectors(
        catalog.items.filter((item) =>
          item.operations.some((op) => op.key === FILING_OPERATIONS.intermediate && op.available),
        ),
      );
    }
    if (!isApiFailure(docs)) setDocuments(docs.items);
  }, [orgId]);
  useEffect(() => {
    if (ready && orgId && canRead) void load();
  }, [ready, orgId, canRead, load]);

  if (!ready) return <LoadingState label="Carregando" />;
  if (!orgId || !canRead) {
    return (
      <EmptyState title="Sem acesso">
        Escolha uma organização em que você seja proprietário ou administrador.
      </EmptyState>
    );
  }
  return (
    <div className="vj-stack">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Peticionar" }]} />
      <PageHeader
        title="Peticionamento eletrônico"
        description="Prepare, autorize, assine, protocole e acompanhe. O envio só acontece com a autorização do advogado."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {filings === null ? <LoadingState label="Carregando protocolos" /> : null}
      {filings && connectors.length === 0 ? (
        <Alert tone="info" title="Conecte o seu tribunal para peticionar">
          Use o seu acesso e o seu certificado A1. O teste é feito na hora.{" "}
          <a href="/app/conexoes#conectar">Conectar tribunal</a>
        </Alert>
      ) : null}
      {filings && canManage && !lawyer ? (
        <Alert tone="info" title="Preencha a sua OAB para autorizar protocolos">
          <a href="/app/perfis">Abrir perfis profissionais</a>
        </Alert>
      ) : null}
      {canManage && connectors.length > 0 ? (
        creating ? (
          <>
            <div>
              <Button variant="ghost" onClick={() => setCreating(false)}>
                Voltar à lista
              </Button>
            </div>
            <FilingForm
              orgId={orgId}
              connectors={connectors}
              documents={documents}
              onCreated={() => {
                setCreating(false);
                void load();
              }}
            />
          </>
        ) : (
          <div>
            <Button onClick={() => setCreating(true)}>Novo protocolo</Button>
          </div>
        )
      ) : null}
      {!creating && filings?.length === 0 ? (
        <EmptyState title="Nenhum protocolo">Os envios e rascunhos aparecem aqui.</EmptyState>
      ) : null}
      {creating
        ? null
        : filings?.map((filing) => (
            <FilingCard
              key={filing.id}
              orgId={orgId}
              filing={filing}
              lawyer={canManage ? lawyer : null}
              canManage={canManage}
              connector={connectors.find((item) => item.name === filing.connectorName)}
              onChanged={() => void load()}
            />
          ))}
    </div>
  );
}

function FilingCard({
  orgId,
  filing,
  lawyer,
  canManage,
  connector,
  onChanged,
}: {
  orgId: string;
  filing: HubFiling;
  lawyer: Lawyer;
  canManage: boolean;
  connector: HubConnector | undefined;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [processNumber, setProcessNumber] = useState("");
  const pending = filing.status === "draft" || filing.status === "rejected";
  const sent = filing.status === "protocolled" || filing.status === "uncertain";
  const price = connector
    ? {
        credits: connector.creditsPerCall,
        priceCents: connector.credential?.connected ? 0 : connector.priceCents,
      }
    : null;

  async function act(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    const res = await task();
    setBusy(false);
    if (isApiFailure(res as never)) {
      setError(hubError(res as never));
      return;
    }
    onChanged();
  }

  return (
    <article className="vj-card vj-stack">
      <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
        <h2 className="vj-card-title">{filing.title}</h2>
        <Badge tone={TONES[filing.status]}>{INTEGRATION_FILING_STATUS_LABELS[filing.status]}</Badge>
      </div>
      <p className="vj-meta">
        {FILING_PURPOSE_LABELS[filing.purpose]} ·{" "}
        {filing.kind === "initial" ? "processo novo" : "processo existente"} ·{" "}
        {filing.connectorName} · {filing.attachments} anexo(s)
      </p>
      {filing.processNumber ? <p>Processo {formatProcessNumber(filing.processNumber)}</p> : null}
      {filing.message ? (
        <Alert tone={filing.status === "uncertain" ? "warning" : "error"} title={filing.message} />
      ) : null}
      {filing.protocol ? (
        <p>
          <strong>Protocolo {filing.protocol}</strong>
        </p>
      ) : null}
      {filing.authorization ? (
        <p className="vj-hint">
          Autorizado por {filing.authorization.name} (OAB {filing.authorization.oab}) em{" "}
          {dateTime(filing.authorizedAt)}.{" "}
          {filing.authorization.certificate
            ? `Assinado com o certificado de ${filing.authorization.certificate.split(":")[0]}.`
            : "PDF enviado já assinado."}
        </p>
      ) : null}
      {filing.hasReceipt ? (
        <div>
          <a
            className="vj-button vj-button-secondary"
            href={hub.receiptUrl(orgId, filing.id)}
            target="_blank"
            rel="noopener"
          >
            Abrir recibo do tribunal
          </a>
        </div>
      ) : null}
      {filing.movements.length > 0 ? (
        <details>
          <summary>Andamento, consultado em {dateTime(filing.lastTrackedAt)}</summary>
          <ul>
            {filing.movements.map((move) => (
              <li key={`${move.at}-${move.description}`}>
                {dateTime(move.at)}: {move.description}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <History orgId={orgId} filing={filing} />
      {filing.status === "uncertain" && lawyer ? (
        <ResolveForm
          filing={filing}
          busy={busy}
          onResolve={(body) => void act(() => hub.resolveFiling(orgId, filing.id, body))}
        />
      ) : null}

      {pending && lawyer && price ? (
        <SendForm orgId={orgId} filing={filing} lawyer={lawyer} price={price} onSent={onChanged} />
      ) : null}
      {pending && lawyer ? (
        <ManualForm
          filing={filing}
          url={connector?.officialUrl ?? null}
          busy={busy}
          onFiled={(protocol) =>
            void act(() =>
              hub.resolveFiling(orgId, filing.id, { outcome: "filed_manually", protocol }),
            )
          }
        />
      ) : null}
      {filing.status === "draft" && canManage ? (
        <div>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Descartar o rascunho "${filing.title}"?`)) {
                void act(() => hub.deleteFiling(orgId, filing.id));
              }
            }}
          >
            Descartar rascunho
          </Button>
        </div>
      ) : null}
      {sent && canManage && price ? (
        <form
          className="vj-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void act(() =>
              hub.trackFiling(orgId, filing.id, {
                ...(processNumber ? { processNumber } : {}),
                confirm: price,
              }),
            );
          }}
        >
          {filing.processNumber ? null : (
            <FormField id={`trk-${filing.id}`} label="Número do processo distribuído">
              <Input
                id={`trk-${filing.id}`}
                inputMode="numeric"
                required
                value={processNumber}
                onChange={(e) => setProcessNumber(e.target.value)}
              />
            </FormField>
          )}
          <div className="vj-form-actions">
            <Button type="submit" variant="secondary" loading={busy} loadingLabel="Consultando">
              Consultar andamento{price.credits > 0 ? ` (${price.credits} crédito)` : ""}
            </Button>
          </div>
        </form>
      ) : null}
    </article>
  );
}

function History({ orgId, filing }: { orgId: string; filing: HubFiling }) {
  const [items, setItems] = useState<HubFilingEvent[] | null>(null);
  async function open() {
    const res = await hub.filingHistory(orgId, filing.id);
    if (!isApiFailure(res)) setItems(res.items);
  }
  return (
    <details onToggle={(event) => (event.currentTarget.open ? void open() : undefined)}>
      <summary>Histórico de auditoria</summary>
      <ul>
        {(items ?? []).map((item) => (
          <li key={item.id}>
            {dateTime(item.at)}: {item.label}
            {item.result ? ` (${item.result})` : ""}, por {item.by ?? "sistema"}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Tribunal que não aceita o envio integrado: a pessoa protocola lá e registra aqui. */
function ManualForm({
  filing,
  url,
  busy,
  onFiled,
}: {
  filing: HubFiling;
  url: string | null;
  busy: boolean;
  onFiled: (protocol: string) => void;
}) {
  const [protocol, setProtocol] = useState("");
  const id = `man-${filing.id}`;
  return (
    <details open={filing.status === "rejected"}>
      <summary>Protocolar no site do tribunal</summary>
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          onFiled(protocol);
        }}
      >
        <ol className="vj-steps">
          <li>
            Baixe a petição e os anexos em <a href="/app/documentos">Documentos</a>.
          </li>
          <li>
            Entre no site do tribunal com o seu certificado
            {url ? (
              <>
                {" "}
                (
                <a href={url} target="_blank" rel="noopener noreferrer">
                  página do tribunal
                </a>
                )
              </>
            ) : null}{" "}
            e faça o protocolo.
          </li>
          <li>Registre o número aqui para acompanhar.</li>
        </ol>
        <FormField id={id} label="Número do protocolo">
          <Input id={id} required value={protocol} onChange={(e) => setProtocol(e.target.value)} />
        </FormField>
        <div className="vj-form-actions">
          <Button type="submit" variant="secondary" loading={busy}>
            Registrar protocolo
          </Button>
        </div>
      </form>
    </details>
  );
}

/** A resposta do tribunal se perdeu: o advogado confere e registra o desfecho. */
function ResolveForm({
  filing,
  busy,
  onResolve,
}: {
  filing: HubFiling;
  busy: boolean;
  onResolve: (body: unknown) => void;
}) {
  const [protocol, setProtocol] = useState("");
  const id = `res-${filing.id}`;
  return (
    <form
      className="vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        onResolve({ outcome: "received", protocol });
      }}
    >
      <p>Abra o processo no site do tribunal e veja se a petição entrou.</p>
      <FormField id={id} label="Se entrou, número do protocolo">
        <Input id={id} required value={protocol} onChange={(e) => setProtocol(e.target.value)} />
      </FormField>
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Registrar protocolo
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Você conferiu que a petição NÃO entrou no tribunal?")) {
              onResolve({ outcome: "not_received" });
            }
          }}
        >
          Não entrou
        </Button>
      </div>
    </form>
  );
}

function SendForm({
  orgId,
  filing,
  lawyer,
  price,
  onSent,
}: {
  orgId: string;
  filing: HubFiling;
  lawyer: NonNullable<Lawyer>;
  price: { credits: number; priceCents: number };
  onSent: () => void;
}) {
  const [certificates, setCertificates] = useState<HubCertificate[]>([]);
  const [certificateId, setCertificateId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void hub.connections(orgId).then((res) => {
      if (isApiFailure(res)) return;
      const valid = res.certificates.filter((item) => item.daysLeft >= 0);
      setCertificates(valid);
      setCertificateId(valid[0]?.id ?? "");
    });
  }, [orgId]);

  async function send() {
    setBusy(true);
    setError(null);
    const res = await hub.sendFiling(orgId, filing.id, {
      authorize: authorized,
      confirm: price,
      ...(certificateId ? { certificateId } : {}),
      ...(file && !certificateId
        ? { certificate: { pfxBase64: await readBase64(file), password } }
        : {}),
    });
    setBusy(false);
    setPassword("");
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    onSent();
  }

  const id = `send-${filing.id}`;
  return (
    <details>
      <summary>Autorizar e protocolar</summary>
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {certificates.length > 0 ? (
          <FormField id={`${id}-saved`} label="Assinar com">
            <Select
              id={`${id}-saved`}
              value={certificateId}
              onChange={(e) => setCertificateId(e.target.value)}
            >
              {certificates.map((item) => (
                <option key={item.id} value={item.id}>
                  Certificado de {item.holderName}
                </option>
              ))}
              <option value="">Outro certificado ou PDFs já assinados</option>
            </Select>
          </FormField>
        ) : null}
        {certificateId ? null : (
          <FormField
            id={`${id}-pfx`}
            label="Certificado A1 (.pfx)"
            hint="Assina a petição e os anexos. É usado só neste envio. Para não enviar sempre, guarde em Minhas conexões. Deixe vazio se os PDFs já estão assinados, por exemplo com token A3."
          >
            <input
              id={`${id}-pfx`}
              type="file"
              accept=".pfx,.p12"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </FormField>
        )}
        {file && !certificateId ? (
          <FormField id={`${id}-pwd`} label="Senha do certificado">
            <Input
              id={`${id}-pwd`}
              type="password"
              autoComplete="off"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </FormField>
        ) : null}
        <label style={{ display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
          <input
            type="checkbox"
            required
            checked={authorized}
            onChange={(e) => setAuthorized(e.target.checked)}
          />
          Eu, {lawyer.name}, OAB {lawyer.oab}, revisei os documentos e autorizo este protocolo. Sei
          que ele não pode ser desfeito por aqui.
        </label>
        {price.credits > 0 || price.priceCents > 0 ? (
          <p className="vj-hint">
            Custo: {price.credits} crédito(s)
            {price.priceCents > 0 ? ` e ${money(price.priceCents)}` : ""}.
          </p>
        ) : null}
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy} loadingLabel="Enviando ao tribunal">
            Assinar e protocolar
          </Button>
        </div>
      </form>
    </details>
  );
}
