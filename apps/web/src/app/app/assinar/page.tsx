"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  ButtonLink,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { useEffect, useRef, useState } from "react";
import { DocumentPicker } from "../../../components/document-picker";
import {
  hub,
  hubError,
  isApiFailure,
  money,
  type HubConfirmation,
  type HubConnector,
} from "../../../lib/integration-hub";
import {
  sendForSignature,
  signatureProviders,
  type SignatureInput,
} from "../../../lib/signature-flow";
import { useOrgContext } from "../../../lib/use-org-context";

const EMPTY: SignatureInput = {
  documentId: "",
  title: "",
  signerName: "",
  signerEmail: "",
  message: "",
};

export default function SignPage() {
  const { ready, orgId, permissions } = useOrgContext();
  const [providers, setProviders] = useState<HubConnector[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canUse = permissions.includes("integration.manage");
  useEffect(() => {
    if (!ready || !orgId) return;
    void hub.connectors(orgId).then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      setProviders(isApiFailure(res) ? [] : signatureProviders(res.items));
    });
  }, [ready, orgId]);

  if (!ready) return <LoadingState label="Carregando" />;
  if (!orgId || !canUse) {
    return (
      <EmptyState title="Sem permissão">
        Peça ao proprietário ou administrador da organização.
      </EmptyState>
    );
  }
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Assinar" }]} />
      <PageHeader
        title="Enviar para assinatura"
        description="Escolha o PDF e quem assina. O convite chega por e-mail, pelo serviço que você conectou."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {providers === null ? <LoadingState label="Carregando serviços" /> : null}
      {providers?.length === 0 && !error ? (
        <div className="vj-card vj-stack">
          <h2 className="vj-card-title">Conecte um serviço de assinatura</h2>
          <p>Funciona com Clicksign, ZapSign, D4Sign, DocuSign e Autentique, na sua conta.</p>
          <div>
            <ButtonLink href="/app/conexoes#conectar">Conectar serviço</ButtonLink>
          </div>
        </div>
      ) : null}
      {providers && providers.length > 0 ? <SignForm orgId={orgId} providers={providers} /> : null}
    </div>
  );
}

function SignForm({ orgId, providers }: { orgId: string; providers: HubConnector[] }) {
  const [provider, setProvider] = useState(providers[0]!.key);
  const [input, setInput] = useState(EMPTY);
  const [safes, setSafes] = useState<Array<{ id: string; name: string }>>([]);
  const [safe, setSafe] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<HubConfirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ link: string | null } | null>(null);
  const runKey = useRef(crypto.randomUUID());

  useEffect(() => {
    if (provider !== "d4sign") return;
    void hub.execute(orgId, "d4sign", "listar_cofres", { params: {} }).then((res) => {
      if (isApiFailure(res)) {
        setError(hubError(res));
        return;
      }
      const rows = Array.isArray(res.data) ? (res.data as Array<Record<string, string>>) : [];
      const items = rows
        .filter((row) => row.uuid_safe)
        .map((row) => ({ id: row.uuid_safe!, name: row["name-safe"] ?? row.uuid_safe! }));
      setSafes(items);
      setSafe(items[0]?.id ?? "");
    });
  }, [provider, orgId]);

  function change(patch: Partial<SignatureInput>) {
    setInput({ ...input, ...patch });
    setConfirmation(null);
    setSent(null);
    runKey.current = crypto.randomUUID();
  }

  async function send(confirmed: boolean) {
    setError(null);
    setSent(null);
    const res = await sendForSignature(orgId, provider, input, safe ? { cofre: safe } : {}, {
      confirmed,
      runKey: runKey.current,
      onStep: setStep,
    });
    setStep(null);
    setConfirmation(res.status === "confirm" ? res.confirmation : null);
    if (res.status === "sent") {
      setSent({ link: res.link });
      setInput(EMPTY);
      runKey.current = crypto.randomUUID();
    }
    if (res.status === "failed") {
      setError(
        res.partial
          ? `${res.message} Uma parte já foi criada no serviço: confira lá antes de repetir.`
          : res.message,
      );
    }
  }

  const name = providers.find((item) => item.key === provider)?.name ?? "";
  return (
    <form
      className="vj-card vj-stack vj-form-narrow"
      onSubmit={(event) => {
        event.preventDefault();
        void send(confirmation !== null);
      }}
    >
      {providers.length > 1 ? (
        <FormField id="sign-provider" label="Serviço">
          <Select
            id="sign-provider"
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value);
              change({});
            }}
          >
            {providers.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
      ) : (
        <p className="vj-hint">Enviado pela sua conta {name}.</p>
      )}
      {provider === "d4sign" ? (
        <FormField id="sign-safe" label="Cofre">
          <Select id="sign-safe" required value={safe} onChange={(e) => setSafe(e.target.value)}>
            {safes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      <DocumentPicker
        orgId={orgId}
        label="Documento em PDF"
        value={input.documentId}
        onChange={(documentId) => change({ documentId })}
      />
      <FormField id="sign-title" label="Título">
        <Input
          id="sign-title"
          required
          maxLength={120}
          placeholder="Ex.: Contrato de honorários"
          value={input.title}
          onChange={(e) => change({ title: e.target.value })}
        />
      </FormField>
      <FormField id="sign-name" label="Nome de quem assina" hint="Nome completo.">
        <Input
          id="sign-name"
          required
          pattern=".*\S\s+\S.*"
          title="Nome e sobrenome"
          value={input.signerName}
          onChange={(e) => change({ signerName: e.target.value })}
        />
      </FormField>
      <FormField id="sign-email" label="E-mail de quem assina">
        <Input
          id="sign-email"
          type="email"
          required
          value={input.signerEmail}
          onChange={(e) => change({ signerEmail: e.target.value })}
        />
      </FormField>
      {error ? <Alert tone="error" title={error} /> : null}
      {sent ? (
        <Alert tone="success" title="Convite enviado">
          {sent.link ? (
            <a href={sent.link} target="_blank" rel="noopener noreferrer">
              Abrir o link de assinatura
            </a>
          ) : (
            `Acompanhe na sua conta ${name}.`
          )}
        </Alert>
      ) : null}
      {confirmation ? (
        <Alert tone="warning" title={`Enviar para ${input.signerEmail}?`}>
          O convite sai pela sua conta {name} e conta no seu plano de lá.
          {confirmation.credits > 0 ? ` Usa ${confirmation.credits} crédito(s) por etapa.` : ""}
          {confirmation.priceCents > 0
            ? ` Preço por etapa: ${money(confirmation.priceCents)}.`
            : ""}
        </Alert>
      ) : null}
      <div className="vj-form-actions">
        <Button
          type="submit"
          loading={step !== null}
          loadingLabel={step ?? ""}
          disabled={!input.documentId}
        >
          {confirmation ? "Confirmar e enviar" : "Continuar"}
        </Button>
      </div>
    </form>
  );
}
