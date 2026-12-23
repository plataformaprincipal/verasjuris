"use client";

import { FILING_PURPOSE_LABELS, type IntegrationFilingKind } from "@verasjuris/types";
import { Alert, Button, FormField, Input, Select } from "@verasjuris/ui";
import { useState } from "react";
import type { DocumentSummary } from "../../lib/documents";
import { hub, hubError, isApiFailure, type HubConnector } from "../../lib/integration-hub";

type Party = {
  id: string;
  nome: string;
  tipoPessoa: "fisica" | "juridica";
  documento: string;
  sexo: "M" | "F" | "D";
  nascimento: string;
  cep: string;
  logradouro: string;
  numero: string;
  bairro: string;
  cidade: string;
  estado: string;
};

const newParty = (): Party => ({
  id: crypto.randomUUID(),
  nome: "",
  tipoPessoa: "fisica",
  documento: "",
  sexo: "D",
  nascimento: "",
  cep: "",
  logradouro: "",
  numero: "",
  bairro: "",
  cidade: "",
  estado: "",
});

const EMPTY = {
  connectorKey: "",
  title: "",
  processNumber: "",
  purpose: "peticao",
  relatedProcessNumber: "",
  classCode: "",
  subjectCode: "",
  extraSubjects: "",
  localityCode: "",
  competenceCode: "",
  claimValue: "",
  secrecyLevel: "0",
  freeJustice: "no",
  documentTypeCode: "",
  description: "",
  petitionDocumentId: "",
  attachmentTypeCode: "",
};

export function FilingForm({
  orgId,
  connectors,
  documents,
  onCreated,
}: {
  orgId: string;
  connectors: HubConnector[];
  documents: DocumentSummary[];
  onCreated: () => void;
}) {
  const [kind, setKind] = useState<IntegrationFilingKind>("intermediate");
  const [form, setForm] = useState(EMPTY);
  const [attachments, setAttachments] = useState<string[]>([]);
  const [plaintiffs, setPlaintiffs] = useState([newParty()]);
  const [defendants, setDefendants] = useState([newParty()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bind = (key: keyof typeof EMPTY) => ({
    id: `fil-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  const code = (key: keyof typeof EMPTY, label: string, required = true) => (
    <FormField id={`fil-${key}`} label={required ? label : `${label} (opcional)`}>
      <Input {...bind(key)} inputMode="numeric" required={required} />
    </FormField>
  );

  async function submit() {
    setBusy(true);
    setError(null);
    const strip = ({ id: _id, ...party }: Party) => party;
    const res = await hub.createFiling(orgId, {
      kind,
      purpose: form.purpose,
      connectorKey: form.connectorKey,
      title: form.title,
      documentTypeCode: form.documentTypeCode,
      description: form.description,
      petitionDocumentId: form.petitionDocumentId,
      attachmentTypeCode: form.attachmentTypeCode,
      attachmentDocumentIds: attachments,
      ...(kind === "intermediate"
        ? { processNumber: form.processNumber }
        : {
            relatedProcessNumber: form.relatedProcessNumber,
            classCode: form.classCode,
            subjectCode: form.subjectCode,
            extraSubjectCodes: form.extraSubjects.split(/[\s,;]+/).filter(Boolean),
            localityCode: form.localityCode,
            competenceCode: form.competenceCode,
            claimValueCents: Math.round(
              Number(form.claimValue.replace(/\./g, "").replace(",", ".")) * 100,
            ),
            secrecyLevel: Number(form.secrecyLevel),
            freeJustice: form.freeJustice === "yes",
            plaintiffs: plaintiffs.map(strip),
            defendants: defendants.map(strip),
          }),
    });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    onCreated();
  }

  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 className="vj-section-title">Novo protocolo</h2>
      <p className="vj-hint">
        Isto cria um rascunho. Nada vai ao tribunal antes da autorização do advogado responsável.
      </p>
      <FormField id="fil-kind" label="Destino">
        <Select
          id="fil-kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as IntegrationFilingKind)}
        >
          <option value="intermediate">Processo existente</option>
          <option value="initial">Processo novo (inicial ou recurso ao tribunal)</option>
        </Select>
      </FormField>
      <FormField id="fil-purpose" label="Peça">
        <Select {...bind("purpose")}>
          {Object.entries(FILING_PURPOSE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </FormField>
      {form.purpose === "recurso" ? (
        <Alert tone="info" title="Confira prazo e preparo">
          O VerasJuris não calcula custas. Anexe as guias pagas, se houver, e use o código de
          recurso do tribunal.
        </Alert>
      ) : null}
      <FormField id="fil-connectorKey" label="Tribunal">
        <Select {...bind("connectorKey")} required>
          <option value="">Selecione</option>
          {connectors.map((item) => (
            <option key={item.key} value={item.key}>
              {item.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id="fil-title" label="Nome para identificar">
        <Input {...bind("title")} required />
      </FormField>

      {kind === "intermediate" ? (
        <FormField id="fil-processNumber" label="Número do processo">
          <Input {...bind("processNumber")} inputMode="numeric" required />
        </FormField>
      ) : (
        <>
          <p className="vj-hint">
            Os códigos vêm das tabelas do CNJ e do próprio tribunal. Confira no portal dele.
          </p>
          <FormField
            id="fil-relatedProcessNumber"
            label="Processo de origem ou dependente (opcional)"
          >
            <Input
              {...bind("relatedProcessNumber")}
              inputMode="numeric"
              required={form.purpose === "recurso"}
            />
          </FormField>
          <div className="vj-feature-grid">
            {code("classCode", "Classe")}
            {code("subjectCode", "Assunto principal")}
            {code("extraSubjects", "Outros assuntos", false)}
            {code("localityCode", "Comarca ou localidade")}
            {code("competenceCode", "Competência", false)}
            <FormField id="fil-claimValue" label="Valor da causa (R$)">
              <Input
                {...bind("claimValue")}
                inputMode="decimal"
                pattern="\d{1,3}(\.?\d{3})*(,\d{1,2})?"
                title="Exemplo: 1.500,00"
                required
              />
            </FormField>
            <FormField id="fil-secrecyLevel" label="Sigilo">
              <Select {...bind("secrecyLevel")}>
                <option value="0">Público</option>
                <option value="1">Segredo de justiça</option>
                {["2", "3", "4", "5"].map((level) => (
                  <option key={level} value={level}>
                    Nível {level}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="fil-freeJustice" label="Justiça gratuita">
              <Select {...bind("freeJustice")}>
                <option value="no">Não</option>
                <option value="yes">Sim</option>
              </Select>
            </FormField>
          </div>
          <Parties label="Autor" items={plaintiffs} onChange={setPlaintiffs} />
          <Parties label="Réu" items={defendants} onChange={setDefendants} />
        </>
      )}

      <FormField id="fil-petitionDocumentId" label="Petição (PDF)">
        <Select {...bind("petitionDocumentId")} required>
          <option value="">Selecione um documento</option>
          {documents.map((doc) => (
            <option key={doc.id} value={doc.id}>
              {doc.title}
            </option>
          ))}
        </Select>
      </FormField>
      <div className="vj-feature-grid">
        {code("documentTypeCode", "Código do tipo de petição")}
        <FormField id="fil-description" label="Descrição da petição">
          <Input {...bind("description")} required />
        </FormField>
      </div>
      <FormField id="fil-attachments" label="Anexos (opcional)">
        <Select
          id="fil-attachments"
          value=""
          onChange={(e) => {
            if (e.target.value) setAttachments([...attachments, e.target.value]);
          }}
        >
          <option value="">Adicionar documento</option>
          {documents
            .filter((doc) => !attachments.includes(doc.id) && doc.id !== form.petitionDocumentId)
            .map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.title}
              </option>
            ))}
        </Select>
      </FormField>
      {attachments.length > 0 ? (
        <>
          <ul className="vj-stack">
            {attachments.map((id) => {
              const title = documents.find((doc) => doc.id === id)?.title ?? "Documento";
              return (
                <li key={id} className="vj-inline-actions">
                  {title}
                  <Button
                    variant="ghost"
                    aria-label={`Remover ${title}`}
                    onClick={() => setAttachments(attachments.filter((item) => item !== id))}
                  >
                    Remover
                  </Button>
                </li>
              );
            })}
          </ul>
          {code("attachmentTypeCode", "Código do tipo de anexo")}
        </>
      ) : null}
      <p className="vj-hint">
        Não achou o arquivo? <a href="/app/documentos">Envie em Documentos</a>.
      </p>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Salvar rascunho
        </Button>
      </div>
    </form>
  );
}

function Parties({
  label,
  items,
  onChange,
}: {
  label: string;
  items: Party[];
  onChange: (items: Party[]) => void;
}) {
  const update = (id: string, patch: Partial<Party>) =>
    onChange(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  return (
    <>
      {items.map((item, index) => {
        const field = (key: keyof Party, text: string, props: object = {}) => (
          <FormField id={`${item.id}-${key}`} label={text}>
            <Input
              id={`${item.id}-${key}`}
              value={item[key]}
              onChange={(e) => update(item.id, { [key]: e.target.value })}
              {...props}
            />
          </FormField>
        );
        return (
          <fieldset key={item.id} className="vj-card vj-stack">
            <legend>
              {label} {items.length > 1 ? index + 1 : ""}
            </legend>
            <div className="vj-feature-grid">
              {field("nome", "Nome", { required: true })}
              <FormField id={`${item.id}-tipo`} label="Pessoa">
                <Select
                  id={`${item.id}-tipo`}
                  value={item.tipoPessoa}
                  onChange={(e) =>
                    update(item.id, { tipoPessoa: e.target.value as Party["tipoPessoa"] })
                  }
                >
                  <option value="fisica">Física</option>
                  <option value="juridica">Jurídica</option>
                </Select>
              </FormField>
              {field("documento", "CPF ou CNPJ", { inputMode: "numeric" })}
              {item.tipoPessoa === "fisica" ? (
                <>
                  <FormField id={`${item.id}-sexo`} label="Sexo no registro">
                    <Select
                      id={`${item.id}-sexo`}
                      value={item.sexo}
                      onChange={(e) => update(item.id, { sexo: e.target.value as Party["sexo"] })}
                    >
                      <option value="D">Não informado</option>
                      <option value="F">Feminino</option>
                      <option value="M">Masculino</option>
                    </Select>
                  </FormField>
                  {field("nascimento", "Nascimento", { type: "date" })}
                </>
              ) : null}
              {field("cep", "CEP", { inputMode: "numeric" })}
              {field("logradouro", "Rua ou avenida")}
              {field("numero", "Número")}
              {field("bairro", "Bairro")}
              {field("cidade", "Cidade")}
              {field("estado", "UF", { maxLength: 2 })}
            </div>
            {items.length > 1 ? (
              <div>
                <Button
                  variant="ghost"
                  onClick={() => onChange(items.filter((other) => other.id !== item.id))}
                >
                  Remover {label.toLowerCase()} {index + 1}
                </Button>
              </div>
            ) : null}
          </fieldset>
        );
      })}
      <div>
        <Button variant="secondary" onClick={() => onChange([...items, newParty()])}>
          Adicionar {label.toLowerCase()}
        </Button>
      </div>
    </>
  );
}
