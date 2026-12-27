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
import { findTool, TOPIC_BODIES, type StrategicTool, type ToolField } from "@verasjuris/validation";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MicButton } from "../../../../../components/cases/mic";
import { DocumentPicker } from "../../../../../components/document-picker";
import { StorySelect } from "../../../../../components/practice/shared";
import { usePage } from "../../../../../components/business/use-page";
import { api, isApiFailure } from "../../../../../lib/integration-hub";
import { mediaFacts, strategic } from "../../../../../lib/strategic";
import { useOrgContext } from "../../../../../lib/use-org-context";

const ACCEPT = ".pdf,.docx,.xlsx,.csv,.txt,image/jpeg,image/png,application/pdf";
type Media = Awaited<ReturnType<typeof mediaFacts>>;

export default function NewStrategicPage() {
  const tool = findTool(useParams<{ tool: string }>().tool);
  const { orgId } = useOrgContext();
  if (!tool) {
    return (
      <ErrorState title="Ferramenta não encontrada">
        <a href="/app/estrategia">Ver todas as ferramentas</a>
      </ErrorState>
    );
  }
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[{ label: "Strategic Intelligence", href: "/app/estrategia" }, { label: tool.name }]}
      />
      <PageHeader title={tool.name} description={tool.text} />
      {orgId ? <Form orgId={orgId} tool={tool} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Form({ orgId, tool }: { orgId: string; tool: StrategicTool }) {
  const router = useRouter();
  const { error, busy, run } = usePage(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [story, setStory] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [documents, setDocuments] = useState<string[]>([""]);
  const [media, setMedia] = useState<Media[]>([]);
  const [purpose, setPurpose] = useState("");
  const [declared, setDeclared] = useState(false);
  const set = (key: string, value: string) => setValues((now) => ({ ...now, [key]: value }));
  const hasStory = tool.fields.some((field) => field.key === "caso");
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        setProblem(null);
        const res = await run("start", () =>
          strategic.start(orgId, {
            tool: tool.key,
            values: Object.fromEntries(
              Object.entries(values).map(([key, value]) => [
                key,
                tool.fields.find((field) => field.key === key)?.type === "money"
                  ? value.replace(/[^\d,]/g, "").replace(",", ".")
                  : value.trim(),
              ]),
            ),
            documentIds: documents.filter(Boolean),
            media,
            ...(story ? { storyId: story } : {}),
            ...(tool.restricted ? { purpose, declared } : {}),
          }),
        );
        if (res) router.push(`/app/estrategia/${res.id}`);
      }}
    >
      {(error ?? problem) ? <Alert tone="error" title={error ?? problem ?? ""} /> : null}
      {hasStory ? <StorySelect orgId={orgId} value={story} onChange={setStory} /> : null}
      <div className="vj-strategic-fields">
        {tool.fields.map((field) =>
          field.key === "caso" && story ? null : (
            <Field
              key={field.key}
              orgId={orgId}
              field={field}
              value={values[field.key] ?? ""}
              onChange={(value) => set(field.key, value)}
              onError={setProblem}
              twin={tool.key === "twin"}
            />
          ),
        )}
      </div>
      <fieldset className="vj-plain vj-stack">
        <legend className="vj-card-title">
          Documentos{tool.documents.required ? "" : " (opcional)"}
        </legend>
        <p className="vj-hint">
          {tool.documents.hint} Até {tool.documents.most} arquivos.
        </p>
        {documents.map((value, i) => (
          <DocumentPicker
            // biome-ignore lint/suspicious/noArrayIndexKey: a posição é a identidade do campo.
            key={i}
            orgId={orgId}
            label={`Documento ${i + 1}`}
            accept={ACCEPT}
            value={value}
            onChange={(id) =>
              setDocuments((now) => {
                const next = now.map((item, at) => (at === i ? id : item));
                return next.every(Boolean) && next.length < tool.documents.most
                  ? [...next, ""]
                  : next;
              })
            }
          />
        ))}
        {tool.uses.includes("arquivo") ? (
          <FormField
            id="media"
            label="Áudios e vídeos"
            hint="O resumo e a data são calculados neste aparelho. O arquivo não é enviado."
          >
            <Input
              id="media"
              type="file"
              multiple
              accept="audio/*,video/*"
              onChange={async (event) => {
                const files = [...(event.target.files ?? [])].slice(0, 20);
                if (files.some((file) => file.size > 500 * 1024 * 1024)) {
                  setProblem("Cada áudio ou vídeo pode ter até 500 MB.");
                  return;
                }
                const list: Media[] = [];
                for (const file of files) list.push(await mediaFacts(file));
                setMedia(list);
              }}
            />
          </FormField>
        ) : null}
        {media.length ? (
          <ul className="vj-rows">
            {media.map((item) => (
              <li key={item.sha256}>
                <span>{item.name}</span>
                <span className="vj-meta">Lido</span>
              </li>
            ))}
          </ul>
        ) : null}
      </fieldset>
      {tool.restricted ? (
        <fieldset className="vj-plain vj-stack">
          <legend className="vj-card-title">Finalidade da pesquisa</legend>
          <FormField
            id="purpose"
            label="Para que você precisa destes dados?"
            hint="Fica registrado com a data e o seu nome."
          >
            <Input
              id="purpose"
              required
              minLength={10}
              maxLength={500}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Ex.: localizar bens para o cumprimento de sentença"
            />
          </FormField>
          <label className="vj-check">
            <input
              type="checkbox"
              required
              checked={declared}
              onChange={(e) => setDeclared(e.target.checked)}
            />
            Atuo no processo informado e vou usar os dados só nele.
          </label>
        </fieldset>
      ) : null}
      <div>
        <Button type="submit" loading={busy === "start"}>
          Preparar análise
        </Button>
      </div>
      <p className="vj-hint">Preparar é grátis. Você só paga se houver material para a análise.</p>
    </form>
  );
}

function Field({
  orgId,
  field,
  value,
  onChange,
  onError,
  twin,
}: {
  orgId: string;
  field: ToolField;
  value: string;
  onChange: (value: string) => void;
  onError: (message: string) => void;
  twin: boolean;
}) {
  const id = `f-${field.key}`;
  if (twin && field.key === "processo") {
    return <ProcessField orgId={orgId} id={id} value={value} onChange={onChange} />;
  }
  const shared = {
    id,
    value,
    required: field.required ?? false,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <div className={field.type === "long" ? "vj-field-wide" : undefined}>
      <FormField id={id} label={field.label} hint={field.hint}>
        {field.type === "long" ? (
          <div className="vj-stack">
            <Textarea {...shared} rows={6} maxLength={12000} />
            <div>
              <MicButton
                orgId={orgId}
                onText={(text) => onChange([value, text].filter(Boolean).join(" "))}
                onError={onError}
              />
            </div>
          </div>
        ) : field.type === "select" || field.type === "court" ? (
          <Select {...shared}>
            <option value="">Escolha</option>
            {field.type === "court"
              ? TOPIC_BODIES.map((body) => (
                  <option key={body.key} value={body.key}>
                    {body.name}
                  </option>
                ))
              : field.options?.map((option) => <option key={option}>{option}</option>)}
          </Select>
        ) : (
          <Input
            {...shared}
            type={field.type === "date" ? "date" : field.type === "number" ? "number" : "text"}
            inputMode={field.type === "money" ? "decimal" : undefined}
            min={field.type === "number" ? 0 : undefined}
            step={field.type === "number" ? "any" : undefined}
            maxLength={200}
            placeholder={field.type === "money" ? "0,00" : undefined}
          />
        )}
      </FormField>
    </div>
  );
}

type Process = { id: string; cnjNumber: string; matterTitle?: string };
function ProcessField({
  orgId,
  id,
  value,
  onChange,
}: {
  orgId: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [items, setItems] = useState<Process[] | null>(null);
  useEffect(() => {
    void api<{ items?: Process[]; processes?: Process[] }>(
      `/organizations/${orgId}/judicial-processes?limit=100`,
    ).then((res) => setItems(isApiFailure(res) ? [] : (res.items ?? res.processes ?? [])));
  }, [orgId]);
  if (items?.length === 0) {
    return (
      <Alert tone="info" title="Nenhum processo cadastrado">
        <a href="/app/casos">Cadastre o processo em um caso</a> para acompanhar por aqui.
      </Alert>
    );
  }
  return (
    <FormField id={id} label="Processo">
      <Select id={id} required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{items ? "Escolha" : "Carregando"}</option>
        {items?.map((item) => (
          <option key={item.id} value={item.id}>
            {item.cnjNumber}
          </option>
        ))}
      </Select>
    </FormField>
  );
}
