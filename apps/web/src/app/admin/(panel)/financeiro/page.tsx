"use client";

import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { dateTime, hubError, isApiFailure, money } from "../../../../lib/integration-hub";
import {
  financeAdmin,
  METHOD_LABEL,
  ORDER_STATUS,
  type AdminOrder,
  type FinanceOverview,
} from "../../../../lib/store";

export default function AdminFinancePage() {
  const [data, setData] = useState<FinanceOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void financeAdmin.overview().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setData(res);
    });
  }, []);

  async function run(
    key: string,
    action: () => ReturnType<typeof financeAdmin.overview>,
    done: string,
  ) {
    setBusy(key);
    setError(null);
    setNotice(null);
    const res = await action();
    setBusy(null);
    if (isApiFailure(res)) setError(hubError(res));
    else {
      setData(res);
      setNotice(done);
    }
  }

  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando financeiro" />
    );
  }
  const { sales, month } = data;
  const real = sales.diagnostic?.environment === "production";
  return (
    <div className="vj-hub">
      <PageHeader title="Financeiro" description="Vendas da plataforma, recebidas no seu Asaas." />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}

      <section className="vj-card vj-stack" aria-labelledby="vendas">
        <h2 id="vendas" className="vj-card-title">
          {sales.open ? "Vendas abertas" : "Vendas fechadas"}
        </h2>
        {!sales.configured ? (
          <Alert tone="warning" title="O Asaas não está ligado">
            Confira na Vercel: PAYMENT_PROVIDER=asaas, ASAAS_API_KEY e PAYMENTS_LIVE=1.
          </Alert>
        ) : null}
        {sales.diagnostic ? (
          <>
            <ul className="vj-rows">
              {sales.diagnostic.checks.map((item) => (
                <li key={item.key}>
                  <div>
                    <strong>{item.label}</strong>
                    <p className="vj-meta">{item.detail}</p>
                  </div>
                  <span className={`vj-state vj-state-${item.ok ? "success" : "error"}`}>
                    {item.ok ? "Certo" : "Resolver"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="vj-hint">
              Conferido em {dateTime(sales.diagnostic.checkedAt)}. A conferência só lê dados, não
              cria cobrança.
            </p>
          </>
        ) : (
          <p>Confira a conta antes de abrir as vendas. A conferência não cria cobrança.</p>
        )}
        <div className="vj-form-actions">
          <Button
            variant={sales.ready ? "secondary" : "primary"}
            loading={busy === "check"}
            disabled={!sales.configured}
            onClick={() =>
              void run("check", () => financeAdmin.check(false), "Conferência concluída.")
            }
          >
            Conferir Asaas
          </Button>
          <Button
            variant="secondary"
            loading={busy === "hook"}
            disabled={!sales.configured}
            onClick={() =>
              void run("hook", () => financeAdmin.check(true), "Avisos de pagamento ligados.")
            }
          >
            Ligar avisos
          </Button>
          {sales.open ? (
            <Button
              variant="ghost"
              loading={busy === "sales"}
              onClick={() => {
                if (
                  window.confirm(
                    "Fechar as vendas? Quem já assina continua, e as renovações também.",
                  )
                )
                  void run("sales", () => financeAdmin.sales(false), "Vendas fechadas.");
              }}
            >
              Fechar vendas
            </Button>
          ) : (
            <Button
              loading={busy === "sales"}
              disabled={!sales.ready}
              onClick={() => {
                if (
                  window.confirm(
                    real
                      ? "Abrir as vendas? A partir de agora, as cobranças são reais e caem no seu Asaas."
                      : "Abrir as vendas em ambiente de teste? Nenhuma cobrança será real.",
                  )
                )
                  void run("sales", () => financeAdmin.sales(true), "Vendas abertas.");
              }}
            >
              Abrir vendas
            </Button>
          )}
        </div>
      </section>

      <section className="vj-card vj-stack" aria-labelledby="mes">
        <h2 id="mes" className="vj-card-title">
          Este mês
        </h2>
        <dl className="vj-figures">
          {(
            [
              ["Recebido", money(month.grossCents)],
              ["Taxas do Asaas", money(month.feesCents)],
              ["Devolvido", money(month.refundedCents)],
              ["Líquido", money(month.netCents)],
              ["Receita mensal recorrente", money(Math.round(data.recurringCents))],
              ["Assinaturas ativas", String(data.activeSubscriptions)],
              ["Aguardando pagamento", String(data.pendingOrders)],
              ["Contestações abertas", String(data.openDisputes)],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {data.failedEvents > 0 ? (
          <Alert tone="warning" title={`${data.failedEvents} avisos do Asaas com falha`}>
            O Asaas tenta de novo sozinho. Use Conciliar para buscar pagamentos perdidos.
          </Alert>
        ) : null}
        <div className="vj-form-actions">
          <Button
            variant="secondary"
            loading={busy === "reconcile"}
            onClick={() =>
              void run(
                "reconcile",
                async () => {
                  const res = await financeAdmin.reconcile();
                  return isApiFailure(res) ? res : res.overview;
                },
                "Conciliação concluída.",
              )
            }
          >
            Conciliar com o Asaas
          </Button>
          <a
            className="vj-button vj-button-ghost"
            href={`/api/v1/platform/finance/export?since=${new Date().getFullYear()}-01-01`}
            download
          >
            Baixar planilha do ano
          </a>
        </div>
      </section>

      <Orders />
      <Rules data={data} onSaved={(next) => setData(next)} />
    </div>
  );
}

function Orders() {
  const [items, setItems] = useState<AdminOrder[] | null>(null);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<AdminOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await financeAdmin.orders(status);
    if (isApiFailure(res)) setError(hubError(res));
    else setItems(res.items);
  }, [status]);
  useEffect(() => void load(), [load]);
  return (
    <section className="vj-card vj-stack" aria-labelledby="pedidos">
      <h2 id="pedidos" className="vj-card-title">
        Pedidos
      </h2>
      {error ? <Alert tone="error" title={error} /> : null}
      <FormField id="status" label="Situação">
        <Select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todas</option>
          {Object.entries(ORDER_STATUS).map(([key, value]) => (
            <option key={key} value={key}>
              {value.text}
            </option>
          ))}
        </Select>
      </FormField>
      {items?.length === 0 ? (
        <EmptyState title="Nenhum pedido">
          Os pedidos aparecem aqui assim que alguém comprar.
        </EmptyState>
      ) : null}
      <ul className="vj-rows">
        {items?.map((item) => {
          const view = ORDER_STATUS[item.status] ?? ORDER_STATUS.failed!;
          return (
            <li key={item.id}>
              <div>
                <strong>
                  {item.title}, {money(item.totalCents)}
                </strong>
                <p className="vj-meta">
                  {item.organization}, {item.email}. {dateTime(item.createdAt)}
                  {item.method ? `, ${METHOD_LABEL[item.method] ?? item.method}` : ""}
                  {item.netCents !== null ? `. Líquido ${money(item.netCents)}` : ""}
                  {item.refundedCents > 0 ? `. Devolvido ${money(item.refundedCents)}` : ""}
                </p>
                <span className={`vj-state vj-state-${view.tone}`}>{view.text}</span>
              </div>
              <div className="vj-form-actions">
                {item.receiptUrl ? (
                  <a
                    className="vj-button vj-button-ghost"
                    href={item.receiptUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Ver no Asaas
                  </a>
                ) : null}
                {item.status === "paid" && item.refundedCents < item.totalCents ? (
                  <Button variant="secondary" onClick={() => setOpen(item)}>
                    Devolver
                  </Button>
                ) : null}
              </div>
              {open?.id === item.id ? (
                <Refund
                  order={item}
                  onCancel={() => setOpen(null)}
                  onDone={(next) => {
                    setItems(next);
                    setOpen(null);
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Refund({
  order,
  onCancel,
  onDone,
}: {
  order: AdminOrder;
  onCancel: () => void;
  onDone: (items: AdminOrder[]) => void;
}) {
  const left = order.totalCents - order.refundedCents;
  const [value, setValue] = useState((left / 100).toFixed(2).replace(".", ","));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = Math.round(Number(value.replace(/\./g, "").replace(",", ".")) * 100);
  return (
    <form
      className="vj-stack vj-form-narrow"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        void financeAdmin
          .refund(order.id, { reason, ...(cents < left ? { amountCents: cents } : {}) })
          .then((res) => {
            setBusy(false);
            if (isApiFailure(res)) setError(hubError(res));
            else onDone(res.items);
          });
      }}
    >
      {error ? <Alert tone="error" title={error} /> : null}
      <FormField
        id="r-value"
        label="Valor a devolver"
        hint={`Até ${money(left)}. O valor inteiro encerra o acesso; uma parte mantém.`}
      >
        <Input
          id="r-value"
          inputMode="decimal"
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </FormField>
      <FormField id="r-reason" label="Motivo">
        <Input
          id="r-reason"
          required
          minLength={5}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
      <div className="vj-form-actions">
        <Button
          type="submit"
          variant="danger"
          loading={busy}
          disabled={!Number.isFinite(cents) || cents <= 0 || cents > left}
        >
          Devolver {Number.isFinite(cents) && cents > 0 ? money(cents) : ""}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Voltar
        </Button>
      </div>
    </form>
  );
}

function Rules({
  data,
  onSaved,
}: {
  data: FinanceOverview;
  onSaved: (next: FinanceOverview) => void;
}) {
  const [form, setForm] = useState(data.settings);
  const [state, setState] = useState<{ busy: boolean; ok?: boolean; error?: string }>({
    busy: false,
  });
  return (
    <section className="vj-card" aria-labelledby="regras">
      <form
        className="vj-stack vj-form-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          setState({ busy: true });
          void financeAdmin.settings(form).then((res) => {
            if (isApiFailure(res)) setState({ busy: false, error: hubError(res) });
            else {
              setState({ busy: false, ok: true });
              onSaved(res);
            }
          });
        }}
      >
        <h2 id="regras" className="vj-card-title">
          Regras de venda
        </h2>
        {state.error ? <Alert tone="error" title={state.error} /> : null}
        {state.ok ? <Alert tone="success" title="Regras salvas" /> : null}
        <FormField
          id="max-parcels"
          label="Parcelas no cartão"
          hint="Vale para créditos e compras avulsas. 1 desliga o parcelamento."
        >
          <Input
            id="max-parcels"
            type="number"
            min={1}
            max={12}
            value={form.maxInstallments}
            onChange={(e) => setForm({ ...form, maxInstallments: Number(e.target.value) })}
          />
        </FormField>
        <label className="vj-check">
          <input
            type="checkbox"
            checked={form.boletoEnabled}
            onChange={(e) => setForm({ ...form, boletoEnabled: e.target.checked })}
          />
          Aceitar boleto
        </label>
        <FormField
          id="policy"
          label="Cancelamento e reembolso"
          hint="Aparece antes da compra e fica guardada em cada pedido."
        >
          <Textarea
            id="policy"
            rows={6}
            required
            minLength={20}
            maxLength={4000}
            value={form.refundPolicy}
            onChange={(e) => setForm({ ...form, refundPolicy: e.target.value })}
          />
        </FormField>
        <FormField
          id="m-policy"
          label="Condições do marketplace"
          hint="O cliente lê e aceita antes de pagar um pedido."
        >
          <Textarea
            id="m-policy"
            rows={8}
            required
            minLength={20}
            maxLength={6000}
            value={form.marketplacePolicy}
            onChange={(e) => setForm({ ...form, marketplacePolicy: e.target.value })}
          />
        </FormField>
        <label className="vj-check">
          <input
            type="checkbox"
            checked={form.partnerCommissionEnabled}
            onChange={(e) => setForm({ ...form, partnerCommissionEnabled: e.target.checked })}
          />
          Cobrar comissão de serviços que não são de advocacia
        </label>
        {form.partnerCommissionEnabled ? (
          <>
            <Alert tone="info" title="Honorários ficam sempre fora">
              O Estatuto da OAB (art. 34, III e IV) proíbe agenciar causas com participação nos
              honorários. O sistema aplica 0% em toda categoria de advocacia.
            </Alert>
            <FormField id="commission" label="Tradução, perícia, cálculos e outros serviços, em %">
              <Input
                id="commission"
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={form.partnerCommissionBps / 100}
                onChange={(e) =>
                  setForm({
                    ...form,
                    partnerCommissionBps: Math.round(Number(e.target.value) * 100),
                  })
                }
              />
            </FormField>
            <FormField id="digital" label="Cursos, materiais e produtos digitais, em %">
              <Input
                id="digital"
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={form.digitalCommissionBps / 100}
                onChange={(e) =>
                  setForm({
                    ...form,
                    digitalCommissionBps: Math.round(Number(e.target.value) * 100),
                  })
                }
              />
            </FormField>
            <FormField id="appraisal" label="Avaliação e certidões por parceiro, em %">
              <Input
                id="appraisal"
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={form.appraisalCommissionBps / 100}
                onChange={(e) =>
                  setForm({
                    ...form,
                    appraisalCommissionBps: Math.round(Number(e.target.value) * 100),
                  })
                }
              />
            </FormField>
          </>
        ) : null}
        <FormField id="f-urgent" label="Extrajudicial: acréscimo por urgência, em %">
          <Input
            id="f-urgent"
            type="number"
            min={0}
            max={100}
            value={form.filingUrgentBps / 100}
            onChange={(e) =>
              setForm({ ...form, filingUrgentBps: Math.round(Number(e.target.value) * 100) })
            }
          />
        </FormField>
        <FormField
          id="f-discount"
          label="Extrajudicial: desconto de quem volta, em %"
          hint="Vale a partir do terceiro serviço pago em 30 dias."
        >
          <Input
            id="f-discount"
            type="number"
            min={0}
            max={50}
            value={form.filingDiscountBps / 100}
            onChange={(e) =>
              setForm({ ...form, filingDiscountBps: Math.round(Number(e.target.value) * 100) })
            }
          />
        </FormField>
        <label className="vj-check">
          <input
            type="checkbox"
            checked={form.showLegalPrices}
            onChange={(e) => setForm({ ...form, showLegalPrices: e.target.checked })}
          />
          Mostrar preço de serviço de advocacia na vitrine (a OAB restringe, Provimento 205/2021)
        </label>
        <div className="vj-form-actions">
          <Button type="submit" loading={state.busy}>
            Salvar regras
          </Button>
        </div>
      </form>
    </section>
  );
}
