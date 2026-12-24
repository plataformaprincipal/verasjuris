"use client";

import { FormField, Select } from "@verasjuris/ui";
import { useEffect, useId, useState } from "react";
import {
  apiErrorMessage,
  createDocument,
  fetchDocuments,
  isApiFailure,
  uploadDocumentVersion,
  type DocumentSummary,
} from "../lib/documents";

/** Envia um arquivo para os Documentos da organização e devolve o registro criado. */
export async function uploadOrgDocument(
  orgId: string,
  file: File,
  title = file.name.replace(/\.[^.]+$/, ""),
): Promise<{ id: string; title: string } | { message: string }> {
  const created = await createDocument(orgId, {
    title: title.slice(0, 200),
    ownerType: "organization",
    ownerId: orgId,
    confidentialityLevel: "restricted",
  });
  if (isApiFailure(created)) {
    return { message: apiErrorMessage(created, "Não foi possível criar o documento.") };
  }
  const sent = await uploadDocumentVersion(orgId, created.document.id, file);
  if (isApiFailure(sent)) {
    return { message: apiErrorMessage(sent, "Não foi possível enviar o arquivo.") };
  }
  return { id: created.document.id, title };
}

/** Escolhe um documento já guardado ou envia um novo. */
export function DocumentPicker({
  orgId,
  label,
  hint,
  accept = "application/pdf,.pdf",
  value,
  onChange,
}: {
  orgId: string;
  label: string;
  hint?: string;
  accept?: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const id = useId();
  const [items, setItems] = useState<Array<Pick<DocumentSummary, "id" | "title">>>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetchDocuments(orgId, { limit: 100 }).then((res) => {
      if (!isApiFailure(res)) setItems(res.items.filter((item) => item.currentVersionId));
    });
  }, [orgId]);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    const res = await uploadOrgDocument(orgId, file);
    setBusy(false);
    if ("message" in res) {
      setMessage(res.message);
      return;
    }
    setItems((current) => [res, ...current]);
    onChange(res.id);
  }

  return (
    <FormField id={id} label={label} hint={hint} error={message ?? undefined}>
      <div className="vj-doc-picker">
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{busy ? "Enviando…" : "Selecione ou envie"}</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </Select>
        <label className="vj-button vj-button-secondary" aria-disabled={busy}>
          {busy ? "Enviando" : "Enviar arquivo"}
          <input
            type="file"
            className="vj-visually-hidden"
            accept={accept}
            disabled={busy}
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
    </FormField>
  );
}
