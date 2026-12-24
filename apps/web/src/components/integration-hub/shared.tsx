"use client";

import {
  INTEGRATION_CATEGORIES,
  INTEGRATION_CATEGORY_LABELS,
  INTEGRATION_CONNECTOR_STATUS_LABELS,
  INTEGRATION_CONNECTOR_STATUSES,
  type IntegrationConnectorStatus,
  type IntegrationCredentialField,
  type IntegrationOperationParam,
} from "@verasjuris/types";
import { Badge, FormField, Input, Select, Textarea } from "@verasjuris/ui";
import type { ReactNode } from "react";

const TONES: Record<IntegrationConnectorStatus, "neutral" | "success" | "warning" | "error"> = {
  structured: "neutral",
  configured: "warning",
  homologated: "warning",
  operational: "success",
  unavailable: "error",
};

export function StatusBadge({
  status,
  native = false,
}: {
  status: IntegrationConnectorStatus;
  native?: boolean;
}) {
  // Módulo próprio sem prova real não aparece como pronto.
  if (native && status === "structured") return <Badge tone="warning">Aguardando teste</Badge>;
  return <Badge tone={TONES[status]}>{INTEGRATION_CONNECTOR_STATUS_LABELS[status]}</Badge>;
}

export type Filters = { search: string; category: string; status: string };
export const NO_FILTERS: Filters = { search: "", category: "", status: "" };

export function FilterBar({
  value,
  onChange,
}: {
  value: Filters;
  onChange: (value: Filters) => void;
}) {
  return (
    <search className="vj-feature-grid">
      <FormField id="hub-search" label="Buscar">
        <Input
          id="hub-search"
          type="search"
          value={value.search}
          onChange={(e) => onChange({ ...value, search: e.target.value })}
        />
      </FormField>
      <FormField id="hub-category" label="Área">
        <Select
          id="hub-category"
          value={value.category}
          onChange={(e) => onChange({ ...value, category: e.target.value })}
        >
          <option value="">Todas</option>
          {INTEGRATION_CATEGORIES.map((key) => (
            <option key={key} value={key}>
              {INTEGRATION_CATEGORY_LABELS[key]}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id="hub-status" label="Situação">
        <Select
          id="hub-status"
          value={value.status}
          onChange={(e) => onChange({ ...value, status: e.target.value })}
        >
          <option value="">Todas</option>
          {INTEGRATION_CONNECTOR_STATUSES.map((key) => (
            <option key={key} value={key}>
              {INTEGRATION_CONNECTOR_STATUS_LABELS[key]}
            </option>
          ))}
        </Select>
      </FormField>
    </search>
  );
}

export function ParamFields({
  idPrefix,
  params,
  values,
  onChange,
  renderDocument,
}: {
  idPrefix: string;
  params: IntegrationOperationParam[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  renderDocument: (param: IntegrationOperationParam, id: string) => ReactNode;
}) {
  return params.map((param) => {
    const id = `${idPrefix}-${param.key}`;
    const value = values[param.key] ?? param.default ?? "";
    const set = (next: string) => onChange({ ...values, [param.key]: next });
    const describedBy = param.help ? `${id}-hint` : undefined;
    let control: ReactNode;
    if (param.type === "document" || param.type === "documents")
      control = renderDocument(param, id);
    else if (param.type === "boolean" || param.options?.length) {
      const options =
        param.type === "boolean"
          ? [
              ["true", "Sim"],
              ["false", "Não"],
            ]
          : (param.options ?? []).map((item) => [item, item]);
      control = (
        <Select
          id={id}
          value={value}
          required={param.required}
          aria-describedby={describedBy}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">Selecione</option>
          {options.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      );
    } else if (param.type === "json") {
      control = (
        <Textarea
          id={id}
          rows={4}
          value={value}
          required={param.required}
          aria-describedby={describedBy}
          onChange={(e) => set(e.target.value)}
        />
      );
    } else {
      control = (
        <Input
          id={id}
          type={param.type === "date" ? "date" : "text"}
          inputMode={param.type === "number" ? "numeric" : undefined}
          value={value}
          required={param.required}
          aria-describedby={describedBy}
          onChange={(e) => set(e.target.value)}
        />
      );
    }
    return (
      <FormField
        key={param.key}
        id={id}
        label={param.required ? param.label : `${param.label} (opcional)`}
        hint={param.help}
      >
        {control}
      </FormField>
    );
  });
}

export function CredentialFields({
  idPrefix,
  fields,
  values,
  onChange,
}: {
  idPrefix: string;
  fields: IntegrationCredentialField[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}) {
  return fields.map((field) => {
    const id = `${idPrefix}-${field.key}`;
    return (
      <FormField
        key={field.key}
        id={id}
        label={field.required ? field.label : `${field.label} (opcional)`}
        hint={field.help}
      >
        <Input
          id={id}
          type={field.secret ? "password" : "text"}
          autoComplete="off"
          required={field.required}
          value={values[field.key] ?? ""}
          onChange={(e) => onChange({ ...values, [field.key]: e.target.value })}
        />
      </FormField>
    );
  });
}

export function Tabs<T extends string>({
  label,
  items,
  current,
  onSelect,
}: {
  label: string;
  items: ReadonlyArray<{ id: T; label: string }>;
  current: T;
  onSelect: (id: T) => void;
}) {
  return (
    <nav className="vj-inline-actions" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`vj-button ${item.id === current ? "vj-button-primary" : "vj-button-secondary"}`}
          aria-current={item.id === current ? "page" : undefined}
          onClick={() => onSelect(item.id)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}

export function ResultView({
  output,
  data,
}: {
  output: Record<string, unknown> | null;
  data: unknown;
}) {
  return (
    <div className="vj-stack">
      {output && Object.keys(output).length > 0 ? (
        <dl>
          {Object.entries(output).map(([key, value]) => (
            <div key={key}>
              <dt className="vj-meta">{key.replace(/_/g, " ")}</dt>
              <dd style={{ margin: 0, overflowWrap: "anywhere" }}>
                {typeof value === "object" ? JSON.stringify(value) : String(value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {data !== null && data !== undefined ? (
        <details>
          <summary>Resposta completa</summary>
          <pre style={{ maxHeight: "24rem", overflow: "auto", whiteSpace: "pre-wrap" }}>
            {typeof data === "string" ? data : JSON.stringify(data, null, 2)}
          </pre>
        </details>
      ) : null}
    </div>
  );
}
