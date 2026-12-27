"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { PIECE_GROUPS, PIECE_KINDS, PIECES, type PieceGroup } from "@verasjuris/validation";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { NoPermission, SectionTabs } from "../../../../../components/ai-ui";
import { usePage } from "../../../../../components/business/use-page";
import { DOCUMENTOS_JURIDICOS_TABS } from "../../../../../components/legal-template-ui";
import { StorySelect } from "../../../../../components/practice/shared";
import {
  createLegalDraft,
  generateLegalDraft,
  hasLegalDraftPermission,
} from "../../../../../lib/legal-drafts";
import {
  fetchLegalTemplates,
  isApiFailure as isTemplateFailure,
  type LegalTemplateSummary,
} from "../../../../../lib/legal-templates";
import { practice, type CustomPiece, type PieceDesk } from "../../../../../lib/practice";
import { useOrgContext } from "../../../../../lib/use-org-context";

const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function NewDraftPage() {
  const org = useOrgContext();
  const allowed = hasLegalDraftPermission(org.permissions, "create");
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Documentos jurídicos", href: "/app/documentos-juridicos" },
          { label: "Minutas", href: "/app/documentos-juridicos/minutas" },
          { label: "Escrever peça" },
        ]}
      />
      <PageHeader
        title="Escrever peça"
        description="Escolha a peça, conte os fatos e ajuste o roteiro da IA se quiser."
      />
      <SectionTabs
        label="Seções de documentos jurídicos"
        items={DOCUMENTOS_JURIDICOS_TABS}
        current="/app/documentos-juridicos/minutas"
      />
      {!org.ready || !org.orgId ? (
        <LoadingState label="Carregando" />
      ) : allowed ? (
        <Writer orgId={org.orgId} />
      ) : (
        <NoPermission>Você não tem permissão para criar minutas.</NoPermission>
      )}
    </div>
  );
}

function Writer({ orgId }: { orgId: string }) {
  const router = useRouter();
  const matterId = useSearchParams().get("legalMatterId") ?? undefined;
  const { data, setData, error, notice, busy, run, pending } = usePage(
    useCallback(() => practice.prompts(orgId), [orgId]),
  );
  const [group, setGroup] = useState<PieceGroup | "">("");
  const [query, setQuery] = useState("");
  const [key, setKey] = useState("");
  const [prompt, setPrompt] = useState("");
  const [story, setStory] = useState("");
  const [editing, setEditing] = useState<CustomPiece | "new" | null>(null);
  // O mesmo pedido enviado duas vezes não gasta crédito em dobro.
  const request = useRef(crypto.randomUUID());
  const found = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return PIECES.filter(
      (item) =>
        (!group || item.group === group) && words.every((word) => plain(item.name).includes(word)),
    );
  }, [group, query]);
  if (!data) return pending;
  const own = data.mine.find((item) => item.key === key);
  const find = (id: string) =>
    data.mine.find((item) => item.key === id) ?? PIECES.find((item) => item.key === id);
  const piece = find(key);
  const standard = piece ? (data.prompts[piece.key] ?? piece.prompt) : "";
  const choose = (next: string) => {
    const item = find(next);
    setKey(next);
    setPrompt(item ? (data.prompts[item.key] ?? item.prompt) : "");
  };
  return (
    <>
      <section className="vj-card vj-stack">
        <h2 className="vj-card-title">1. Escolha a peça</h2>
        <div className="vj-filters">
          <label htmlFor="p-q">
            Buscar
            <Input
              id="p-q"
              type="search"
              value={query}
              placeholder="Ex.: agravo, alimentos, habeas corpus"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label htmlFor="p-group">
            Área
            <Select
              id="p-group"
              value={group}
              onChange={(e) => setGroup(e.target.value as PieceGroup | "")}
            >
              <option value="">Todas</option>
              {Object.entries(PIECE_GROUPS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
          <label htmlFor="p-key">
            Peça ({found.length})
            <Select id="p-key" value={key} onChange={(e) => choose(e.target.value)}>
              <option value="">Escolha</option>
              {data.mine.length ? (
                <optgroup label="Minhas peças">
                  {data.mine
                    .filter((item) => plain(`${item.name} ${item.area}`).includes(plain(query)))
                    .map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.name} ({item.area})
                      </option>
                    ))}
                </optgroup>
              ) : null}
              {(Object.entries(PIECE_GROUPS) as Array<[PieceGroup, string]>).map(([id, name]) => {
                const items = found.filter((item) => item.group === id);
                return items.length ? (
                  <optgroup key={id} label={name}>
                    {items.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </Select>
          </label>
        </div>
        <div className="vj-inline-actions">
          <Button type="button" variant="secondary" onClick={() => setEditing("new")}>
            Criar minha peça
          </Button>
          {own ? (
            <Button type="button" variant="ghost" onClick={() => setEditing(own)}>
              Editar esta peça
            </Button>
          ) : null}
        </div>
      </section>
      {editing ? (
        <PieceEditor
          key={editing === "new" ? "new" : editing.id}
          orgId={orgId}
          piece={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(desk, name) => {
            setData(desk);
            setEditing(null);
            const saved = desk.mine.find((item) => item.name === name);
            setKey(saved?.key ?? "");
            setPrompt(saved?.prompt ?? "");
          }}
        />
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {piece ? (
        <form
          className="vj-card vj-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const res = await run("write", () =>
              practice.writePiece(orgId, {
                pieceKey: piece.key,
                title: form.get("title"),
                facts: form.get("facts"),
                prompt,
                key: request.current,
                ...(story ? { storyId: story } : {}),
                ...(matterId ? { legalMatterId: matterId } : {}),
              }),
            );
            request.current = crypto.randomUUID();
            if (res) router.push(`/app/documentos-juridicos/minutas/${res.draft.id}`);
          }}
        >
          <h2 className="vj-card-title">2. Conte os fatos</h2>
          <FormField id="p-title" label="Título da minuta (opcional)">
            <Input id="p-title" name="title" maxLength={200} placeholder={piece.name} />
          </FormField>
          <StorySelect orgId={orgId} value={story} onChange={setStory} />
          <FormField
            id="p-facts"
            label={
              story ? "Algo a acrescentar? (opcional)" : "Fatos, partes, datas, provas e pedidos"
            }
            hint="Cole também a lei ou a decisão que quer citar. A IA não inventa citação."
          >
            <Textarea
              id="p-facts"
              name="facts"
              rows={9}
              required={!story}
              minLength={story ? undefined : 40}
              maxLength={20000}
            />
          </FormField>
          <details>
            <summary>Roteiro da IA{prompt === piece.prompt ? "" : ", mudado por você"}</summary>
            <div className="vj-stack">
              <FormField
                id="p-prompt"
                label="Como a IA deve escrever esta peça"
                hint="Mude à vontade. As travas contra lei e fato inventados continuam valendo."
              >
                <Textarea
                  id="p-prompt"
                  rows={14}
                  value={prompt}
                  required
                  minLength={20}
                  maxLength={8000}
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </FormField>
              <div className="vj-inline-actions" hidden={own !== undefined}>
                <Button
                  type="button"
                  variant="secondary"
                  loading={busy === "prompt"}
                  disabled={prompt === standard}
                  onClick={() =>
                    void run(
                      "prompt",
                      () => practice.savePrompt(orgId, piece.key, prompt),
                      "Roteiro salvo para as próximas peças deste tipo",
                    ).then((res) => res && setData(res))
                  }
                >
                  Salvar para as próximas
                </Button>
                {prompt === piece.prompt ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    loading={busy === "reset"}
                    onClick={() =>
                      void run(
                        "reset",
                        () => practice.resetPrompt(orgId, piece.key),
                        "Roteiro original de volta",
                      ).then((res) => {
                        if (!res) return;
                        setData(res);
                        setPrompt(piece.prompt);
                      })
                    }
                  >
                    Voltar ao original
                  </Button>
                )}
              </div>
            </div>
          </details>
          <div>
            <Button type="submit" loading={busy === "write"}>
              Escrever
            </Button>
          </div>
          <p className="vj-hint">
            Usa 10 créditos e leva até dois minutos. A peça vira minuta para o advogado revisar.
          </p>
        </form>
      ) : null}
      <Manual orgId={orgId} matterId={matterId} />
    </>
  );
}

/** Nome, área e roteiro da própria pessoa. A peça passa a aparecer na lista. */
function PieceEditor({
  orgId,
  piece,
  onClose,
  onSaved,
}: {
  orgId: string;
  piece: CustomPiece | null;
  onClose: () => void;
  onSaved: (desk: PieceDesk, name: string) => void;
}) {
  const { error, busy, run } = usePage<never>(null);
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        void run("save", () => practice.savePiece(orgId, piece?.id ?? null, body)).then(
          (res) => res && onSaved(res, String(body.name).trim()),
        );
      }}
    >
      <h2 className="vj-card-title">{piece ? "Editar minha peça" : "Criar minha peça"}</h2>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-filters">
        <label htmlFor="mp-name">
          Nome da peça
          <Input
            id="mp-name"
            name="name"
            required
            minLength={3}
            maxLength={120}
            defaultValue={piece?.name}
            placeholder="Ex.: Ação de avaria com seguro"
          />
        </label>
        <label htmlFor="mp-area">
          Área
          <Input
            id="mp-area"
            name="area"
            required
            minLength={2}
            maxLength={60}
            list="mp-areas"
            defaultValue={piece?.area}
            placeholder="Escolha ou escreva"
          />
          <datalist id="mp-areas">
            {Object.values(PIECE_GROUPS).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label htmlFor="mp-kind">
          Tipo
          <Select id="mp-kind" name="documentType" defaultValue={piece?.documentType ?? "other"}>
            {Object.entries(PIECE_KINDS).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <FormField
        id="mp-prompt"
        label="Como a IA deve escrever"
        hint="Diga a ordem dos tópicos, o tom, o que nunca pode faltar e o que evitar."
      >
        <Textarea
          id="mp-prompt"
          name="prompt"
          rows={9}
          required
          minLength={20}
          maxLength={8000}
          defaultValue={piece?.prompt}
        />
      </FormField>
      <div className="vj-form-actions">
        <Button type="submit" loading={busy === "save"}>
          Salvar peça
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        {piece ? (
          <Button
            type="button"
            variant="ghost"
            loading={busy === "delete"}
            onClick={() => {
              if (!window.confirm("Apagar esta peça da sua lista?")) return;
              void run("delete", () => practice.removePiece(orgId, piece.id)).then(
                (res) => res && onSaved(res, ""),
              );
            }}
          >
            Apagar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Sem IA: em branco ou com um modelo do escritório. */
function Manual({ orgId, matterId }: { orgId: string; matterId: string | undefined }) {
  const router = useRouter();
  const [templates, setTemplates] = useState<LegalTemplateSummary[] | null>(null);
  const { error, busy, run } = usePage<never>(null);
  return (
    <details
      className="vj-card"
      onToggle={(event) => {
        if (!event.currentTarget.open || templates) return;
        void fetchLegalTemplates(orgId, { includeSystem: true, active: true, limit: 100 }).then(
          (res) => setTemplates(isTemplateFailure(res) ? [] : res.items),
        );
      }}
    >
      <summary>Começar sem IA, em branco ou com um modelo</summary>
      <form
        className="vj-stack vj-form-narrow"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const templateId = String(form.get("templateId") ?? "") || undefined;
          const body = {
            title: String(form.get("title")),
            documentType: "other" as const,
            templateId,
            legalMatterId: matterId,
            idempotencyKey: `draft-create-${crypto.randomUUID()}`,
          };
          const res = await run("create", () =>
            templateId ? generateLegalDraft(orgId, body) : createLegalDraft(orgId, body),
          );
          if (res) router.push(`/app/documentos-juridicos/minutas/${res.draft.id}`);
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <FormField id="m-title" label="Título">
          <Input id="m-title" name="title" required minLength={2} maxLength={300} />
        </FormField>
        <FormField id="m-template" label="Modelo">
          <Select id="m-template" name="templateId" defaultValue="">
            <option value="">Em branco</option>
            {templates?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
        <div>
          <Button type="submit" variant="secondary" loading={busy === "create"}>
            Criar minuta
          </Button>
        </div>
      </form>
    </details>
  );
}
