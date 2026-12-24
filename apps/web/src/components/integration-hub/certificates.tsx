"use client";

import { Alert, Button, FormField, Input } from "@verasjuris/ui";
import { useState } from "react";
import {
  dateTime,
  hub,
  hubError,
  isApiFailure,
  readBase64,
  type HubCertificate,
} from "../../lib/integration-hub";
import { AccessPicker } from "./access-picker";

const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

function validity(item: HubCertificate) {
  if (item.daysLeft < 0) return { tone: "error", text: `Venceu em ${day(item.validTo)}` };
  if (item.daysLeft <= 30) {
    return {
      tone: "warning",
      text: `Vence em ${Math.max(item.daysLeft, 1)} dia(s), em ${day(item.validTo)}`,
    };
  }
  return { tone: "success", text: `Válido até ${day(item.validTo)}` };
}

export function Certificates({
  orgId,
  items,
  canManage,
  onChanged,
}: {
  orgId: string;
  items: HubCertificate[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="vj-hub-group" aria-labelledby="certificados">
      <h2 id="certificados">Certificado digital</h2>
      {items.length > 0 ? (
        <ul className="vj-conn-list">
          {items.map((item) => (
            <CertificateRow key={item.id} orgId={orgId} item={item} onChanged={onChanged} />
          ))}
        </ul>
      ) : null}
      {canManage && (adding || items.length === 0) ? (
        <CertificateForm
          orgId={orgId}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      ) : canManage ? (
        <div>
          <Button variant="secondary" onClick={() => setAdding(true)}>
            Adicionar outro certificado
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function CertificateRow({
  orgId,
  item,
  onChanged,
}: {
  orgId: string;
  item: HubCertificate;
  onChanged: () => void;
}) {
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = validity(item);
  return (
    <li className="vj-conn-row">
      <div className="vj-conn-main">
        <h3>{item.holderName}</h3>
        <p className="vj-hint">
          {[item.holderDocument, item.issuer].filter(Boolean).join(" · ")}
          {item.own ? "" : " · liberado para você pelo titular"}
        </p>
        <p className={`vj-state vj-state-${state.tone}`}>{state.text}</p>
        {item.lastUsedAt ? (
          <p className="vj-hint">Último uso: {dateTime(item.lastUsedAt)}</p>
        ) : null}
      </div>
      {item.own ? (
        <div className="vj-inline-actions">
          <Button
            variant="ghost"
            aria-expanded={sharing}
            aria-label={`Quem pode usar o certificado de ${item.holderName}`}
            onClick={() => setSharing(!sharing)}
          >
            Quem pode usar
          </Button>
          <Button
            variant="ghost"
            aria-label={`Remover o certificado de ${item.holderName}`}
            onClick={() => {
              if (!window.confirm("Remover este certificado? As conexões que o usam vão parar.")) {
                return;
              }
              void hub.removeCertificate(orgId, item.id).then((res) => {
                if (isApiFailure(res)) setError(hubError(res));
                else onChanged();
              });
            }}
          >
            Remover
          </Button>
        </div>
      ) : null}
      {sharing ? (
        <div className="vj-conn-wide">
          <AccessPicker
            orgId={orgId}
            name={item.holderName}
            allowed={item.allowedUserIds}
            onSave={async (ids) => {
              const res = await hub.certificateAccess(orgId, item.id, ids ?? []);
              if (isApiFailure(res)) return hubError(res);
              setSharing(false);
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

function CertificateForm({ orgId, onSaved }: { orgId: string; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!file) return;
    setBusy(true);
    setError(null);
    const res = await hub.saveCertificate(orgId, {
      pfxBase64: await readBase64(file),
      password,
      consent,
    });
    setBusy(false);
    setPassword("");
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    onSaved();
  }

  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p>
        Envie o certificado A1 uma vez e use para assinar, protocolar e acessar os tribunais.
        Certificado em token ou cartão (A3) não pode ser enviado: nesse caso, assine o PDF no seu
        computador antes de protocolar.
      </p>
      <FormField id="cert-file" label="Arquivo do certificado A1" hint="Termina em .pfx ou .p12.">
        <input
          id="cert-file"
          type="file"
          accept=".pfx,.p12,application/x-pkcs12"
          required
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </FormField>
      <FormField id="cert-password" label="Senha do certificado">
        <Input
          id="cert-password"
          type="password"
          autoComplete="off"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </FormField>
      <label className="vj-check">
        <input
          type="checkbox"
          required
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        Sou o titular ou tenho autorização dele e permito guardar o certificado cifrado. Cada
        protocolo ainda vai pedir a minha confirmação.
      </label>
      {error ? <Alert tone="error" title={error} /> : null}
      <div>
        <Button type="submit" loading={busy} loadingLabel="Conferindo o certificado">
          Guardar certificado
        </Button>
      </div>
    </form>
  );
}
