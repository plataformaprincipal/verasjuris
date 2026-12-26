"use client";

import {
  Alert,
  Badge,
  Breadcrumb,
  Button,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { FILING_STATUS, SHARE_STATUS } from "@verasjuris/validation";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { usePage } from "../../../../components/business/use-page";
import { uploadOrgDocument } from "../../../../components/document-picker";
import { FilingHistory } from "../../../../components/filings/history";
import { Checkout } from "../../../../components/store/checkout";
import {
  filings,
  filingTone,
  priceText,
  type Filing,
  type FilingPayment,
} from "../../../../lib/filings";
import { dateTime, isApiFailure, money } from "../../../../lib/integration-hub";
import { store, type MyStore, type StoreProduct } from "../../../../lib/store";
import type { ApiFailure } from "../../../../lib/types";
import { useOrgContext } from "../../../../lib/use-org-context";

export default function FilingPage() {
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrgContext();
  return orgId ? (
    <FilingView key={id} orgId={orgId} id={id} />
  ) : (
    <LoadingState label="Carregando" />
  );
}

function FilingView({ orgId, id }: { orgId: string; id: string }) {
  const page = usePage(useCallback(() => filings.get(orgId, id), [orgId, id]));
  const { data: filing, setData, error, notice, busy, run, pending } = page;
  const [paying, setPaying] = useState<{ shop: MyStore; payment: FilingPayment } | null>(null);
  if (!filing) return pending;
  const act = async (key: string, task: () => Promise<Filing | ApiFailure>, done?: string) => {
    const res = await run(key, task, done);
    if (res) setData(res);
    return res !== null;
  };
  const pay = async (shareId?: string) => {
    const payment = await run("pay", () => filings.pay(orgId, id, shareId));
    const shop = payment ? await run("pay", () => store.mine(orgId)) : null;
    if (payment && shop) setPaying({ shop, payment });
  };
  const url = (documentId: string) => filings.fileUrl(orgId, id, documentId);
  const waiting = filing.files.filter((item) => !item.documentId);
  const finished = filing.status === "done" || filing.status === "cancelled";

  async function upload(label: string, file: File | undefined) {
    if (!file) return;
    await act(`file-${label}`, async () => {
      const sent = await uploadOrgDocument(orgId, file, label);
      if ("message" in sent) return { error: { code: "UPLOAD", message: sent.message } };
      return filings.attach(orgId, id, { label, documentId: sent.id });
    });
  }

  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[{ label: "Extrajudicial", href: "/app/extrajudicial" }, { label: filing.title }]}
      />
      <PageHeader title={filing.title} />
      <p>
        <Badge tone={filingTone(filing.status)}>{FILING_STATUS[filing.status]}</Badge>
        {filing.urgent ? <Badge tone="warning">Urgente</Badge> : null}
      </p>
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}

      {paying ? (
        <Checkout
          orgId={orgId}
          data={paying.shop}
          product={payable(paying.payment)}
          proposal={{
            id: paying.payment.proposalId,
            sku: "SERVICO_EXTRAJUDICIAL",
            name: paying.payment.title,
            status: "sent",
            need: "",
            amountCents: paying.payment.amountCents,
            interval: "one_time",
            limits: {},
            conditions: null,
            validUntil: null,
            createdAt: "",
          }}
          billing="monthly"
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            void act("paid", () => filings.get(orgId, id), "Pagamento confirmado");
          }}
        />
      ) : null}

      {filing.status === "quoting" ? (
        <Alert tone="info" title="A equipe está preparando o seu orçamento">
          Você recebe um aviso quando o preço chegar. Nada foi cobrado.
        </Alert>
      ) : null}
      {filing.status === "quoted" ? (
        <Accept
          filing={filing}
          busy={busy === "accept"}
          onAccept={(body) => void act("accept", () => filings.accept(orgId, id, body))}
        />
      ) : null}
      {filing.status === "awaiting_payment" && !paying ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Falta pagar para começar</h2>
          <p className="vj-plan-price">
            <strong>{money(filing.priceCents ?? 0)}</strong>
          </p>
          <div>
            <Button loading={busy === "pay"} onClick={() => void pay()}>
              Pagar
            </Button>
          </div>
        </section>
      ) : null}

      {paying
        ? null
        : filing.shares
            .filter((item) => item.status !== "waived")
            .map((share) => (
              <section key={share.id} className="vj-card vj-stack" aria-label="Percentual">
                <h2 className="vj-card-title">Percentual: {money(share.amountCents)}</h2>
                <Badge tone={share.status === "paid" ? "success" : "warning"}>
                  {SHARE_STATUS[share.status]}
                </Badge>
                <p>
                  {filing.terms?.shareBase === "property"
                    ? "Diferença sobre o valor conferido do imóvel, "
                    : `${share.shareBps / 100}% de `}
                  {money(share.baseCents)}.
                </p>
                <p className="vj-prewrap">{share.explanation}</p>
                {share.documentId ? <a href={url(share.documentId)}>Ver comprovante</a> : null}
                {share.clientNote ? <p>Sua contestação: {share.clientNote}</p> : null}
                {share.status === "proposed" ? (
                  <AnswerShare
                    busy={busy === share.id}
                    onAnswer={(body) =>
                      void act(share.id, () => filings.answer(orgId, id, share.id, body))
                    }
                  />
                ) : null}
                {share.status === "awaiting_payment" ? (
                  <div>
                    <Button loading={busy === "pay"} onClick={() => void pay(share.id)}>
                      Pagar
                    </Button>
                  </div>
                ) : null}
              </section>
            ))}

      {filing.protocol ? (
        <section className="vj-card">
          <h2 className="vj-card-title">Protocolo {filing.protocol}</h2>
          <p>{filing.office}</p>
        </section>
      ) : null}

      {filing.files.length || !finished ? (
        <section className="vj-card vj-stack" aria-labelledby="documentos">
          <h2 id="documentos" className="vj-card-title">
            Documentos
          </h2>
          <p className="vj-hint">Ficam guardados com criptografia. PDF ou imagem.</p>
          <ul className="vj-rows">
            {filing.files.map((item) => (
              <li key={item.label}>
                <span>{item.label}</span>
                <span className="vj-inline-actions">
                  {item.documentId ? <a href={url(item.documentId)}>Ver</a> : null}
                  {finished ? null : (
                    <Upload
                      label={item.documentId ? "Trocar" : "Enviar"}
                      name={item.label}
                      busy={busy === `file-${item.label}`}
                      onFile={(file) => void upload(item.label, file)}
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
          {finished ? null : (
            <div className="vj-inline-actions">
              <Upload
                label="Enviar outro arquivo"
                name="outro arquivo"
                busy={busy?.startsWith("file-extra") ?? false}
                onFile={(file) =>
                  file && void upload(file.name.replace(/\.[^.]+$/, "").slice(0, 150), file)
                }
              />
              {filing.status === "documents" && waiting.length < filing.files.length ? (
                <Button
                  variant="secondary"
                  loading={busy === "send"}
                  onClick={() => void act("send", () => filings.sendDocuments(orgId, id))}
                >
                  Não tenho os outros, pode conferir
                </Button>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {filing.acceptedAt ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Procuração</h2>
          <p>
            Você já autorizou a equipe aqui. Se o cartório ou o órgão pedir assinatura, assine este
            arquivo no gov.br ou no cartório e envie em Documentos.
          </p>
          <a href={filings.mandateUrl(orgId, id)}>Baixar procuração em PDF</a>
        </section>
      ) : null}

      {filing.status === "cancelled" ? null : (
        <form
          className="vj-card vj-stack"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const text = String(new FormData(form).get("text"));
            void act("note", () => filings.note(orgId, id, text), "Mensagem enviada").then(
              (ok) => ok && form.reset(),
            );
          }}
        >
          <FormField
            id="p-note"
            label={filing.status === "requirement" ? "Responder à exigência" : "Falar com a equipe"}
          >
            <Textarea id="p-note" name="text" rows={3} required minLength={2} maxLength={3000} />
          </FormField>
          <div>
            <Button type="submit" variant="secondary" loading={busy === "note"}>
              Enviar
            </Button>
          </div>
        </form>
      )}

      <FilingHistory filing={filing} fileUrl={url} />
      {["quoting", "quoted", "awaiting_payment"].includes(filing.status) ? (
        <div>
          <Button
            variant="ghost"
            loading={busy === "cancel"}
            onClick={() => void act("cancel", () => filings.cancel(orgId, id))}
          >
            Cancelar pedido
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** O pedido vira um item da loja só para reaproveitar o mesmo pagamento. */
const payable = (payment: FilingPayment): StoreProduct => ({
  sku: "SERVICO_EXTRAJUDICIAL",
  name: payment.title,
  description: "",
  type: "filing",
  target: null,
  monthlyCents: null,
  yearlyCents: null,
  oneTimeCents: payment.amountCents,
  credits: null,
  proposal: false,
  limits: [],
  free: false,
  available: true,
  canBuy: true,
});

function Upload({
  label,
  name,
  busy,
  onFile,
}: {
  label: string;
  name: string;
  busy: boolean;
  onFile: (file: File | undefined) => void;
}) {
  return (
    <label className="vj-button vj-button-secondary" aria-disabled={busy}>
      {busy ? "Enviando" : label}
      <input
        type="file"
        aria-label={`${label}: ${name}`}
        className="vj-visually-hidden"
        accept="application/pdf,image/jpeg,image/png"
        disabled={busy}
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </label>
  );
}

function Accept({
  filing,
  busy,
  onAccept,
}: {
  filing: Filing;
  busy: boolean;
  onAccept: (body: unknown) => void;
}) {
  const { terms } = filing;
  const share = terms && terms.shareBase !== "none" && terms.shareBps > 0;
  return (
    <form
      className="vj-card vj-stack vj-form-narrow"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onAccept({
          signerName: form.get("name"),
          signerDocument: form.get("document"),
          termsAccepted: form.get("terms") === "on",
          filingAuthorized: form.get("mandate") === "on",
        });
      }}
    >
      <h2 className="vj-card-title">Confira antes de aceitar</h2>
      <ul>
        <li>
          Para começar:{" "}
          <strong>{filing.priceCents ? money(filing.priceCents) : "nada a pagar"}</strong>
          {terms?.discountBps ? `, já com ${terms.discountBps / 100}% de desconto` : ""}
        </li>
        {share && terms.shareBase !== "property" ? (
          <li>
            Só se der resultado: {priceText({ ...terms, fixedCents: 0 })}. Você confere a conta
            antes de pagar.
          </li>
        ) : null}
        <li>
          Taxas oficiais à parte
          {filing.officialFeesCents ? `, perto de ${money(filing.officialFeesCents)}` : ""}.
        </li>
        <li>Entrada em até {filing.dueDays} dias depois dos documentos.</li>
        <li>O resultado depende do cartório ou do órgão. Erro nosso é refeito sem custo.</li>
        {terms?.professional === "advogado" ? (
          <li>O advogado faz contrato próprio e recebe direto de você.</li>
        ) : null}
      </ul>
      {filing.freeOfficial ? (
        <p className="vj-hint">Você também pode fazer este pedido de graça no canal oficial.</p>
      ) : null}
      {filing.quoteNote ? <p className="vj-prewrap">{filing.quoteNote}</p> : null}
      {filing.quoteValidUntil ? (
        <p className="vj-hint">Preço válido até {dateTime(filing.quoteValidUntil)}.</p>
      ) : null}
      <FormField id="a-name" label="Seu nome completo ou da empresa">
        <Input id="a-name" name="name" required minLength={5} maxLength={120} autoComplete="name" />
      </FormField>
      <FormField id="a-doc" label="CPF ou CNPJ">
        <Input id="a-doc" name="document" required inputMode="numeric" maxLength={20} />
      </FormField>
      <label className="vj-check">
        <input type="checkbox" name="terms" required />
        <span>Li e aceito o preço e as condições</span>
      </label>
      <label className="vj-check">
        <input type="checkbox" name="mandate" required />
        <span>Autorizo a equipe a dar entrada e acompanhar este pedido em meu nome</span>
      </label>
      <div>
        <Button type="submit" loading={busy}>
          Aceitar
        </Button>
      </div>
    </form>
  );
}

function AnswerShare({ busy, onAnswer }: { busy: boolean; onAnswer: (body: unknown) => void }) {
  const [contest, setContest] = useState(false);
  return contest ? (
    <form
      className="vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        onAnswer({ accept: false, reason: new FormData(event.currentTarget).get("reason") });
      }}
    >
      <FormField id="s-reason" label="O que está errado?">
        <Textarea id="s-reason" name="reason" rows={3} required minLength={5} maxLength={2000} />
      </FormField>
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Enviar contestação
        </Button>
        <Button type="button" variant="ghost" onClick={() => setContest(false)}>
          Voltar
        </Button>
      </div>
    </form>
  ) : (
    <div className="vj-inline-actions">
      <Button loading={busy} onClick={() => onAnswer({ accept: true })}>
        O valor está certo
      </Button>
      <Button variant="secondary" onClick={() => setContest(true)}>
        Contestar
      </Button>
    </div>
  );
}
