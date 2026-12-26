"use client";

import {
  Alert,
  Badge,
  Button,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { LISTEN_MODES, LISTEN_ONCE_SKU, LISTEN_SKU, type ListenMode } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { usePage } from "../../../components/business/use-page";
import { BuyHere, StorySelect } from "../../../components/practice/shared";
import { dateTime, isApiFailure } from "../../../lib/integration-hub";
import { practice } from "../../../lib/practice";
import { useOrgContext } from "../../../lib/use-org-context";

export default function ListenHomePage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader
        title="Fixador de casos"
        description="Escuta o encontro, sugere perguntas por texto e entrega a estratégia no final."
      />
      {orgId ? <Home orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Home({ orgId }: { orgId: string }) {
  const load = useCallback(() => practice.listenPanel(orgId), [orgId]);
  const { data, setData, error, busy, run, pending } = usePage(load);
  const [mode, setMode] = useState<ListenMode>("atendimento");
  const [story, setStory] = useState("");
  if (!data) return pending;
  const left = Math.max(0, data.minutes.limit - data.minutes.used);
  const ready = left > 0 || data.once;
  return (
    <>
      {error ? <Alert tone="error" title={error} /> : null}
      {data.minutes.limit ? (
        <p>
          Restam {left} de {data.minutes.limit} minutos neste mês.
        </p>
      ) : data.once ? (
        <p>Você tem um encontro avulso pronto para usar.</p>
      ) : null}
      {ready ? (
        <form
          className="vj-card vj-stack vj-form-narrow"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const res = await run("start", () =>
              practice.startListen(orgId, {
                mode,
                title: form.get("title"),
                context: form.get("context"),
                consent: form.get("consent") === "on",
                ...(story ? { storyId: story } : {}),
              }),
            );
            if (res) window.location.assign(`/app/fixador/${res.id}`);
          }}
        >
          <h2 className="vj-card-title">Novo encontro</h2>
          <FormField id="f-mode" label="Tipo">
            <Select
              id="f-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as ListenMode)}
            >
              {Object.entries(LISTEN_MODES).map(([key, item]) => (
                <option key={key} value={key}>
                  {item.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="f-title" label="Título">
            <Input id="f-title" name="title" required minLength={3} maxLength={160} />
          </FormField>
          <StorySelect orgId={orgId} value={story} onChange={setStory} />
          <FormField
            id="f-context"
            label="O que o assistente precisa saber (opcional)"
            hint="Resumo do caso, objetivo, limite do acordo ou pontos a provar."
          >
            <Textarea id="f-context" name="context" rows={4} maxLength={6000} />
          </FormField>
          {mode === "audiencia" ? (
            <p className="vj-hint">
              Avise o juiz antes de gravar. Em segredo de justiça, grave só com autorização.
            </p>
          ) : null}
          <label className="vj-check">
            <input type="checkbox" name="consent" required />
            <span>Avisei todos os presentes de que a conversa será transcrita</span>
          </label>
          <div>
            <Button type="submit" loading={busy === "start"}>
              Começar
            </Button>
          </div>
        </form>
      ) : (
        <BuyHere
          orgId={orgId}
          skus={[LISTEN_SKU, LISTEN_ONCE_SKU]}
          onPaid={() => void load().then((res) => !isApiFailure(res) && setData(res))}
        />
      )}
      {data.items.length ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Encontros</h2>
          <ul className="vj-rows">
            {data.items.map((item) => (
              <li key={item.id}>
                <div>
                  <a href={`/app/fixador/${item.id}`}>{item.title}</a>
                  <p className="vj-meta">
                    {LISTEN_MODES[item.mode as ListenMode].name}, {dateTime(item.createdAt)}
                  </p>
                </div>
                <Badge tone={item.status === "done" ? "success" : "warning"}>
                  {item.status === "done" ? "Com estratégia" : "Aberto"}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
