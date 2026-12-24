"use client";

import { Alert, Button, ErrorState, Input, LoadingState, PageHeader } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { EARNING, PIX_KIND } from "../../../../components/market/money";
import { MediaPicker } from "../../../../components/media/media";
import { hubError, isApiFailure, money } from "../../../../lib/integration-hub";
import { marketAdmin, type AdminMoney } from "../../../../lib/market-admin";
import { mediaUrl, type Media } from "../../../../lib/media";

export default function AdminPayoutsPage() {
  const [data, setData] = useState<AdminMoney | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    void marketAdmin
      .money()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setData(res)));
  }, []);
  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando repasses" />
    );
  }
  const { totals } = data;
  return (
    <div className="vj-stack">
      <PageHeader
        title="Repasses"
        description="Faça o Pix no banco ou no Asaas e registre aqui. O sistema não transfere dinheiro sozinho."
      />
      <dl className="vj-figures">
        {(
          [
            ["Vendido", totals.grossCents],
            ["Taxas de pagamento", totals.feeCents],
            ["Comissão da plataforma", totals.commissionCents],
            ["Devolvido", totals.refundedCents],
            ["A repassar agora", totals.availableCents],
            ["Aguardando conclusão", totals.heldCents],
            ["Em disputa", totals.disputedCents],
            ["Já repassado", totals.paidCents],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{money(value)}</dd>
          </div>
        ))}
      </dl>
      {data.partners.length === 0 ? <p className="vj-meta">Nenhuma venda paga ainda.</p> : null}
      {data.partners.map((partner) => (
        <article key={partner.partnerUserId} className="vj-card vj-stack">
          <h2 className="vj-card-title">{partner.name}</h2>
          <p>
            A repassar: <strong>{money(partner.availableCents)}</strong>
          </p>
          {partner.account ? null : <Alert tone="warning" title="Ainda não informou a chave Pix" />}
          {partner.availableCents > 0 && partner.account ? (
            open === partner.partnerUserId ? (
              <Payout
                data={data}
                partnerUserId={partner.partnerUserId}
                onDone={(next) => {
                  setData(next);
                  setOpen(null);
                }}
                onCancel={() => setOpen(null)}
              />
            ) : (
              <div>
                <Button onClick={() => setOpen(partner.partnerUserId)}>Fazer repasse</Button>
              </div>
            )
          ) : null}
        </article>
      ))}
      {data.payouts.length ? (
        <section className="vj-stack" aria-labelledby="feitos">
          <h2 id="feitos" className="vj-section-title">
            Repasses feitos
          </h2>
          <ul className="vj-rows">
            {data.payouts.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{money(item.amountCents)}</strong> para {item.partner}
                  <p className="vj-meta">
                    {new Date(item.paidAt).toLocaleDateString("pt-BR")}, código {item.reference}
                  </p>
                </div>
                {item.receiptMediaId ? (
                  <a href={mediaUrl(item.receiptMediaId)}>Comprovante</a>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Payout({
  data,
  partnerUserId,
  onDone,
  onCancel,
}: {
  data: AdminMoney;
  partnerUserId: string;
  onDone: (data: AdminMoney) => void;
  onCancel: () => void;
}) {
  const ready = data.items.filter(
    (item) => item.partnerUserId === partnerUserId && item.status === "available",
  );
  const [chosen, setChosen] = useState(() => new Set(ready.map((item) => item.id)));
  const [key, setKey] = useState<{ holderName: string; pixKeyType: string; pixKey: string } | null>(
    null,
  );
  const [receipt, setReceipt] = useState<Media[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const total = ready
    .filter((item) => chosen.has(item.id))
    .reduce((sum, item) => sum + item.netCents, 0);
  return (
    <form
      className="vj-stack vj-form-narrow"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        const res = await marketAdmin.payout({
          partnerUserId,
          earningIds: [...chosen],
          reference: form.get("reference"),
          paidAt: form.get("paidAt"),
          ...(receipt[0] ? { receiptMediaId: receipt[0].id } : {}),
          confirm: form.get("confirm") === "on",
        });
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onDone(res);
      }}
    >
      <fieldset className="vj-stack">
        <legend>Vendas neste repasse</legend>
        {ready.map((item) => (
          <label key={item.id} className="vj-check">
            <input
              type="checkbox"
              checked={chosen.has(item.id)}
              onChange={() => {
                const next = new Set(chosen);
                if (!next.delete(item.id)) next.add(item.id);
                setChosen(next);
              }}
            />
            {money(item.netCents)}, pedido {item.engagementId.slice(0, 8)} (
            {EARNING[item.status]?.text})
          </label>
        ))}
      </fieldset>
      {key ? (
        <p>
          {key.holderName}, {PIX_KIND[key.pixKeyType]}: <strong translate="no">{key.pixKey}</strong>
        </p>
      ) : (
        <div>
          <Button
            variant="secondary"
            onClick={async () => {
              const res = await marketAdmin.reveal(partnerUserId);
              if (isApiFailure(res)) setError(hubError(res));
              else setKey(res);
            }}
          >
            Ver chave Pix (fica registrado)
          </Button>
        </div>
      )}
      <label className="vj-stack" htmlFor="rp-codigo">
        Código da transferência
        <Input id="rp-codigo" name="reference" required minLength={3} maxLength={120} />
      </label>
      <label className="vj-stack" htmlFor="rp-dia">
        Dia do Pix
        <Input id="rp-dia" name="paidAt" type="date" required />
      </label>
      <MediaPicker
        value={receipt}
        onChange={setReceipt}
        onError={setError}
        max={1}
        accept=".pdf,.jpg,.jpeg,.png"
        label="Comprovante"
      />
      <label className="vj-check">
        <input type="checkbox" name="confirm" required />
        Já transferi {money(total)} para este profissional
      </label>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy} disabled={total <= 0}>
          Registrar repasse
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
