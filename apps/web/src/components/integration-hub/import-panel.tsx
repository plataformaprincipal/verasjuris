"use client";

import { Alert, Badge, Button, FormField } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { createDocumentWithFile } from "../../lib/documents";
import { ocrDocument } from "../../lib/ocr";
import {
  dateTime,
  formatDay,
  formatProcessNumber,
  hub,
  hubError,
  isApiFailure,
  money,
  type HubConnector,
  type HubImport,
} from "../../lib/integration-hub";

export function ImportPanel({ orgId, connector }: { orgId: string; connector: HubConnector }) {
  const [file, setFile] = useState<File | null>(null);
  const [items, setItems] = useState<HubImport[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("Lendo o documento");
  const [error, setError] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);

  const load = useCallback(async () => {
    const res = await hub.imports(orgId, connector.key);
    if (!isApiFailure(res)) setItems(res.items);
  }, [orgId, connector.key]);
  useEffect(() => void load(), [load]);

  async function submit() {
    if (!file) return;
    setBusy(true);
    setProgress("Lendo o documento");
    setError(null);
    const created = await createDocumentWithFile(
      orgId,
      {
        title: `${connector.name} – ${file.name}`.slice(0, 300),
        ownerType: "organization",
        ownerId: orgId,
        status: "active",
      },
      file,
    );
    if (isApiFailure(created)) {
      setBusy(false);
      setError(hubError(created));
      return;
    }
    let res = await hub.importDocument(orgId, connector.key, created.document.id);
    if (!isApiFailure(res) && res.import.result?.status === "needs_ocr") {
      const ocr = await ocrDocument(orgId, created.document.id, created.version.id, (step) =>
        setProgress(`Reconhecendo texto: página ${step.page} de ${step.pages}`),
      );
      res = isApiFailure(ocr)
        ? ocr
        : await hub.importDocument(orgId, connector.key, created.document.id);
    }
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setFile(null);
    setInputKey((value) => value + 1);
    setItems((current) => [{ ...res.import, title: file.name }, ...current]);
  }

  return (
    <section className="vj-card vj-stack">
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h3 className="vj-card-title">Importar documento</h3>
        <p className="vj-hint">
          Baixe o documento no site oficial e envie aqui. O VerasJuris guarda o arquivo, identifica
          o tipo, confere números e datas e vincula ao cliente ou processo citado, sem custo.
          Documento digitalizado é lido no seu aparelho. Revise os dados antes de usar.
        </p>
        <FormField
          id="import-file"
          label="Arquivo"
          hint="PDF (inclusive digitalizado), foto JPG ou PNG, TXT ou CSV, até 10 MB."
        >
          <input
            key={inputKey}
            id="import-file"
            type="file"
            accept="application/pdf,image/jpeg,image/png,text/plain,text/csv"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </FormField>
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy} loadingLabel={progress} disabled={!file}>
            Enviar e ler
          </Button>
        </div>
      </form>
      {items.map((item) => (
        <ImportResult key={item.id} item={item} />
      ))}
    </section>
  );
}

function ImportResult({ item }: { item: HubImport }) {
  const { result } = item;
  const rows: Array<[string, string[]]> = result
    ? [
        ["Emissão", result.fields.issuedAt ? [formatDay(result.fields.issuedAt)] : []],
        ["Código de validação", result.fields.validationCode ? [result.fields.validationCode] : []],
        ["CPF", result.fields.cpfs],
        ["CNPJ", result.fields.cnpjs],
        ["Processos", result.fields.processNumbers.map(formatProcessNumber)],
        ["Valores", result.fields.amountsCents.slice(0, 10).map(money)],
      ]
    : [];
  return (
    <article className="vj-stack">
      <hr className="vj-divider" />
      <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
        <a href={`/app/documentos/${item.documentId}`}>{item.title ?? "Documento"}</a>
        {result?.kind ? (
          <Badge tone={result.matchesSource === false ? "warning" : "success"}>
            {result.kind.label}
          </Badge>
        ) : (
          <Badge tone="warning">Tipo não identificado</Badge>
        )}
      </div>
      <p className="vj-meta">{dateTime(item.createdAt)}</p>
      {!result ? (
        <p className="vj-hint">Documento restrito: abra o arquivo para consultar.</p>
      ) : null}
      {item.link?.linked ? (
        <p>
          Vinculado ao {item.link.linked.type === "client" ? "cliente" : "processo"}{" "}
          <strong>{item.link.linked.label}</strong>.
        </p>
      ) : item.link && item.link.candidates.length > 0 ? (
        <p className="vj-hint">
          Pode ser de: {item.link.candidates.map((target) => target.label).join(", ")}. Vincule na
          página do documento.
        </p>
      ) : null}
      {result?.warnings.map((text) => (
        <Alert key={text} tone="warning" title={text} />
      ))}
      <dl>
        {rows
          .filter(([, values]) => values.length > 0)
          .map(([label, values]) => (
            <div key={label}>
              <dt className="vj-meta">{label}</dt>
              <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{values.join(", ")}</dd>
            </div>
          ))}
      </dl>
      {result && result.employment.length > 0 ? (
        <details>
          <summary>{result.employment.length} vínculo(s) para conferir</summary>
          <ul>
            {result.employment.map((job) => (
              <li key={`${job.employer}-${job.start}`}>
                {job.employer}: {formatDay(job.start)} a {job.end ? formatDay(job.end) : "sem fim"}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}
