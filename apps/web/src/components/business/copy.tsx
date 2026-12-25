"use client";

import { Button } from "@verasjuris/ui";
import { useState } from "react";
import type { DnsRecord } from "../../lib/business";

/** Um valor para copiar, sem risco de errar ao digitar. */
export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="vj-copy">
      <div>
        <span className="vj-meta">{label}</span>
        <code translate="no">{value}</code>
      </div>
      <Button
        type="button"
        variant="secondary"
        aria-label={`Copiar ${label}`}
        onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}
      >
        {copied ? "Copiado" : "Copiar"}
      </Button>
    </div>
  );
}

export function DnsRecords({ records }: { records: DnsRecord[] }) {
  return (
    <div className="vj-stack">
      {records.map((record) => (
        <div key={record.type} className="vj-stack">
          <strong>Registro {record.type}</strong>
          <CopyValue label="Nome" value={record.name} />
          <CopyValue label="Valor" value={record.value} />
        </div>
      ))}
    </div>
  );
}

/** Segredo mostrado uma vez só. */
export function SecretOnce({
  title,
  label,
  value,
  onClose,
}: {
  title: string;
  label: string;
  value: string;
  onClose: () => void;
}) {
  return (
    <section className="vj-card vj-stack" aria-labelledby="segredo" role="alert">
      <h2 id="segredo" className="vj-card-title">
        {title}
      </h2>
      <p>Guarde agora em lugar seguro. Por segurança, ela não aparece de novo.</p>
      <CopyValue label={label} value={value} />
      <div>
        <Button onClick={onClose}>Já guardei</Button>
      </div>
    </section>
  );
}

export function ContractFirst({ sku, children }: { sku: string; children: string }) {
  return (
    <section className="vj-card vj-stack">
      <p>{children}</p>
      <div>
        <a className="vj-button vj-button-primary" href={`/app/assinatura?plano=${sku}`}>
          {sku.startsWith("API_") ? "Ver e contratar" : "Pedir proposta"}
        </a>
      </div>
    </section>
  );
}
