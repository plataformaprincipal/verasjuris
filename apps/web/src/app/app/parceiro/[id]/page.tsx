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
import {
  getDefaultGuide,
  officialAccess,
  renderAssistedText,
  renderAssistedUrl,
  type AssistedService,
} from "@verasjuris/validation";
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
  const service = getDefaultGuide(item.guideKey)?.services.find(
    (entry) => entry.key === item.serviceKey,
  );
  const questions = service?.questions;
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
                  className={`vj-state vj-state-${deadline.doneAt ? "success" : dueTone(deadline)}`}
                >
                  {deadline.doneAt ? "Concluído" : dueText(deadline)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {item.status !== "preparing" ? null : item.mayFile ? (
        <FileRequest item={item} service={service} onFiled={setItem} />
      ) : (
        <Alert tone="info" title="O cliente não autorizou dar entrada por ele">
          Ele mesmo envia o pedido. Você orienta e acompanha.
        </Alert>
      )}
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

function FileRequest({
  item,
  service,
  onFiled,
}: {
  item: PartnerCase;
  service: AssistedService | undefined;
  onFiled: (next: PartnerCase) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const answers = item.answers ?? {};
  const ready = service?.template ? renderAssistedText(service.template, answers) : "";
  return (
    <section className="vj-card vj-stack" aria-labelledby="entrada">
      <h2 id="entrada" className="vj-card-title">
        Dar entrada
      </h2>
      <p>{officialAccess(item.guideKey).lawyer}</p>
      {ready ? <pre className="vj-ready-text">{ready}</pre> : null}
      <div className="vj-form-actions">
        {service ? (
          <a
            className="vj-button vj-button-primary"
            href={renderAssistedUrl(service.url, answers)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir o site oficial
            <span className="vj-visually-hidden"> (abre em nova aba)</span>
          </a>
        ) : null}
        {ready ? (
          <Button
            variant="secondary"
            onClick={() => void navigator.clipboard.writeText(ready).then(() => setCopied(true))}
          >
            {copied ? "Texto copiado" : "Copiar texto"}
          </Button>
        ) : null}
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-stack vj-form-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const file = form.get("file");
          if (file instanceof File && file.size === 0) form.delete("file");
          if (file instanceof File && file.size > 4 * 1024 * 1024) {
            setError("O comprovante precisa ter até 4 MB.");
            return;
          }
          setBusy(true);
          setError(null);
          void partner.file(item.id, form).then((res) => {
            setBusy(false);
            if (isApiFailure(res)) setError(hubError(res));
            else onFiled(res.case);
          });
        }}
      >
        <FormField id="f-number" label="Número do protocolo">
          <Input id="f-number" name="protocolNumber" required minLength={3} maxLength={80} />
        </FormField>
        <FormField id="f-date" label="Data do envio">
          <Input id="f-date" name="protocolDate" type="date" required />
        </FormField>
        <FormField id="f-file" label="Comprovante, até 4 MB (opcional)">
          <Input id="f-file" name="file" type="file" accept="application/pdf,image/*" />
        </FormField>
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Entregar protocolo ao cliente
          </Button>
        </div>
      </form>
    </section>
  );
}
