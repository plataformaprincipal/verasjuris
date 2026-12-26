"use client";

import { Alert, Breadcrumb, Button, LoadingState, PageHeader, Textarea } from "@verasjuris/ui";
import { findLegalArea } from "@verasjuris/validation";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CaseAreas } from "../../../components/cases/areas";
import { MicButton } from "../../../components/cases/mic";
import { cases, STORY_STATUS, type StorySummary } from "../../../lib/cases";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

export default function MyCasesPage() {
  const { orgId } = useOrgContext();
  const router = useRouter();
  const [items, setItems] = useState<StorySummary[]>([]);
  const [text, setText] = useState("");
  const [topic, setTopic] = useState<{ area: string; case: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const area = findLegalArea(query.get("area"));
    const chosen = area?.cases.find((item) => item.key === query.get("caso"));
    setTopic(area ? { area: area.key, case: chosen?.key ?? null } : null);
  }, []);
  useEffect(() => {
    if (!orgId) return;
    void cases.list(orgId).then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setItems(res.items);
    });
  }, [orgId]);
  if (!orgId) return <LoadingState label="Carregando" />;
  const area = findLegalArea(topic?.area);
  const chosen = area?.cases.find((item) => item.key === topic?.case);
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Conte seu caso" }]} />
      <PageHeader
        title="Conte seu caso"
        description="Conte uma vez, do seu jeito. Nós organizamos e mostramos os caminhos."
      />
      {area?.urgent ? (
        <Alert tone="warning" title="Antes de tudo">
          {area.urgent}
        </Alert>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-card vj-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          const res = await cases.create(orgId, {
            text,
            ...(topic ? { areaKey: topic.area } : {}),
            ...(topic?.case ? { caseKey: topic.case } : {}),
          });
          if (isApiFailure(res)) {
            setBusy(false);
            setError(hubError(res));
          } else router.push(`/app/meu-caso/${res.story.id}`);
        }}
      >
        {area ? (
          <p>
            Assunto: <strong>{[area.name, chosen?.name].filter(Boolean).join(", ")}</strong>.{" "}
            <button type="button" className="vj-link-button" onClick={() => setTopic(null)}>
              Tirar
            </button>
          </p>
        ) : null}
        <label className="vj-stack" htmlFor="c-texto">
          O que aconteceu?
          <Textarea
            id="c-texto"
            rows={8}
            required
            minLength={30}
            maxLength={12_000}
            value={text}
            placeholder="Quem, o quê, quando e quanto. Escreva o que você lembrar."
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <div className="vj-inline-actions">
          <Button type="submit" loading={busy}>
            Organizar meu caso
          </Button>
          <MicButton
            orgId={orgId}
            onError={setError}
            onText={(spoken) => setText((now) => [now, spoken].filter(Boolean).join(" "))}
          />
        </div>
        <p className="vj-hint">
          Grátis. Só você vê o relato, que fica guardado com criptografia. Falar usa créditos de IA.
        </p>
      </form>
      {items.length ? (
        <section className="vj-hub-group" aria-labelledby="meus">
          <h2 id="meus">Meus casos</h2>
          <ul className="vj-plain-list">
            {items.map((item) => (
              <li key={item.id}>
                <a className="vj-hub-tile vj-row-link" href={`/app/meu-caso/${item.id}`}>
                  <strong>{item.title}</strong>
                  <span className="vj-hub-tile-foot">
                    <span className={`vj-state vj-state-${STORY_STATUS[item.status][1]}`}>
                      {STORY_STATUS[item.status][0]}
                    </span>
                    {item.area ? <span className="vj-mode">{item.area}</span> : null}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <CaseAreas />
    </div>
  );
}
