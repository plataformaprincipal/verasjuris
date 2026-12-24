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
} from "@verasjuris/ui";
import { getDefaultGuide } from "@verasjuris/validation";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dueText, dueTone, formatDate, partner, type PartnerCase } from "../../../../lib/assisted";
import { hubError, isApiFailure } from "../../../../lib/integration-hub";

export default function PartnerCasePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [item, setItem] = useState<PartnerCase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void partner.case(id).then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setItem(res.case);
    });
  }, [id]);

  if (!item) {
    return error ? (
      <ErrorState title="Não foi possível abrir">
        {error} <a href="/app/parceiro">Voltar ao painel</a>
      </ErrorState>
    ) : (
      <LoadingState label="Abrindo caso" />
    );
  }
  const questions = getDefaultGuide(item.guideKey)?.services.find(
    (service) => service.key === item.serviceKey,
  )?.questions;
  const answers = Object.entries(item.answers ?? {});

  async function close() {
    if (!window.confirm("Encerrar o caso? Você perde o acesso aos documentos.")) return;
    setBusy(true);
    setError(null);
    const cents = Math.round(Number(fee.replace(/\./g, "").replace(",", ".") || 0) * 100);
    const res = await partner.close(id, Number.isFinite(cents) ? cents : 0);
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else router.push("/app/parceiro");
  }

  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Painel", href: "/app" },
          { label: "Painel do parceiro", href: "/app/parceiro" },
          { label: item.client.name },
        ]}
      />
      <PageHeader
        title={item.client.name}
        description={`${item.title}. ${item.area}, ${item.state}.`}
      />
      {error ? <Alert tone="error" title={error} /> : null}
      <section className="vj-card vj-stack" aria-labelledby="contato">
        <h2 id="contato" className="vj-card-title">
          Contato
        </h2>
        <p>
          <a href={`mailto:${item.client.email}`}>{item.client.email}</a>
        </p>
        <p>{item.summary}</p>
        {item.protocolNumber ? (
          <p>
            Protocolo {item.protocolNumber}, de {formatDate(item.protocolDate!)}.
          </p>
        ) : null}
      </section>
      {item.sharesDocuments ? null : (
        <Alert tone="info" title="O cliente não autorizou respostas e documentos">
          Combine com ele por e-mail.
        </Alert>
      )}
      {answers.length > 0 ? (
        <section className="vj-card vj-stack" aria-labelledby="respostas">
          <h2 id="respostas" className="vj-card-title">
            Respostas do cliente
          </h2>
          <dl className="vj-answers">
            {answers.map(([key, value]) => (
              <div key={key}>
                <dt>{questions?.find((question) => question.key === key)?.label ?? key}</dt>
                <dd>{/^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDate(value) : value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      {item.documents.length > 0 ? (
        <section className="vj-card vj-stack" aria-labelledby="docs">
          <h2 id="docs" className="vj-card-title">
            Documentos
          </h2>
          <ul className="vj-sources">
            {item.documents.map((file) => (
              <li key={file.id}>
                <a href={partner.documentUrl(item.id, file.id)}>{file.title}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {item.deadlines.length > 0 ? (
        <section className="vj-card vj-stack" aria-labelledby="prazos">
          <h2 id="prazos" className="vj-card-title">
            Prazos
          </h2>
          <ul className="vj-checklist">
            {item.deadlines.map((deadline) => (
              <li key={deadline.id}>
                <span>{deadline.label}</span>
                <span
                  className={`vj-state vj-state-${deadline.doneAt ? "success" : dueTone(deadline.dueOn)}`}
                >
                  {deadline.doneAt ? "Concluído" : dueText(deadline.dueOn)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="vj-card" aria-labelledby="encerrar">
        <form
          className="vj-stack vj-form-narrow"
          onSubmit={(event) => {
            event.preventDefault();
            void close();
          }}
        >
          <h2 id="encerrar" className="vj-card-title">
            Encerrar caso
          </h2>
          <FormField id="fee" label="Honorários recebidos, em reais (opcional)">
            <Input
              id="fee"
              inputMode="decimal"
              placeholder="0,00"
              pattern="[0-9.]*(,[0-9]{1,2})?"
              title="Use vírgula para os centavos"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
            />
          </FormField>
          <div className="vj-form-actions">
            <Button type="submit" variant="secondary" loading={busy}>
              Encerrar caso
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
