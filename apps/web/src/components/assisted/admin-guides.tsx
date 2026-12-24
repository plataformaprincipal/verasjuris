"use client";

import {
  Alert,
  Badge,
  Button,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  Textarea,
} from "@verasjuris/ui";
import type { AssistedGuide, AssistedService } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { assistedAdmin, formatDate, type AdminGuide } from "../../lib/assisted";
import { hubError, isApiFailure } from "../../lib/integration-hub";

const lines = (value: string) =>
  value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);

/** Chave estável para um documento novo, a partir do nome escrito pelo Admin. */
const slug = (value: string, taken: Set<string>) => {
  const base =
    value
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 40) || "item";
  let key = base.length < 2 ? `${base}_1` : base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
  taken.add(key);
  return key;
};

export function AdminGuides() {
  const [items, setItems] = useState<AdminGuide[] | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void assistedAdmin.guides().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setItems(res.items);
    });
  }, []);
  if (error) return <ErrorState title="Não foi possível carregar">{error}</ErrorState>;
  if (!items) return <LoadingState label="Carregando roteiros" />;
  const current = items.find((item) => item.guide.key === selected);
  return (
    <div className="vj-stack">
      <p className="vj-hint">
        Edite avisos, endereços, passos, documentos e textos sem programar. A mudança vale na hora
        para pedidos novos e abertos.
      </p>
      <FormField id="ag-guide" label="Roteiro">
        <Select id="ag-guide" value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Selecione</option>
          {items.map(({ guide, active, edited }) => (
            <option key={guide.key} value={guide.key}>
              {guide.key.replace(/_/g, " ").toUpperCase()}: {guide.services[0]!.name}
              {guide.services.length > 1 ? ` e mais ${guide.services.length - 1}` : ""}
              {active ? "" : " (pausado)"}
              {edited ? " (editado)" : ""}
            </option>
          ))}
        </Select>
      </FormField>
      {current ? (
        <Editor
          key={`${current.guide.key}-${current.updatedAt}`}
          item={current}
          onSaved={(next) =>
            setItems(items.map((item) => (item.guide.key === next.guide.key ? next : item)))
          }
        />
      ) : null}
    </div>
  );
}

function Editor({ item, onSaved }: { item: AdminGuide; onSaved: (item: AdminGuide) => void }) {
  const [guide, setGuide] = useState<AssistedGuide>(item.guide);
  const [notices, setNotices] = useState(item.guide.notices.join("\n"));
  const [serviceKey, setServiceKey] = useState(item.guide.services[0]!.key);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const service = guide.services.find((entry) => entry.key === serviceKey)!;

  const change = (patch: Partial<AssistedService>) => {
    setSaved(false);
    setGuide({
      ...guide,
      services: guide.services.map((entry) =>
        entry.key === serviceKey ? { ...entry, ...patch } : entry,
      ),
    });
  };
  async function run(task: () => ReturnType<typeof assistedAdmin.save>) {
    setBusy(true);
    setError(null);
    const res = await task();
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else {
      setSaved(true);
      onSaved(res.item);
    }
  }

  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
        void run(() =>
          assistedAdmin.save(guide.key, item.active, {
            ...guide,
            notices: lines(notices),
            checkedAt: today,
          }),
        );
      }}
    >
      <div className="vj-inline-actions">
        <Badge tone={item.active ? "success" : "warning"}>
          {item.active ? "No ar" : "Pausado"}
        </Badge>
        {item.edited ? <Badge>Editado</Badge> : null}
        <span className="vj-hint">Conferido em {formatDate(guide.checkedAt)}</span>
      </div>
      <FormField id="ag-notices" label="Avisos no topo" hint="Um por linha, até cinco.">
        <Textarea
          id="ag-notices"
          rows={3}
          value={notices}
          onChange={(e) => setNotices(e.target.value)}
        />
      </FormField>
      {guide.services.length > 1 ? (
        <FormField id="ag-service" label="Serviço">
          <Select
            id="ag-service"
            value={serviceKey}
            onChange={(e) => setServiceKey(e.target.value)}
          >
            {guide.services.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.name}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      <ServiceFields key={serviceKey} service={service} onChange={change} />
      {error ? <Alert tone="error" title={error} /> : null}
      {saved ? <Alert tone="success" title="Salvo." /> : null}
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Salvar roteiro
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void run(() => assistedAdmin.save(guide.key, !item.active))}
        >
          {item.active ? "Pausar" : "Colocar no ar"}
        </Button>
        {item.edited ? (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Voltar ao texto original e perder as edições?")) {
                void run(() => assistedAdmin.restore(guide.key));
              }
            }}
          >
            Voltar ao original
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function ServiceFields({
  service,
  onChange,
}: {
  service: AssistedService;
  onChange: (patch: Partial<AssistedService>) => void;
}) {
  const [steps, setSteps] = useState(service.steps.join("\n"));
  const [documents, setDocuments] = useState(
    service.documents.map((item) => `${item.label}${item.required ? "" : " *"}`).join("\n"),
  );
  const fields = service.questions.map((item) => `{{${item.key}}} ${item.label}`);
  return (
    <>
      <FormField id="ag-name" label="Nome">
        <Input
          id="ag-name"
          required
          value={service.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </FormField>
      <FormField id="ag-summary" label="Resumo">
        <Textarea
          id="ag-summary"
          rows={2}
          required
          value={service.summary}
          onChange={(e) => onChange({ summary: e.target.value })}
        />
      </FormField>
      <FormField id="ag-url" label="Endereço oficial">
        <Input
          id="ag-url"
          type="url"
          required
          value={service.url}
          onChange={(e) => onChange({ url: e.target.value })}
        />
      </FormField>
      <FormField id="ag-steps" label="Passos" hint="Um por linha.">
        <Textarea
          id="ag-steps"
          rows={8}
          required
          value={steps}
          onChange={(e) => {
            setSteps(e.target.value);
            onChange({ steps: lines(e.target.value) });
          }}
        />
      </FormField>
      <FormField
        id="ag-docs"
        label="Documentos"
        hint="Um por linha. Termine com * quando só vale em alguns casos."
      >
        <Textarea
          id="ag-docs"
          rows={6}
          value={documents}
          onChange={(e) => {
            setDocuments(e.target.value);
            const known = new Map(service.documents.map((item) => [item.label, item.key]));
            const taken = new Set<string>();
            const rows = lines(e.target.value).map((row) => ({
              label: row.replace(/\s*\*$/, ""),
              required: !row.endsWith("*"),
            }));
            // Documento que já existia mantém a chave, e com ela o arquivo de quem já guardou.
            for (const row of rows) {
              const key = known.get(row.label);
              if (key) taken.add(key);
            }
            onChange({
              documents: rows.map((row, index) => {
                const renamed =
                  rows.length === service.documents.length ? service.documents[index]!.key : null;
                return {
                  ...row,
                  key:
                    known.get(row.label) ??
                    (renamed && !taken.has(renamed) ? renamed : slug(row.label, taken)),
                };
              }),
            });
          }}
        />
      </FormField>
      {service.questions.length > 0 ? (
        <FormField
          id="ag-template"
          label="Texto pronto"
          hint={`Campos: ${fields.join(" · ")}. Linha com campo vazio não aparece.`}
        >
          <Textarea
            id="ag-template"
            rows={10}
            value={service.template}
            onChange={(e) => onChange({ template: e.target.value })}
          />
        </FormField>
      ) : null}
      {service.deadlines.map((rule, index) => (
        <FormField
          key={rule.key}
          id={`ag-days-${rule.key}`}
          label={`Prazo: ${rule.label}`}
          hint={rule.counting === "business" ? "Dias úteis." : "Dias corridos."}
        >
          <Input
            id={`ag-days-${rule.key}`}
            type="number"
            min={1}
            max={3650}
            required
            value={rule.days}
            onChange={(e) =>
              onChange({
                deadlines: service.deadlines.map((entry, at) =>
                  at === index ? { ...entry, days: Number(e.target.value) } : entry,
                ),
              })
            }
          />
        </FormField>
      ))}
    </>
  );
}
