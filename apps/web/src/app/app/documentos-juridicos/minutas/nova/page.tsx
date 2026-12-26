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
import { PIECE_GROUPS, PIECES, type PieceGroup } from "@verasjuris/validation";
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
import { practice } from "../../../../../lib/practice";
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
  const piece = PIECES.find((item) => item.key === key);
  const standard = piece ? (data.prompts[piece.key] ?? piece.prompt) : "";
  const choose = (next: string) => {
    const item = PIECES.find((entry) => entry.key === next);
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
        <p className="vj-hint">Não achou? Escolha “Petição livre” e diga no roteiro como quer.</p>
      </section>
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
              <div className="vj-inline-actions">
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
