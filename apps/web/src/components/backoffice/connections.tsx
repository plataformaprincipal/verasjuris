"use client";

import { Alert, Button, FormField, Input, Select, Textarea } from "@verasjuris/ui";
import { PROVIDERS, providerDef } from "@verasjuris/validation";
import { useState } from "react";
import {
  backoffice,
  type AreaPage,
  type Connection,
  type ConnectionResult,
} from "../../lib/backoffice";
import { dateTime, hubError, isApiFailure } from "../../lib/integration-hub";
import type { ApiFailure } from "../../lib/types";
import { SecretOnce } from "../business/copy";
import { ConfirmButton } from "./confirm";

const STATE = {
  active: ["success", "Funcionando"],
  error: ["error", "Com problema"],
  paused: ["neutral", "Pausada"],
} as const;
const GROUPS = [
  ["Anúncios e audiência", ["ads"]],
  ["Trazer dados", ["pull", "system", "in"]],
  ["Avisar e enviar", ["notify", "out"]],
] as const;
const RECEIVES = ["pull", "in", "system"];

export function Connections({
  page,
  onPage,
}: {
  page: AreaPage;
  onPage: (page: AreaPage) => void;
}) {
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reveal, setReveal] = useState<ConnectionResult["reveal"]>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function act(key: string, action: () => Promise<ConnectionResult | ApiFailure>) {
    setBusy(key);
    setError(null);
    setNotice(null);
    const res = await action();
    setBusy(null);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setNotice(res.message);
    setReveal(res.reveal);
    setAdding(null);
    setEditing(null);
    setPicking(false);
    onPage(res.page);
  }

  return (
    <section className="vj-stack" aria-label="Integrações">
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {reveal ? (
        <SecretOnce
          title={reveal.label}
          label={reveal.label}
          value={reveal.value}
          onClose={() => setReveal(null)}
        />
      ) : null}
      {page.connections.length === 0 && !picking && !adding ? (
        <p>Nenhuma integração nesta área.</p>
      ) : null}
      <ul className="vj-rows">
        {page.connections.map((item) => {
          const def = providerDef(item.provider);
          const [tone, label] = STATE[item.status];
          const list = page.lists.find((row) => row.id === item.listId);
          return (
            <li key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <p>
                  {def?.name}
                  {list ? `. Lista: ${list.name}` : ""}
                </p>
                <p>
                  <span className={`vj-state vj-state-${tone}`}>{label}</span>
                  {item.lastOkAt ? `, última vez em ${dateTime(item.lastOkAt)}` : ""}
                </p>
                {item.lastError ? <p>{item.lastError}</p> : null}
              </div>
              <div className="vj-form-actions">
                {def?.kind === "in" ? null : (
                  <Button
                    variant="secondary"
                    loading={busy === item.id}
                    disabled={item.status === "paused"}
                    onClick={() => void act(item.id, () => backoffice.sync(item.id))}
                  >
                    {def?.kind === "notify" || def?.kind === "out" ? "Testar" : "Atualizar agora"}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  onClick={() => setEditing(editing === item.id ? null : item.id)}
                >
                  Editar
                </Button>
                <Button
                  variant="ghost"
                  loading={busy === `p${item.id}`}
                  onClick={() =>
                    void act(`p${item.id}`, () =>
                      backoffice.updateConnection(item.id, { paused: item.status !== "paused" }),
                    )
                  }
                >
                  {item.status === "paused" ? "Reativar" : "Pausar"}
                </Button>
              </div>
              {editing === item.id ? (
                <div className="vj-row-wide vj-stack">
                  <ConnectionForm
                    provider={item.provider}
                    page={page}
                    connection={item}
                    busy={busy === `e${item.id}`}
                    onCancel={() => setEditing(null)}
                    onSubmit={(body) =>
                      void act(`e${item.id}`, () => backoffice.updateConnection(item.id, body))
                    }
                  />
                  <div className="vj-form-actions">
                    {def?.kind === "in" ? (
                      <ConfirmButton
                        label="Gerar outro endereço"
                        title="Gerar outro endereço?"
                        text="O endereço atual para de funcionar na hora."
                        onConfirm={() => act(`a${item.id}`, () => backoffice.renewAddress(item.id))}
                      />
                    ) : null}
                    <ConfirmButton
                      label="Remover integração"
                      title={`Remover ${item.name}?`}
                      text="A chave e os números desta integração serão apagados. Os registros já trazidos ficam."
                      danger
                      onConfirm={async () => {
                        const res = await backoffice.disconnect(item.id);
                        if (isApiFailure(res)) setError(hubError(res));
                        else {
                          setEditing(null);
                          onPage(res);
                        }
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {adding ? (
        <div className="vj-card">
          <ConnectionForm
            provider={adding}
            page={page}
            connection={null}
            busy={busy === "new"}
            onCancel={() => setAdding(null)}
            onSubmit={(body) =>
              void act("new", () =>
                backoffice.connect(page.area.key, { ...body, provider: adding }),
              )
            }
          />
        </div>
      ) : picking ? (
        <div className="vj-stack">
          {GROUPS.map(([title, kinds]) => (
            <section key={title} className="vj-stack">
              <h3 className="vj-label">{title}</h3>
              <div className="vj-pick-grid">
                {Object.entries(PROVIDERS)
                  .filter(([, def]) => (kinds as readonly string[]).includes(def.kind))
                  .map(([key, def]) => (
                    <button
                      key={key}
                      type="button"
                      className="vj-pick"
                      onClick={() => {
                        setError(null);
                        setAdding(key);
                      }}
                    >
                      <strong>{def.name}</strong>
                      <span>{def.purpose}</span>
                    </button>
                  ))}
              </div>
            </section>
          ))}
          <div>
            <Button variant="ghost" onClick={() => setPicking(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button onClick={() => setPicking(true)}>Conectar outro sistema</Button>
        </div>
      )}
    </section>
  );
}

function ConnectionForm({
  provider,
  page,
  connection,
  busy,
  onSubmit,
  onCancel,
}: {
  provider: string;
  page: AreaPage;
  connection: Connection | null;
  busy: boolean;
  onSubmit: (body: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const def = providerDef(provider)!;
  const lists = page.lists.filter((list) => !list.archived);
  const receives = RECEIVES.includes(def.kind);
  const [listId, setListId] = useState(
    connection?.listId ?? (receives ? (lists[0]?.id ?? "") : ""),
  );
  const list = lists.find((item) => item.id === listId);
  if (receives && lists.length === 0) {
    return (
      <div className="vj-stack">
        <p>Crie uma lista nesta área para receber os dados.</p>
        <div>
          <Button variant="ghost" onClick={onCancel}>
            Voltar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form
      className="vj-stack vj-form-narrow"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const read = (prefix: string) =>
          Object.fromEntries(
            [...form]
              .filter(([key, value]) => key.startsWith(prefix) && String(value).trim())
              .map(([key, value]) => [key.slice(prefix.length), String(value).trim()]),
          );
        const mapping = read("m:");
        const fields = read("f:");
        const same = connection
          ? Object.entries(fields).every(([key, value]) => connection.config[key] === value)
          : false;
        onSubmit({
          name: String(form.get("name")),
          ...(connection && (connection.listId ?? "") === listId ? {} : { listId: listId || null }),
          // Na edição, só vai o que mudou: o resto continua valendo sem novo teste.
          ...(same ? {} : { fields }),
          ...(connection && JSON.stringify(mapping) === JSON.stringify(connection.mapping)
            ? {}
            : { mapping }),
        });
      }}
    >
      <h2 className="vj-card-title">{def.name}</h2>
      {connection ? null : (
        <ol className="vj-steps-list">
          {def.guide.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {def.docs ? (
        <p>
          <a href={def.docs} target="_blank" rel="noopener noreferrer">
            Abrir a documentação oficial
          </a>
        </p>
      ) : null}
      <FormField id="i-name" label="Nome desta integração">
        <Input
          id="i-name"
          name="name"
          required
          minLength={2}
          maxLength={60}
          defaultValue={connection?.name ?? def.name.slice(0, 60)}
        />
      </FormField>
      {def.fields.map((field) => {
        const id = `i-${field.key}`;
        const name = `f:${field.key}`;
        const kept = Boolean(connection && field.secret);
        const common = {
          id,
          name,
          required: !field.optional && !kept,
          placeholder: kept ? "Guardado. Preencha só para trocar." : undefined,
        };
        return (
          <FormField
            key={field.key}
            id={id}
            label={field.optional ? `${field.label} (opcional)` : field.label}
            hint={field.hint}
          >
            {field.options ? (
              <Select
                {...common}
                defaultValue={connection?.config[field.key] ?? field.initial ?? ""}
              >
                {Object.entries(field.options).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            ) : field.long ? (
              <Textarea {...common} rows={5} spellCheck={false} autoComplete="off" />
            ) : (
              <Input
                {...common}
                type={field.secret ? "password" : "text"}
                autoComplete={field.secret ? "new-password" : "off"}
                autoCapitalize="none"
                spellCheck={false}
                defaultValue={
                  field.secret ? "" : (connection?.config[field.key] ?? field.initial ?? "")
                }
              />
            )}
          </FormField>
        );
      })}
      {def.kind === "ads" ? null : (
        <FormField
          id="i-list"
          label={receives ? "Lista que recebe" : "Avisar sobre"}
          hint={receives ? undefined : "Chega em até cinco minutos depois da mudança."}
        >
          <Select id="i-list" value={listId} onChange={(event) => setListId(event.target.value)}>
            {receives ? null : <option value="">Todas as listas da área</option>}
            {lists.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      {receives && list ? (
        <details>
          <summary>Ligar os campos</summary>
          <div className="vj-stack">
            <p className="vj-hint">
              Campos com o mesmo nome se ligam sozinhos. Preencha só o que tiver outro nome no
              sistema de origem, como info.email.
            </p>
            {list.fields.map((field) => (
              <FormField key={field.key} id={`m-${field.key}`} label={field.label}>
                <Input
                  id={`m-${field.key}`}
                  name={`m:${field.key}`}
                  maxLength={200}
                  autoCapitalize="none"
                  spellCheck={false}
                  defaultValue={connection?.mapping[field.key] ?? ""}
                />
              </FormField>
            ))}
          </div>
        </details>
      ) : null}
      <div className="vj-form-actions">
        <Button type="submit" loading={busy} loadingLabel="Testando">
          {connection ? "Salvar" : "Testar e conectar"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
