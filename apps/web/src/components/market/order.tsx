"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { ORDER_STAGE, type OrderActionInput } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { inbox } from "../../lib/inbox";
import { dateTime, hubError, isApiFailure, money } from "../../lib/integration-hub";
import { market, type Order } from "../../lib/market";
import type { Media } from "../../lib/media";
import { ThreadView } from "../inbox/thread";
import { MediaList, MediaPicker } from "../media/media";
import { EARNING } from "./money";

const FINANCE: Record<string, string> = {
  refund_requested: "Devolução em análise pela administração.",
  refunded: "O valor foi devolvido ao cliente.",
  partially_refunded: "Parte do valor foi devolvida ao cliente.",
};

export function OrderView({ id }: { id: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [thread, setThread] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<OrderActionInput["action"] | null>(null);
  const [files, setFiles] = useState<Media[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await market.order(id);
    if (isApiFailure(res)) setError(hubError(res));
    else setOrder(res);
  }, [id]);
  useEffect(() => void load(), [load]);
  const waiting = Boolean(order?.payment);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && void load(),
      5_000,
    );
    return () => window.clearInterval(timer);
  }, [waiting, load]);

  if (!order) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando pedido" />
    );
  }

  async function act(body: OrderActionInput) {
    setBusy(true);
    setError(null);
    const res = await market.act(id, body);
    setBusy(false);
    if (isApiFailure(res)) return setError(hubError(res));
    setOrder(res);
    setForm(null);
    setFiles([]);
  }
  const stage = ORDER_STAGE[order.status as keyof typeof ORDER_STAGE];
  const client = order.role === "client";
  const { can } = order;

  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Marketplace", href: "/app/marketplace" },
          { label: "Pedidos", href: "/app/marketplace?aba=pedidos" },
          { label: order.title },
        ]}
      />
      <PageHeader
        title={order.title}
        description={`${client ? `Profissional: ${order.partner}` : `Cliente: ${order.client}`}. ${money(order.amountCents)}.`}
      />
      <p className={`vj-state vj-state-${stage?.tone ?? "neutral"}`}>
        {stage?.text ?? order.status}
      </p>
      {FINANCE[order.financialStatus] ? (
        <Alert tone="info" title={FINANCE[order.financialStatus]!} />
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}

      {can.pay ? (
        <Pay order={order} onChange={setOrder} />
      ) : !client && order.status === "pending_payment" ? (
        <Alert tone="info" title="Esperando o pagamento do cliente">
          Comece o trabalho só depois da confirmação.
        </Alert>
      ) : null}

      <div className="vj-inline-actions">
        {can.accept ? (
          <Button
            loading={busy}
            onClick={() => {
              if (window.confirm("Confirmar a entrega? O valor será liberado ao profissional."))
                void act({ action: "accept" });
            }}
          >
            Confirmar entrega
          </Button>
        ) : null}
        {can.deliver ? <Button onClick={() => setForm("deliver")}>Entregar</Button> : null}
        {can.review ? <Button onClick={() => setForm("review")}>Avaliar</Button> : null}
        {can.revise ? (
          <Button variant="secondary" onClick={() => setForm("revise")}>
            Pedir ajuste
          </Button>
        ) : null}
        {can.dispute ? (
          <Button variant="ghost" onClick={() => setForm("dispute")}>
            Abrir disputa
          </Button>
        ) : null}
        {can.cancel ? (
          <Button variant="ghost" onClick={() => setForm("cancel")}>
            Cancelar pedido
          </Button>
        ) : null}
      </div>

      {form ? (
        <form
          key={form}
          className="vj-card vj-stack vj-form-narrow"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const text = String(data.get("text") ?? "").trim();
            void act(
              form === "deliver"
                ? { action: form, description: text, mediaIds: files.map((file) => file.id) }
                : form === "review"
                  ? { action: form, rating: Number(data.get("rating")), comment: text }
                  : ({ action: form, reason: text } as OrderActionInput),
            );
          }}
        >
          {form === "review" ? (
            <label className="vj-stack" htmlFor="e-nota">
              Nota
              <Select id="e-nota" name="rating" defaultValue="5">
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} de 5
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <label className="vj-stack" htmlFor="e-texto">
            {
              {
                deliver: "O que você está entregando",
                review: "Comentário (opcional, aparece para todos)",
                revise: "O que falta ajustar",
                dispute: "Conte o que aconteceu",
                cancel: "Motivo do cancelamento",
                accept: "",
              }[form]
            }
            <Textarea
              id="e-texto"
              name="text"
              rows={4}
              maxLength={form === "review" ? 2_000 : 6_000}
              required={form !== "review"}
            />
          </label>
          {form === "deliver" ? (
            <MediaPicker value={files} onChange={setFiles} onError={setError} />
          ) : null}
          {form === "dispute" ? (
            <p className="vj-meta">
              A administração lê este texto para decidir. Não coloque dados sigilosos do caso.
            </p>
          ) : null}
          {form === "cancel" && order.paid ? (
            <p className="vj-meta">
              O pedido já foi pago: a devolução será analisada conforme as condições abaixo.
            </p>
          ) : null}
          <div className="vj-inline-actions">
            <Button type="submit" loading={busy}>
              Enviar
            </Button>
            <Button variant="ghost" onClick={() => setForm(null)}>
              Voltar
            </Button>
          </div>
        </form>
      ) : null}

      {order.deliveries.length ? (
        <section className="vj-stack" aria-labelledby="entregas">
          <h2 id="entregas" className="vj-section-title">
            Entregas
          </h2>
          {order.deliveries.map((item) => (
            <article key={item.id} className="vj-card vj-stack">
              <p className="vj-meta">{dateTime(item.deliveredAt)}</p>
              <p className="vj-prewrap">{item.description}</p>
              <MediaList items={item.attachments} />
              {item.revisionNotes ? (
                <p>
                  <strong>Ajuste pedido:</strong> {item.revisionNotes}
                </p>
              ) : null}
            </article>
          ))}
          {can.accept ? (
            <p className="vj-meta">
              Sem resposta em 7 dias, a entrega é considerada aceita. Abra uma disputa se algo não
              estiver certo.
            </p>
          ) : null}
        </section>
      ) : null}

      {order.disputes.map((item) => (
        <Alert
          key={item.id}
          tone={item.resolution ? "info" : "warning"}
          title={item.resolution ? "Disputa decidida" : "Disputa em análise"}
        >
          <p className="vj-prewrap">{item.description}</p>
          {item.resolution ? (
            <p className="vj-prewrap">
              <strong>Decisão:</strong> {item.resolution}
            </p>
          ) : null}
        </Alert>
      ))}

      {order.earning ? (
        <dl className="vj-figures">
          <div>
            <dt>Venda</dt>
            <dd>{money(order.earning.grossCents)}</dd>
          </div>
          <div>
            <dt>Taxa de pagamento</dt>
            <dd>{money(order.earning.feeCents)}</dd>
          </div>
          {order.earning.commissionCents ? (
            <div>
              <dt>Comissão</dt>
              <dd>{money(order.earning.commissionCents)}</dd>
            </div>
          ) : null}
          <div>
            <dt>{EARNING[order.earning.status]?.text}</dt>
            <dd>{money(order.earning.netCents)}</dd>
          </div>
        </dl>
      ) : null}

      <section className="vj-stack" aria-labelledby="conversa">
        <h2 id="conversa" className="vj-section-title">
          Conversa
        </h2>
        <p className="vj-meta">
          Só você e {client ? "o profissional" : "o cliente"} leem. A administração não tem acesso.
        </p>
        <ThreadView
          read={async () => {
            const res = thread ? await inbox.read(thread) : await inbox.order(id);
            if (!isApiFailure(res) && !thread) setThread(res.thread.id);
            return res;
          }}
          send={async (body, media) => {
            if (!thread) return inbox.order(id);
            return inbox.send(thread, body, media);
          }}
          remove={(messageId) => inbox.remove(messageId)}
        />
      </section>

      <details>
        <summary>Pedido e histórico</summary>
        <p className="vj-prewrap">{order.description}</p>
        {order.message ? <p className="vj-prewrap">{order.message}</p> : null}
        <ul>
          {order.events.map((item) => (
            <li key={item.id}>
              {item.label}, {dateTime(item.createdAt)}
              {item.reason ? `: ${item.reason}` : ""}
            </li>
          ))}
          <li>Pedido criado, {dateTime(order.createdAt)}</li>
        </ul>
      </details>
      <details>
        <summary>Condições de cancelamento e devolução</summary>
        <p className="vj-prewrap">{order.policy}</p>
      </details>
      <p>
        <a href="/app/mensagens?tipo=support&novo=1">Preciso de ajuda do atendimento</a>
      </p>
    </div>
  );
}

function Pay({ order, onChange }: { order: Order; onChange: (order: Order) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const { payment } = order;
  if (payment?.pixCode || payment?.invoiceUrl) {
    return (
      <section className="vj-card vj-stack vj-form-narrow" aria-labelledby="pagar">
        <h2 id="pagar" className="vj-card-title">
          Pagar {money(order.amountCents)}
        </h2>
        {payment.method === "pix" && payment.pixCode ? (
          <>
            {payment.pixImage ? (
              // biome-ignore lint/performance/noImgElement: QR Code gerado na hora.
              <img
                className="vj-pix"
                src={`data:image/png;base64,${payment.pixImage}`}
                alt="QR Code do Pix"
                width={220}
                height={220}
              />
            ) : null}
            <div>
              <Button
                onClick={() =>
                  void navigator.clipboard.writeText(payment.pixCode!).then(() => setCopied(true))
                }
              >
                {copied ? "Código copiado" : "Copiar código Pix"}
              </Button>
            </div>
          </>
        ) : (
          <div>
            <a
              className="vj-button vj-button-primary"
              href={payment.invoiceUrl!}
              target="_blank"
              rel="noopener noreferrer"
            >
              Pagar no Asaas
            </a>
          </div>
        )}
        <p className="vj-meta" role="status">
          Assim que o pagamento cair, esta página muda sozinha.
        </p>
      </section>
    );
  }
  return (
    <form
      className="vj-card vj-stack vj-form-narrow"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const document = String(form.get("document") ?? "").trim();
        setBusy(true);
        const res = await market.pay(order.id, {
          paymentMethod: form.get("method"),
          acceptPolicy: form.get("accept") === "on",
          ...(document ? { payerDocument: document } : {}),
        });
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onChange(res);
      }}
    >
      <h2 className="vj-card-title">Pagar {money(order.amountCents)}</h2>
      <label className="vj-stack" htmlFor="g-forma">
        Forma
        <Select id="g-forma" name="method">
          <option value="pix">Pix</option>
          <option value="credit_card">Cartão</option>
        </Select>
      </label>
      <label className="vj-stack" htmlFor="g-doc">
        CPF ou CNPJ (vazio usa o da sua conta)
        <Input id="g-doc" name="document" maxLength={20} autoComplete="off" />
      </label>
      <details>
        <summary>Condições de cancelamento e devolução</summary>
        <p className="vj-prewrap">{order.policy}</p>
      </details>
      <label className="vj-check">
        <input type="checkbox" name="accept" required />
        Li e aceito as condições
      </label>
      {error ? <Alert tone="error" title={error} /> : null}
      <div>
        <Button type="submit" loading={busy}>
          Continuar
        </Button>
      </div>
    </form>
  );
}
