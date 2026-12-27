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
import {
  bodiesFor,
  BODY_GROUPS,
  JURIMETRY_ROLES,
  type BodyGroup,
  type JurimetryRole,
} from "@verasjuris/validation";
import { useCallback, useMemo, useState } from "react";
import { usePage } from "../../../components/business/use-page";
import { StorySelect } from "../../../components/practice/shared";
import { STATES } from "../../../lib/market";
import { practice } from "../../../lib/practice";
import { useOrgContext } from "../../../lib/use-org-context";

const STATUS: Record<string, [text: string, tone: "success" | "warning" | "neutral"]> = {
  found: ["Pronto para abrir", "warning"],
  insufficient: ["Pouco material, sem cobrança", "neutral"],
  ready: ["Relatório pronto", "success"],
};

export default function JurimetryPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader
        title="Jurimetria"
        description="Como decide, o que aceita e como se preparar. Só com decisões públicas."
      />
      {orgId ? <Profiles orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Profiles({ orgId }: { orgId: string }) {
  const load = useCallback(() => practice.judges(orgId), [orgId]);
  const { data, error, busy, run, pending } = usePage(load);
  const [role, setRole] = useState<JurimetryRole>("juiz");
  const [body, setBody] = useState("");
  const [story, setStory] = useState("");
  const bodies = useMemo(() => bodiesFor(role), [role]);
  if (!data) return pending;
  const lawyer = role === "advogado";
  const chosen = bodies.find((item) => item.key === body);
  const off = (key: string) => data.available[key] === false;
  return (
    <>
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-card vj-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = Object.fromEntries(new FormData(event.currentTarget));
          const res = await run("search", () =>
            practice.searchJudge(orgId, { ...form, ...(story ? { storyId: story } : {}) }),
          );
          if (res) window.location.assign(`/app/jurimetria/${res.id}`);
        }}
      >
        <h2 className="vj-card-title">Quem você quer conhecer?</h2>
        <div className="vj-filters">
          <label htmlFor="j-role">
            Papel
            <Select
              id="j-role"
              name="role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value as JurimetryRole);
                setBody("");
              }}
            >
              {Object.entries(JURIMETRY_ROLES).map(([key, item]) => (
                <option key={key} value={key}>
                  {item.name}
                </option>
              ))}
            </Select>
          </label>
          <label htmlFor="j-body">
            Órgão
            <Select
              id="j-body"
              name="body"
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
            >
              <option value="">Escolha</option>
              {(Object.entries(BODY_GROUPS) as Array<[BodyGroup, string]>).map(([group, name]) => {
                const items = bodies.filter((item) => item.group === group);
                return items.length ? (
                  <optgroup key={group} label={name}>
                    {items.map((item) => (
                      <option key={item.key} value={item.key} disabled={off(item.key)}>
                        {item.name}
                        {off(item.key) ? ", em conferência" : ""}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </Select>
          </label>
          {lawyer ? (
            <>
              <label htmlFor="j-oab">
                Número da OAB
                <Input id="j-oab" name="oab" required maxLength={8} placeholder="Ex.: 12345" />
              </label>
              <label htmlFor="j-uf">
                Estado da OAB
                <Select id="j-uf" name="oabUf" required defaultValue="">
                  <option value="">Escolha</option>
                  {STATES.map((uf) => (
                    <option key={uf} value={uf}>
                      {uf}
                    </option>
                  ))}
                </Select>
              </label>
            </>
          ) : (
            <label htmlFor="j-name">
              Nome completo
              <Input
                id="j-name"
                name="name"
                required
                minLength={5}
                maxLength={120}
                placeholder="Como aparece nas decisões"
              />
            </label>
          )}
          <label htmlFor="j-subject">
            Assunto (opcional)
            <Input
              id="j-subject"
              name="subject"
              maxLength={120}
              placeholder="Ex.: plano de saúde"
            />
          </label>
          <label htmlFor="j-months">
            Período
            <Select id="j-months" name="months" defaultValue="12">
              <option value="6">Últimos 6 meses</option>
              <option value="12">Último ano</option>
              <option value="24">Últimos 2 anos</option>
              <option value="36">Últimos 3 anos</option>
            </Select>
          </label>
        </div>
        {chosen?.source === "web" ? (
          <p className="vj-hint">
            Este órgão não tem serviço de dados. A busca é feita no site oficial, e o relatório vem
            sem estatística do órgão.
          </p>
        ) : null}
        <StorySelect orgId={orgId} value={story} onChange={setStory} />
        <FormField id="j-case" label="Seu caso (opcional, melhora a estratégia)">
          <Textarea id="j-case" name="caseText" rows={4} maxLength={8000} />
        </FormField>
        <div>
          <Button type="submit" loading={busy === "search"}>
            Procurar
          </Button>
        </div>
        <p className="vj-hint">
          A busca é grátis e leva até um minuto. Você vê quantas decisões há antes de pagar.
        </p>
      </form>
      {data.items.length ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Suas consultas</h2>
          <ul className="vj-rows">
            {data.items.map((item) => (
              <li key={item.id}>
                <div>
                  <a href={`/app/jurimetria/${item.id}`}>{item.title}</a>
                  <p className="vj-meta">
                    {JURIMETRY_ROLES[item.mode as JurimetryRole]?.name}, {item.sources} decisões
                  </p>
                </div>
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
