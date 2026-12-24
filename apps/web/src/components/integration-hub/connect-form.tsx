"use client";

import { Alert, Button, FormField, Input, Select } from "@verasjuris/ui";
import { useState } from "react";
import {
  hub,
  hubError,
  isApiFailure,
  type HubCertificate,
  type HubConnectable,
} from "../../lib/integration-hub";
import { CredentialFields } from "./shared";

const PFX = ["pfx_base64", "pfx_password"];

/** Conecta a conta da pessoa: uma leitura real decide se a conexão fica ativa. */
export function ConnectForm({
  orgId,
  item,
  certificates,
  onConnected,
  onCancel,
}: {
  orgId: string;
  item: HubConnectable;
  certificates: HubCertificate[];
  onConnected: (message: string) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [certificateId, setCertificateId] = useState("");
  const [processNumber, setProcessNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields = item.fields.filter((field) => !PFX.includes(field.key));
  const certificateRequired = item.fields.some(
    (field) => field.key === "pfx_base64" && field.required,
  );

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await hub.connect(orgId, item.key, {
      credentials: Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim())),
      ...(certificateId ? { certificateId } : {}),
      ...(item.needsProcessNumber ? { processNumber } : {}),
    });
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else if (!res.ok) setError(`${item.name} não confirmou o acesso: ${res.message}`);
    else onConnected(`${item.name} conectado. ${res.message}`);
  }

  async function authorize() {
    setBusy(true);
    setError(null);
    const res = await hub.startOAuth(orgId, item.key);
    if (isApiFailure(res)) {
      setBusy(false);
      setError(hubError(res));
      return;
    }
    window.location.assign(res.url);
  }

  if (item.oauth) {
    return (
      <div className="vj-stack">
        <p>
          Você entra na sua conta no site do {item.name} e autoriza. O VerasJuris não vê a sua
          senha.
        </p>
        {item.key === "google_drive" ? (
          <p className="vj-hint">
            O acesso vale só para os arquivos que o VerasJuris criar ou abrir no seu Drive.
          </p>
        ) : null}
        {item.oauth.ready ? null : (
          <Alert tone="info" title="Em preparação">
            O login com {item.name} depende de um cadastro do VerasJuris no provedor. Assim que
            concluir, o botão abaixo é liberado.
          </Alert>
        )}
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-form-actions">
          <Button loading={busy} disabled={!item.oauth.ready} onClick={() => void authorize()}>
            Entrar com {item.name}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {item.limitations ? <p className="vj-hint">{item.limitations}</p> : null}
      <CredentialFields
        idPrefix={`connect-${item.key}`}
        fields={fields}
        values={values}
        onChange={setValues}
      />
      {item.acceptsCertificate ? (
        <FormField
          id="connect-certificate"
          label={certificateRequired ? "Certificado digital" : "Certificado digital (opcional)"}
          hint={
            certificateRequired
              ? certificates.length > 0
                ? undefined
                : "Guarde o certificado A1 nesta página primeiro."
              : certificates.length > 0
                ? "Use se o tribunal exigir certificado no acesso."
                : "Se o tribunal exigir, guarde o seu certificado A1 nesta página primeiro."
          }
        >
          <Select
            id="connect-certificate"
            required={certificateRequired}
            value={certificateId}
            onChange={(e) => setCertificateId(e.target.value)}
          >
            <option value="">{certificateRequired ? "Selecione" : "Não usar"}</option>
            {certificates.map((certificate) => (
              <option key={certificate.id} value={certificate.id}>
                {certificate.holderName}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      {item.needsProcessNumber ? (
        <FormField
          id="connect-process"
          label="Um processo em que você atua neste tribunal"
          hint="Só para provar o acesso. O sistema lê o andamento e não altera nada."
        >
          <Input
            id="connect-process"
            inputMode="numeric"
            placeholder="0000000-00.0000.0.00.0000"
            required
            value={processNumber}
            onChange={(e) => setProcessNumber(e.target.value)}
          />
        </FormField>
      ) : null}
      <p className="vj-hint">
        Seus dados são guardados cifrados e não voltam a aparecer. Nunca pedimos a senha gov.br.
      </p>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        <Button type="submit" loading={busy} loadingLabel="Testando o acesso">
          Conectar e testar
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
