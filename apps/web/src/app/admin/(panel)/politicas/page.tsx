"use client";

import {
  Alert,
  Badge,
  Button,
  ErrorState,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { PolicyText } from "../../../../components/legal/policy-text";
import { api, hubError, isApiFailure } from "../../../../lib/integration-hub";

type Policy = {
  slug: string;
  title: string;
  href: string;
  body: string;
  hasDraft: boolean;
  published: { version: number; at: string } | null;
  builtIn: boolean;
};
type List = { items: Policy[] };

export default function AdminPoliciesPage() {
  const [items, setItems] = useState<Policy[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<List>("/platform/policies").then((res) =>
      isApiFailure(res) ? setError(hubError(res)) : setItems(res.items),
    );
  }, []);
  if (!items) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando políticas" />
    );
  }
  const current = items.find((item) => item.slug === open);
  return (
    <div className="vj-stack">
      <PageHeader
        title="Políticas e termos"
        description="Publique só depois da revisão de um advogado. Versões antigas ficam guardadas."
      />
      {current ? (
        <Editor
          key={current.slug}
          policy={current}
          onClose={() => setOpen(null)}
          onSaved={(next) => {
            setItems(next);
            setOpen(null);
          }}
        />
      ) : (
        <ul className="vj-rows">
          {items.map((item) => (
            <li key={item.slug}>
              <div>
                <a href={item.href}>{item.title}</a>{" "}
                {item.published ? (
                  <Badge tone="success">Versão {item.published.version}</Badge>
                ) : (
                  <Badge tone={item.builtIn ? "neutral" : "warning"}>
                    {item.builtIn ? "Texto original do site" : "Falta revisar e publicar"}
                  </Badge>
                )}
                {item.hasDraft ? <Badge tone="neutral">Rascunho salvo</Badge> : null}
              </div>
              <Button variant="secondary" onClick={() => setOpen(item.slug)}>
                Editar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Editor({
  policy,
  onSaved,
  onClose,
}: {
  policy: Policy;
  onSaved: (items: Policy[]) => void;
  onClose: () => void;
}) {
  const [body, setBody] = useState(policy.body);
  const [reviewed, setReviewed] = useState(false);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(publish: boolean) {
    if (publish && !window.confirm("Publicar no site agora?")) return;
    setBusy(true);
    const res = await api<List>(`/platform/policies/${policy.slug}`, "PUT", {
      body,
      publish,
      reviewed,
    });
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else onSaved(res.items);
  }
  return (
    <div className="vj-card vj-stack">
      <h2 className="vj-card-title">{policy.title}</h2>
      {policy.builtIn && !policy.body ? (
        <Alert tone="info" title="Esta página usa o texto original do site">
          Ao publicar aqui, o seu texto passa a valer no lugar dele.
        </Alert>
      ) : null}
      {preview ? (
        <PolicyText body={body} />
      ) : (
        <label className="vj-stack" htmlFor="pl-texto">
          Texto. Use &quot;## &quot; no começo da linha para título e &quot;- &quot; para item.
          <Textarea
            id="pl-texto"
            rows={22}
            maxLength={60_000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
      )}
      <label className="vj-check">
        <input
          type="checkbox"
          checked={reviewed}
          onChange={(event) => setReviewed(event.target.checked)}
        />
        Um advogado revisou este texto
      </label>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button loading={busy} disabled={!reviewed} onClick={() => void save(true)}>
          Publicar
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void save(false)}>
          Salvar rascunho
        </Button>
        <Button variant="ghost" onClick={() => setPreview(!preview)}>
          {preview ? "Voltar a editar" : "Ver como fica"}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>
  );
}
