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
import { JUDGE_COURTS } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { usePage } from "../../../components/business/use-page";
import { StorySelect } from "../../../components/practice/shared";
import { practice } from "../../../lib/practice";
import { useOrgContext } from "../../../lib/use-org-context";

const STATUS: Record<string, [text: string, tone: "success" | "warning" | "neutral"]> = {
  found: ["Pronto para abrir", "warning"],
  insufficient: ["Pouco material, sem cobrança", "neutral"],
  ready: ["Relatório pronto", "success"],
};

export default function JudgePage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader
        title="Jurimetria do juiz"
        description="Como um juiz tem decidido o seu assunto, em PDF, com sugestão de petição."
      />
      {orgId ? <Judges orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Judges({ orgId }: { orgId: string }) {
  const load = useCallback(() => practice.judges(orgId), [orgId]);
  const { data, error, busy, run, pending } = usePage(load);
  const [story, setStory] = useState("");
  if (!data) return pending;
  return (
    <>
      {error ? <Alert tone="error" title={error} /> : null}
      {data.available ? null : (
        <Alert tone="info" title="Busca por juiz em conferência">
          Estamos confirmando a busca no Diário de Justiça. Os ministros do STJ já podem ser
          consultados. Nenhum relatório é vendido antes disso.
        </Alert>
      )}
      <form
        className="vj-card vj-stack vj-form-narrow"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = Object.fromEntries(new FormData(event.currentTarget));
          const res = await run("search", () =>
            practice.searchJudge(orgId, { ...form, ...(story ? { storyId: story } : {}) }),
          );
          if (res) window.location.assign(`/app/jurimetria/${res.id}`);
        }}
      >
        <h2 className="vj-card-title">Procurar decisões</h2>
        <FormField id="j-name" label="Nome completo do juiz" hint="Como aparece nas decisões.">
          <Input id="j-name" name="judge" required minLength={5} maxLength={120} />
        </FormField>
        <FormField id="j-court" label="Tribunal">
          <Select id="j-court" name="court" required defaultValue="">
            <option value="">Escolha</option>
            {JUDGE_COURTS.map((court) => (
              <option key={court} value={court}>
                {court}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField
          id="j-subject"
          label="Assunto"
          hint="Duas ou três palavras que aparecem nas decisões, como: plano de saúde."
        >
          <Input id="j-subject" name="subject" required minLength={3} maxLength={120} />
        </FormField>
        <StorySelect orgId={orgId} value={story} onChange={setStory} />
        <FormField id="j-case" label={story ? "Algo a acrescentar? (opcional)" : "Conte o caso"}>
          <Textarea
            id="j-case"
            name="caseText"
            rows={6}
            required={!story}
            minLength={story ? undefined : 40}
            maxLength={8000}
          />
        </FormField>
        <p className="vj-hint">
          A busca é grátis e leva até um minuto. Você vê quantas decisões há antes de pagar.
        </p>
        <div>
          <Button type="submit" loading={busy === "search"}>
            Procurar
          </Button>
        </div>
      </form>
      {data.items.length ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Suas consultas</h2>
          <ul className="vj-rows">
            {data.items.map((item) => (
              <li key={item.id}>
                <a href={`/app/jurimetria/${item.id}`}>{item.title}</a>
                <Badge tone={STATUS[item.status]?.[1] ?? "neutral"}>
                  {STATUS[item.status]?.[0]}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
