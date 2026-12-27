"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  FormField,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { JUDGE_SKU, JURIMETRY_ROLES, PETITION_SKU } from "@verasjuris/validation";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Markdown } from "../../../../components/assistant/markdown";
import { usePage } from "../../../../components/business/use-page";
import { BuyHere, FileLinks } from "../../../../components/practice/shared";
import { practice, type StrategyCard } from "../../../../lib/practice";
import { useOrgContext } from "../../../../lib/use-org-context";

export default function JurimetryReportPage() {
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrgContext();
  return orgId ? <Report orgId={orgId} id={id} /> : <LoadingState label="Carregando" />;
}

function Report({ orgId, id }: { orgId: string; id: string }) {
  const router = useRouter();
  const load = useCallback(() => practice.judge(orgId, id), [orgId, id]);
  const { data, setData, error, busy, run, pending } = usePage(load);
  const [caseText, setCaseText] = useState("");
  if (!data) return pending;
  const act = (key: string, task: () => ReturnType<typeof practice.judge>) =>
    void run(key, task).then((res) => res && setData(res));
  const write = () => act("write", () => practice.judgeReport(orgId, id));
  const petition = () => act("petition", () => practice.judgePetition(orgId, id, caseText));
  const role = JURIMETRY_ROLES[data.role];
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Jurimetria", href: "/app/jurimetria" }, { label: data.who }]} />
      <PageHeader
        title={data.who}
        description={[role.name, data.body, data.subject].filter(Boolean).join(". ")}
      />
      {error ? <Alert tone="error" title={error} /> : null}
      <dl className="vj-figures">
        <div>
          <dt>Publicações encontradas</dt>
          <dd>{data.searched.toLocaleString("pt-BR")}</dd>
        </div>
        <div>
          <dt>Decisões para ler</dt>
          <dd>{data.sources}</dd>
        </div>
      </dl>
      {data.status === "insufficient" ? (
        <Alert tone="warning" title="Ainda não dá para mostrar um padrão">
          São precisas pelo menos {data.minimum} decisões. Nada foi cobrado. Tente sem o assunto,
          com um período maior ou com o nome como aparece nas decisões.
        </Alert>
      ) : null}
      {data.card ? <Card card={data.card} /> : null}
      {data.markdown ? (
        <>
          <FileLinks orgId={orgId} path={`judges/${id}/report`} />
          <section className="vj-card">
            <Markdown text={data.markdown} />
          </section>
          <section className="vj-stack" aria-labelledby="peticao">
            <h2 id="peticao" className="vj-section-title">
              Petição voltada a este juízo
            </h2>
            {data.petition ? (
              <>
                <FileLinks orgId={orgId} path={`judges/${id}/petition`} />
                <section className="vj-card">
                  <Markdown text={data.petition} />
                </section>
              </>
            ) : (
              <>
                {data.hasCase ? null : (
                  <FormField id="p-case" label="Conte o caso">
                    <Textarea
                      id="p-case"
                      rows={6}
                      maxLength={12000}
                      value={caseText}
                      onChange={(e) => setCaseText(e.target.value)}
                    />
                  </FormField>
                )}
                {data.petitionPaid ? (
                  <div>
                    <Button
                      loading={busy === "petition"}
                      disabled={!data.hasCase && caseText.trim().length < 40}
                      onClick={petition}
                    >
                      Escrever petição
                    </Button>
                  </div>
                ) : (
                  <BuyHere
                    orgId={orgId}
                    skus={[PETITION_SKU]}
                    onPaid={() => act("refresh", load)}
                  />
                )}
              </>
            )}
          </section>
        </>
      ) : data.status === "insufficient" ? null : data.paid ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Relatório pago</h2>
          <p>A leitura das decisões leva até três minutos.</p>
          <div>
            <Button loading={busy === "write"} onClick={write}>
              Escrever relatório
            </Button>
          </div>
        </section>
      ) : (
        <BuyHere orgId={orgId} skus={[JUDGE_SKU]} onPaid={write} />
      )}
      <p className="vj-hint">
        Mostra o que já foi decidido. Não fala da pessoa, não prevê a próxima decisão e não garante
        resultado.
      </p>
      <div>
        <Button
          variant="ghost"
          loading={busy === "delete"}
          onClick={async () => {
            if (!window.confirm("Apagar esta consulta e o relatório?")) return;
            if (await run("delete", () => practice.removeJudge(orgId, id))) {
              router.push("/app/jurimetria");
            }
          }}
        >
          Apagar
        </Button>
      </div>
    </div>
  );
}

const bare = (text: string) => text.replace(/\s*\[\d+\]/g, "");
/** O essencial para ler antes de entrar na sala. */
function Card({ card }: { card: StrategyCard }) {
  return (
    <section className="vj-strategy" aria-labelledby="card">
      <h2 id="card">{card.headline}</h2>
      <div className="vj-strategy-grid">
        {(
          [
            ["Costuma aceitar", card.works],
            ["Costuma recusar", card.avoid],
            ["Provas que pesam", card.evidence],
          ] as const
        ).map(([title, items]) =>
          items.length ? (
            <div key={title}>
              <h3>{title}</h3>
              <ul>
                {items.map((item) => (
                  <li key={item}>{bare(item)}</li>
                ))}
              </ul>
            </div>
          ) : null,
        )}
      </div>
      <h3>Como atuar</h3>
      <p className="vj-prewrap">{bare(card.approach)}</p>
      {card.tone ? <p>{bare(card.tone)}</p> : null}
    </section>
  );
}
