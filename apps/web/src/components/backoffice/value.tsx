"use client";

import { FormField, Input, Select, Textarea } from "@verasjuris/ui";
import type { BackofficeField } from "@verasjuris/validation";
import { money } from "../../lib/integration-hub";
import type { AreaPage } from "../../lib/backoffice";

type People = AreaPage["people"];
type Value = string | number | boolean | undefined;

export const day = (value: string) => value.split("-").reverse().join("/");
const decimal = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 6 });

export function asText(field: BackofficeField, value: Value, people: People): string {
  if (value === undefined) return "";
  switch (field.type) {
    case "money":
      return money(Number(value));
    case "number":
      return decimal(Number(value));
    case "date":
      return day(String(value));
    case "checkbox":
      return value ? "Sim" : "Não";
    case "person":
      return people.find((person) => person.id === value)?.name ?? "Fora da equipe";
    default:
      return String(value);
  }
}

export function ShowValue({
  field,
  value,
  people,
}: {
  field: BackofficeField;
  value: Value;
  people: People;
}) {
  if (value === undefined || value === "") return <span className="vj-meta">Vazio</span>;
  const text = asText(field, value, people);
  if (field.type === "url") {
    return (
      <a href={text} target="_blank" rel="noopener noreferrer">
        {new URL(text).hostname.replace(/^www\./, "")}
      </a>
    );
  }
  if (field.type === "email") return <a href={`mailto:${text}`}>{text}</a>;
  if (field.type === "phone") return <a href={`tel:${text.replace(/[^\d+]/g, "")}`}>{text}</a>;
  if (field.type === "select") return <span className="vj-tag">{text}</span>;
  return <span className={field.type === "longtext" ? "vj-clamp" : undefined}>{text}</span>;
}

/** "1.234,56" vira 1234.56; texto que não é número volta como está, para a API explicar. */
const readNumber = (text: string): number | string => {
  const clean = text.replace(/[R$\s]/g, "");
  const value = Number(clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean);
  return Number.isFinite(value) ? value : text;
};

/** Lê o formulário inteiro no formato que a API espera. */
export function readForm(fields: BackofficeField[], form: FormData): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => {
      const raw = String(form.get(field.key) ?? "").trim();
      if (field.type === "checkbox") return [field.key, raw === "on"];
      if (!raw) return [field.key, null];
      if (field.type === "number") return [field.key, readNumber(raw)];
      if (field.type === "money") {
        const value = readNumber(raw);
        return [field.key, typeof value === "number" ? Math.round(value * 100) : value];
      }
      return [field.key, raw];
    }),
  );
}

export function FieldInput({
  field,
  value,
  people,
}: {
  field: BackofficeField;
  value: Value;
  people: People;
}) {
  const id = `campo-${field.key}`;
  const common = { id, name: field.key, required: field.required };
  const text = value === undefined ? "" : String(value);
  if (field.type === "checkbox") {
    return (
      <label className="vj-check" htmlFor={id}>
        <input id={id} name={field.key} type="checkbox" defaultChecked={value === true} />
        {field.label}
      </label>
    );
  }
  return (
    <FormField id={id} label={field.required ? field.label : `${field.label} (opcional)`}>
      {field.type === "longtext" ? (
        <Textarea {...common} rows={4} maxLength={10_000} defaultValue={text} />
      ) : field.type === "select" ? (
        <Select {...common} defaultValue={text}>
          <option value="">Escolha</option>
          {field.options?.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </Select>
      ) : field.type === "person" ? (
        <Select {...common} defaultValue={text}>
          <option value="">Ninguém</option>
          {text && !people.some((person) => person.id === text) ? (
            <option value={text}>Fora da equipe</option>
          ) : null}
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </Select>
      ) : field.type === "money" ? (
        <Input
          {...common}
          inputMode="decimal"
          placeholder="0,00"
          defaultValue={
            value === undefined
              ? ""
              : (Number(value) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })
          }
        />
      ) : field.type === "number" ? (
        <Input
          {...common}
          inputMode="decimal"
          defaultValue={value === undefined ? "" : text.replace(".", ",")}
        />
      ) : (
        <Input
          {...common}
          type={
            field.type === "date"
              ? "date"
              : field.type === "email"
                ? "email"
                : field.type === "phone"
                  ? "tel"
                  : "text"
          }
          inputMode={field.type === "url" ? "url" : undefined}
          maxLength={field.type === "url" ? 2_000 : 500}
          defaultValue={text}
        />
      )}
    </FormField>
  );
}
