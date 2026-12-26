"use client";

import { Alert, Button, FormField, Input, Select } from "@verasjuris/ui";
import { INTERVAL_TEXT, STUDY_INSTITUTION_MIN, type StoreInterval } from "@verasjuris/validation";
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import {
  store,
  type MyStore,
  type Proposal,
  type StoreOrder,
  type StoreProduct,
} from "../../lib/store";
import type { Billing } from "./plan-grid";

const newKey = () => `loja-${crypto.randomUUID()}`;

export function Checkout({
  orgId,
  data,
  product,
  billing,
  proposal = null,
  discountBps = 0,
  onClose,
  onPaid,
}: {
  orgId: string;
  data: MyStore;
  product: StoreProduct;
  billing: Billing;
  /** Preço e período combinados; nada muda no pagamento. */
  proposal?: Proposal | null;
  /** Desconto do plano Estudante nas trilhas. O servidor confere de novo. */
  discountBps?: number;
  onClose: () => void;
  onPaid: () => void;
}) {
  const recurring = proposal ? proposal.interval !== "one_time" : product.oneTimeCents === null;
  const [interval, setInterval_] = useState<StoreInterval>(
    proposal ? (proposal.interval as StoreInterval) : product.yearlyCents ? billing : "monthly",
  );
  const campus = product.sku === "STUDY_INSTITUICAO";
  const [least, most] = campus ? [STUDY_INSTITUTION_MIN, 5_000] : [1, 50];
  const [quantity, setQuantity] = useState(String(least));
  const [method, setMethod] = useState("pix");
  const [installments, setInstallments] = useState(1);
  const [name, setName] = useState(data.payer.name);
  const [document, setDocument] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<StoreOrder | null>(null);
  const [key, setKey] = useState(newKey);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const unit = proposal?.amountCents
    ? proposal.amountCents
    : recurring
      ? interval === "yearly"
        ? product.yearlyCents!
        : product.monthlyCents!
      : product.oneTimeCents!;
  const units = Math.trunc(Number(quantity)) || 0;
  const total = Math.round((unit * units * (10_000 - discountBps)) / 10_000);
  const parcels = recurring
    ? 1
    : Math.min(data.maxInstallments, Math.floor(total / Math.max(1, data.minInstallmentCents)));
  const countable =
    !proposal &&
    (product.type === "addon" ||
      product.type === "ai_credit_pack" ||
      ["SRV_TREINAMENTO", "STUDY_ENT_AREA", "STUDY_INSTITUICAO"].includes(product.sku));

  async function buy() {
    setBusy(true);
    setError(null);
    const res = await store.buy(orgId, {
      sku: product.sku,
      ...(proposal ? { proposalId: proposal.id } : {}),
      interval: recurring ? interval : "one_time",
      quantity: units,
      paymentMethod: method,
      installments: method === "credit_card" ? installments : 1,
      payerName: name,
      payerDocument: document,
      acceptTerms: accepted,
      idempotencyKey: key,
    });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      setKey(newKey());
    } else setOrder(res);
  }

  if (order) return <PayOrder orgId={orgId} initial={order} onPaid={onPaid} onClose={onClose} />;
  return (
    <section className="vj-card vj-stack vj-form-narrow" aria-labelledby="checkout">
      <h2 id="checkout" className="vj-card-title" tabIndex={-1} ref={heading}>
        {product.name}
      </h2>
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void buy();
        }}
      >
        {recurring && product.yearlyCents && !proposal ? (
          <FormField id="ck-interval" label="Cobrança">
            <Select
              id="ck-interval"
              value={interval}
              onChange={(e) => setInterval_(e.target.value as StoreInterval)}
            >
              <option value="monthly">{money(product.monthlyCents!)} por mês</option>
              <option value="yearly">{money(product.yearlyCents)} por ano</option>
            </Select>
          </FormField>
        ) : null}
        {countable ? (
          <FormField
            id="ck-qty"
            label={campus ? "Alunos" : product.sku === "STUDY_ENT_AREA" ? "Áreas" : "Quantidade"}
          >
            <Input
              id="ck-qty"
              type="number"
              min={least}
              max={most}
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </FormField>
        ) : null}
        <FormField
          id="ck-method"
          label="Como pagar"
          hint={
            method === "credit_card"
              ? "Você digita o cartão na página segura do Asaas. O VerasJuris não vê os números."
              : recurring
                ? "A cada período você recebe um novo Pix por e-mail."
                : undefined
          }
        >
          <Select id="ck-method" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="pix">Pix</option>
            <option value="credit_card">Cartão de crédito</option>
            {data.boletoEnabled ? <option value="boleto">Boleto</option> : null}
          </Select>
        </FormField>
        {method === "credit_card" && parcels > 1 ? (
          <FormField id="ck-parcels" label="Parcelas">
            <Select
              id="ck-parcels"
              value={String(installments)}
              onChange={(e) => setInstallments(Number(e.target.value))}
            >
              {Array.from({ length: parcels }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n} de {money(Math.ceil(total / n))}
                </option>
              ))}
            </Select>
          </FormField>
        ) : null}
        <FormField id="ck-name" label="Nome de quem paga">
          <Input
            id="ck-name"
            required
            minLength={3}
            maxLength={120}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
        <FormField
          id="ck-doc"
          label="CPF ou CNPJ"
          hint={
            data.payer.documentLast4
              ? `Deixe vazio para usar o final ${data.payer.documentLast4}.`
              : "Obrigatório para emitir a cobrança."
          }
        >
          <Input
            id="ck-doc"
            inputMode="numeric"
            required={!data.payer.documentLast4}
            maxLength={20}
            value={document}
            onChange={(e) => setDocument(e.target.value)}
          />
        </FormField>
        <p className="vj-plan-price">
          Total: <strong>{money(total)}</strong>
          {discountBps ? `, com ${discountBps / 100}% de desconto do plano Estudante` : ""}
          {recurring ? ` ${INTERVAL_TEXT[interval]}` : ""}
        </p>
        <details>
          <summary>Cancelamento e reembolso</summary>
          <p>{data.refundPolicy}</p>
        </details>
        <label className="vj-check">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
          />
          <span>
            {recurring
              ? "Li as condições e autorizo a cobrança a cada período até eu cancelar"
              : "Li e aceito as condições"}
          </span>
        </label>
        <div className="vj-form-actions">
          <Button type="submit" loading={busy} disabled={!accepted}>
            Ir para o pagamento
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Voltar
          </Button>
        </div>
      </form>
    </section>
  );
}

export function PayOrder({
  orgId,
  initial,
  onPaid,
  onClose,
}: {
  orgId: string;
  initial: StoreOrder;
  onPaid: () => void;
  onClose: () => void;
}) {
  const [order, setOrder] = useState(initial);
  const [copied, setCopied] = useState(false);
  const waiting = order.status === "pending_payment";
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      if (window.document.hidden) return;
      void store.order(orgId, order.id).then((res) => {
        if (isApiFailure(res)) return;
        setOrder(res);
        if (res.status === "paid") onPaid();
      });
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [waiting, orgId, order.id, onPaid]);

  if (order.status === "paid") {
    return (
      <Alert tone="success" title="Pagamento confirmado">
        {order.title} já está liberado. <a href="/app/servicos">Ver serviços contratados</a>
      </Alert>
    );
  }
  if (!waiting) return <Alert tone="error" title="Este pagamento não foi concluído" />;
  return (
    <section className="vj-card vj-stack vj-form-narrow" aria-labelledby="pagar">
      <h2 id="pagar" className="vj-card-title">
        {order.title}: {money(order.totalCents)}
      </h2>
      {order.pixCode ? (
        <>
          {order.pixImage ? (
            <img
              className="vj-pix"
              src={`data:image/png;base64,${order.pixImage}`}
              alt="QR Code do Pix"
              width={220}
              height={220}
            />
          ) : null}
          <p>Abra o app do banco e leia o código, ou copie e cole.</p>
          <div className="vj-form-actions">
            <Button
              onClick={() =>
                void navigator.clipboard.writeText(order.pixCode!).then(() => setCopied(true))
              }
            >
              {copied ? "Código copiado" : "Copiar código Pix"}
            </Button>
          </div>
        </>
      ) : order.invoiceUrl ? (
        <div className="vj-form-actions">
          <a
            className="vj-button vj-button-primary"
            href={order.invoiceUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Pagar no Asaas <ExternalLink size={16} aria-hidden="true" />
          </a>
        </div>
      ) : (
        <p role="status">Preparando a cobrança. Leva alguns segundos.</p>
      )}
      <p className="vj-hint" role="status">
        Assim que o pagamento for confirmado, esta tela muda sozinha. Pode fechar: a cobrança fica
        guardada em Assinatura.
      </p>
      <div>
        <Button variant="ghost" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </section>
  );
}
