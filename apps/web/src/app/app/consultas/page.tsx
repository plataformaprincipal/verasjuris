"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import type { LookupSource } from "@verasjuris/validation";
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { OrgGate } from "../../../components/assisted/org-gate";
import { DocumentPicker } from "../../../components/document-picker";
import { assisted, type LookupRecord } from "../../../lib/assisted";
import { dateTime, hub, hubError, isApiFailure } from "../../../lib/integration-hub";
import { fetchMatters } from "../../../lib/matters";

const EMPTY = { term: "", resultUrl: "", notes: "", documentId: "", legalMatterId: "" };

export default function LookupsPage() {
  return <OrgGate>{(context) => <Lookups {...context} />}</OrgGate>;
}

function Lookups({ orgId, canWrite }: { orgId: string; canWrite: boolean }) {
  const [sources, setSources] = useState<LookupSource[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [items, setItems] = useState<LookupRecord[]>([]);
  const [matters, setMatters] = useState<Array<{ id: string; title: string }>>([]);
  const [key, setKey] = useState("");
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await assisted.lookups(orgId);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setSources(res.sources);
    setItems(res.items);
  }, [orgId]);
  useEffect(() => {
    void load();
    void hub.connectors(orgId).then((res) => {
      if (!isApiFailure(res)) setNames(new Map(res.items.map((item) => [item.key, item.name])));
    });
    void fetchMatters(orgId, { limit: 100 }).then((res) => {
      if (!isApiFailure(res as never)) {
        setMatters((res as { items: Array<{ id: string; title: string }> }).items);
      }
    });
  }, [load, orgId]);
  useEffect(() => {
    if (!sources) return;
    const wanted = new URLSearchParams(window.location.search).get("fonte");
    setKey((current) => current || sources.find((item) => item.key === wanted)?.key || "");
  }, [sources]);

  const source = sources?.find((item) => item.key === key);
  const direct = source?.url.includes("{{termo}}") ?? false;

  async function open() {
    if (!source) return;
    window.open(
      source.url.replace("{{termo}}", encodeURIComponent(form.term)),
      "_blank",
      "noopener,noreferrer",
    );
    setSaving(true);
    setNotice(null);
    if (!direct && form.term) {
      await navigator.clipboard
        ?.writeText(form.term)
        .then(() => setNotice("Termo copiado. Cole no campo de busca do site."))
        .catch(() => undefined);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    const res = await assisted.saveLookup(orgId, {
      sourceKey: key,
      ...Object.fromEntries(Object.entries(form).filter(([, value]) => value.trim())),
    });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setForm(EMPTY);
    setSaving(false);
    setNotice("Resultado guardado.");
    void load();
  }

  if (!sources) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando consultas" />
    );
  }
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Consultas" }]} />
      <PageHeader
        title="Consultas"
        description="Abra a busca no site oficial e guarde o resultado no caso, com data e link."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      <form
        className="vj-card vj-stack vj-form-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          void (saving && canWrite ? save() : open());
        }}
      >
        <FormField id="lk-source" label="Onde pesquisar" hint={source?.hint}>
          <Select
            id="lk-source"
            required
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setSaving(false);
            }}
          >
            <option value="">Selecione</option>
            {sources.map((item) => (
              <option key={item.key} value={item.key}>
                {names.get(item.key) ?? item.key}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField
          id="lk-term"
          label={!source || direct ? "O que pesquisar" : "O que pesquisar (opcional)"}
        >
          <Input
            id="lk-term"
            required={direct || saving}
            minLength={2}
            maxLength={300}
            value={form.term}
            onChange={(e) => setForm({ ...form, term: e.target.value })}
          />
        </FormField>
        <div className="vj-form-actions">
          <Button
            type="button"
            variant={saving ? "secondary" : "primary"}
            disabled={!source || (direct && form.term.trim().length < 2)}
            onClick={() => void open()}
          >
            Pesquisar no site oficial <ExternalLink size={16} aria-hidden="true" />
          </Button>
        </div>
        {saving && canWrite ? (
          <>
            <h2 className="vj-card-title">Guardar o resultado</h2>
            <FormField id="lk-url" label="Link do resultado (opcional)">
              <Input
                id="lk-url"
                type="url"
                placeholder="https://"
                value={form.resultUrl}
                onChange={(e) => setForm({ ...form, resultUrl: e.target.value })}
              />
            </FormField>
            <FormField id="lk-notes" label="O que você encontrou (opcional)">
              <Textarea
                id="lk-notes"
                rows={3}
                maxLength={4000}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </FormField>
            <DocumentPicker
              orgId={orgId}
              label="PDF ou imagem do resultado (opcional)"
              accept="application/pdf,image/*"
              value={form.documentId}
              onChange={(documentId) => setForm({ ...form, documentId })}
            />
            {matters.length > 0 ? (
              <FormField id="lk-matter" label="Caso">
                <Select
                  id="lk-matter"
                  value={form.legalMatterId}
                  onChange={(e) => setForm({ ...form, legalMatterId: e.target.value })}
                >
                  <option value="">Nenhum</option>
                  {matters.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
            <div className="vj-form-actions">
              <Button type="submit" loading={busy}>
                Guardar resultado
              </Button>
            </div>
          </>
        ) : null}
      </form>
      {items.length > 0 ? (
        <section className="vj-hub-group" aria-labelledby="guardadas">
          <h2 id="guardadas">Consultas guardadas</h2>
          <ul className="vj-plain-list">
            {items.map((item) => (
              <li key={item.id} className="vj-card vj-service">
                <div>
                  <strong>{item.term}</strong>
                  <p className="vj-hint">
                    {names.get(item.sourceKey) ?? item.sourceKey} · {dateTime(item.createdAt)}
                    {item.legalMatterId
                      ? ` · ${matters.find((matter) => matter.id === item.legalMatterId)?.title ?? "Caso"}`
                      : ""}
                  </p>
                  {item.notes ? <p>{item.notes}</p> : null}
                  <p className="vj-inline-actions">
                    {item.resultUrl ? (
                      <a href={item.resultUrl} target="_blank" rel="noopener noreferrer">
                        Abrir resultado
                      </a>
                    ) : null}
                    {item.documentId ? (
                      <a href={`/app/documentos/${item.documentId}`}>Abrir arquivo</a>
                    ) : null}
                  </p>
                </div>
                {canWrite ? (
                  <Button
                    variant="ghost"
                    aria-label={`Apagar: ${item.term}`}
                    onClick={() => {
                      if (!window.confirm(`Apagar a consulta "${item.term}"?`)) return;
                      void assisted.removeLookup(orgId, item.id).then((res) => {
                        if (isApiFailure(res)) setError(hubError(res));
                        else void load();
                      });
                    }}
                  >
                    Apagar
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
