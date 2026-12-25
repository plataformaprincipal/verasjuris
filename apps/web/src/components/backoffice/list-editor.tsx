"use client";

import { Alert, Button, FormField, IconButton, Input, Select, Textarea } from "@verasjuris/ui";
import { FIELD_TYPES, type FieldType } from "@verasjuris/validation";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useState } from "react";
import { backoffice, type AreaPage, type List } from "../../lib/backoffice";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { ConfirmButton } from "./confirm";

type Draft = {
  id: number;
  key?: string;
  label: string;
  type: FieldType;
  options: string;
  required: boolean;
};
const ids = { last: 0 };
const draft = (field?: List["fields"][number]): Draft => ({
  id: ++ids.last,
  key: field?.key,
  label: field?.label ?? "",
  type: field?.type ?? "text",
  options: field?.options?.join("\n") ?? "",
  required: field?.required ?? false,
});

/** Cria ou edita uma lista: nome, campos, ordem e etapa do quadro. */
export function ListEditor({
  areaKey,
  list,
  onSaved,
  onCancel,
}: {
  areaKey: string;
  list: List | null;
  onSaved: (page: AreaPage, listId: string | null) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(list?.name ?? "");
  const [fields, setFields] = useState<Draft[]>(
    () =>
      list?.fields.map((field) => draft(field)) ?? [{ ...draft(), label: "Nome", required: true }],
  );
  const [stage, setStage] = useState(
    () => fields.find((field) => field.key === list?.statusField && list?.statusField)?.id ?? 0,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (id: number, change: Partial<Draft>) =>
    setFields((all) => all.map((field) => (field.id === id ? { ...field, ...change } : field)));
  const move = (from: number, to: number) =>
    setFields((all) => {
      const copy = [...all];
      copy.splice(to, 0, ...copy.splice(from, 1));
      return copy;
    });
  const choices = fields.filter((field) => field.type === "select" && field.label.trim());

  async function save() {
    setBusy(true);
    setError(null);
    const body = {
      name,
      fields: fields.map((field) => ({
        ...(field.key ? { key: field.key } : {}),
        label: field.label,
        type: field.type,
        required: field.required,
        ...(field.type === "select"
          ? {
              options: field.options
                .split("\n")
                .map((option) => option.trim())
                .filter(Boolean),
            }
          : {}),
      })),
      statusField: choices.find((field) => field.id === stage)?.label.trim() ?? null,
    };
    const res = list
      ? await backoffice.updateList(list.id, body)
      : await backoffice.createList(areaKey, body);
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else onSaved(res, list?.id ?? ("id" in res ? String(res.id) : null));
  }

  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2 className="vj-card-title">{list ? "Editar lista" : "Nova lista"}</h2>
      <FormField id="lista-nome" label="Nome da lista">
        <Input
          id="lista-nome"
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      <h3 className="vj-label">Campos</h3>
      <ol className="vj-field-editor">
        {fields.map((field, i) => (
          <li key={field.id}>
            <FormField id={`c${field.id}`} label={`Campo ${i + 1}`}>
              <Input
                id={`c${field.id}`}
                required
                minLength={2}
                maxLength={60}
                value={field.label}
                onChange={(event) => patch(field.id, { label: event.target.value })}
              />
            </FormField>
            <FormField id={`t${field.id}`} label="Tipo">
              <Select
                id={`t${field.id}`}
                value={field.type}
                onChange={(event) => patch(field.id, { type: event.target.value as FieldType })}
              >
                {Object.entries(FIELD_TYPES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <div className="vj-field-editor-tools">
              <IconButton
                label={`Subir ${field.label}`}
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
              >
                <ArrowUp size={18} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={`Descer ${field.label}`}
                disabled={i === fields.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowDown size={18} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={`Tirar ${field.label}`}
                disabled={fields.length === 1}
                onClick={() => setFields((all) => all.filter((item) => item.id !== field.id))}
              >
                <Trash2 size={18} aria-hidden="true" />
              </IconButton>
            </div>
            {field.type === "select" ? (
              <FormField id={`o${field.id}`} label="Opções" hint="Uma por linha.">
                <Textarea
                  id={`o${field.id}`}
                  rows={4}
                  required
                  value={field.options}
                  onChange={(event) => patch(field.id, { options: event.target.value })}
                />
              </FormField>
            ) : null}
            <label className="vj-check">
              <input
                type="checkbox"
                checked={field.required}
                onChange={(event) => patch(field.id, { required: event.target.checked })}
              />
              Obrigatório
            </label>
          </li>
        ))}
      </ol>
      <div>
        <Button variant="secondary" onClick={() => setFields((all) => [...all, draft()])}>
          Adicionar campo
        </Button>
      </div>
      {choices.length ? (
        <FormField
          id="lista-etapa"
          label="Colunas do quadro"
          hint="O campo de escolha que mostra em que etapa está cada registro."
        >
          <Select
            id="lista-etapa"
            value={stage}
            onChange={(event) => setStage(Number(event.target.value))}
          >
            <option value={0}>Sem quadro</option>
            {choices.map((field) => (
              <option key={field.id} value={field.id}>
                {field.label}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Salvar lista
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

/** Fora do formulário: arquivar volta atrás, apagar não. */
export function ListRemoval({
  list,
  onDone,
  onError,
}: {
  list: List;
  onDone: (page: AreaPage) => void;
  onError: (message: string) => void;
}) {
  const finish = (res: Awaited<ReturnType<typeof backoffice.updateList>>) =>
    isApiFailure(res) ? onError(hubError(res)) : onDone(res);
  return (
    <div className="vj-form-actions">
      <Button
        variant="secondary"
        onClick={() =>
          void backoffice.updateList(list.id, { archived: !list.archived }).then(finish)
        }
      >
        {list.archived ? "Restaurar lista" : "Arquivar lista"}
      </Button>
      {list.archived ? (
        <ConfirmButton
          label="Apagar lista"
          title={`Apagar ${list.name}?`}
          text="Todos os registros e integrações dela serão apagados. Não dá para desfazer."
          danger
          onConfirm={() => backoffice.deleteList(list.id).then(finish)}
        />
      ) : null}
    </div>
  );
}
