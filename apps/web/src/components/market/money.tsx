"use client";

import { Alert, Button, Input, LoadingState, Select } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { market, type PartnerMoney } from "../../lib/market";
import { mediaUrl } from "../../lib/media";

export const EARNING: Record<string, { tone: string; text: string }> = {
  held: { tone: "warning", text: "Aguardando conclusão" },
  available: { tone: "info", text: "Liberado para repasse" },
  paid: { tone: "success", text: "Repassado" },
  refunded: { tone: "neutral", text: "Devolvido ao cliente" },
  disputed: { tone: "error", text: "Em disputa" },
};
export const PIX_KIND: Record<string, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  phone: "Celular",
  random: "Chave aleatória",
};
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

export function Money() {
  const [data, setData] = useState<PartnerMoney | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void market.money().then((res) => (isApiFailure(res) ? setError(hubError(res)) : setData(res)));
  }, []);
  if (!data) {
    return error ? (
      <Alert tone="error" title={error} />
    ) : (
      <LoadingState label="Carregando ganhos" />
    );
  }
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      <dl className="vj-figures">
        {(
          [
            ["Liberado", data.availableCents],
            ["Aguardando conclusão", data.heldCents],
            ["Em disputa", data.disputedCents],
            ["Já recebido", data.paidCents],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{money(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="vj-meta">
        O cliente paga à plataforma. Depois da entrega confirmada, a administração faz o repasse por
        Pix e o comprovante aparece aqui.
      </p>
      <section className="vj-card vj-stack" aria-labelledby="chave">
        <h2 id="chave" className="vj-card-title">
          Chave Pix para receber
        </h2>
        {data.account && !editing ? (
          <>
            <p>
              {data.account.holderName}, {PIX_KIND[data.account.pixKeyType]}, final{" "}
              {data.account.lastDigits}
            </p>
            <div>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Trocar
              </Button>
            </div>
          </>
        ) : (
          <form
            className="vj-stack vj-form-narrow"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              setBusy(true);
              const res = await market.saveAccount(Object.fromEntries(form));
              setBusy(false);
              if (isApiFailure(res)) return setError(hubError(res));
              setError(null);
              setData(res);
              setEditing(false);
            }}
          >
            <label className="vj-stack" htmlFor="p-nome">
              Titular da conta
              <Input id="p-nome" name="holderName" required minLength={3} maxLength={160} />
            </label>
            <label className="vj-stack" htmlFor="p-tipo">
              Tipo de chave
              <Select id="p-tipo" name="pixKeyType">
                {Object.entries(PIX_KIND).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="vj-stack" htmlFor="p-chave">
              Chave Pix
              <Input id="p-chave" name="pixKey" required maxLength={120} autoComplete="off" />
            </label>
            <div>
              <Button type="submit" loading={busy}>
                Salvar chave
              </Button>
            </div>
          </form>
        )}
      </section>
      {data.items.length ? (
        <div className="vj-table-wrap">
          <table className="vj-table">
            <thead>
              <tr>
                <th scope="col">Pedido</th>
                <th scope="col">Venda</th>
                <th scope="col">Taxa</th>
                <th scope="col">Comissão</th>
                <th scope="col">Você recebe</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <a href={`/app/marketplace/pedidos/${item.engagementId}`}>{item.title}</a>
                  </td>
                  <td>{money(item.grossCents)}</td>
                  <td>{money(item.feeCents)}</td>
                  <td>{money(item.commissionCents)}</td>
                  <td>{money(item.netCents)}</td>
                  <td>
                    <span className={`vj-state vj-state-${EARNING[item.status]?.tone}`}>
                      {EARNING[item.status]?.text}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {data.payouts.length ? (
        <section className="vj-stack" aria-labelledby="repasses">
          <h2 id="repasses" className="vj-section-title">
            Repasses recebidos
          </h2>
          <ul className="vj-rows">
            {data.payouts.map((item) => (
              <li key={item.id}>
                <strong>{money(item.amountCents)}</strong> em {day(item.paidAt)}, código{" "}
                {item.reference}
                {item.receiptMediaId ? (
                  <>
                    {" "}
                    <a href={mediaUrl(item.receiptMediaId)}>Baixar comprovante</a>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
