"use client";

import { Alert, Breadcrumb, Button, LoadingState, PageHeader } from "@verasjuris/ui";
import { JUDGE_SKU } from "@verasjuris/validation";
import { useParams, useRouter } from "next/navigation";
import { useCallback } from "react";
import { Markdown } from "../../../../components/assistant/markdown";
import { usePage } from "../../../../components/business/use-page";
import { BuyHere, FileLinks } from "../../../../components/practice/shared";
import { practice } from "../../../../lib/practice";
import { useOrgContext } from "../../../../lib/use-org-context";

export default function JudgeReportPage() {
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrgContext();
  return orgId ? <Report orgId={orgId} id={id} /> : <LoadingState label="Carregando" />;
}

function Report({ orgId, id }: { orgId: string; id: string }) {
  const router = useRouter();
  const load = useCallback(() => practice.judge(orgId, id), [orgId, id]);
  const { data, setData, error, busy, run, pending } = usePage(load);
  if (!data) return pending;
  const write = () =>
    void run("write", () => practice.judgeReport(orgId, id)).then((res) => res && setData(res));
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[{ label: "Jurimetria do juiz", href: "/app/jurimetria" }, { label: data.judge }]}
      />
      <PageHeader title={data.judge} description={`${data.court}. ${data.subject}`} />
      {error ? <Alert tone="error" title={error} /> : null}
      <dl className="vj-figures">
        <div>
          <dt>Publicações com este nome</dt>
          <dd>{data.searched}</dd>
        </div>
        <div>
          <dt>Decisões sobre o assunto</dt>
          <dd>{data.sources}</dd>
        </div>
      </dl>
      {data.status === "insufficient" ? (
        <Alert tone="warning" title="Ainda não dá para mostrar um entendimento">
          São precisas pelo menos {data.minimum} decisões. Nada foi cobrado. Tente o nome completo
          como aparece nas decisões, ou um assunto com menos palavras.
        </Alert>
      ) : null}
      {data.markdown ? (
        <>
          <FileLinks orgId={orgId} kind="judges" id={id} />
          <section className="vj-card">
            <Markdown text={data.markdown} />
          </section>
        </>
      ) : data.status === "insufficient" ? null : data.paid ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Relatório pago</h2>
          <p>A leitura das decisões leva até dois minutos.</p>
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
        Só usamos decisões públicas. O relatório mostra o que já foi decidido, não fala da pessoa do
        juiz e não garante resultado.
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
