"use client";

import {
  Alert,
  Button,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import {
  INTERVAL_TEXT,
  PROPOSAL_LIMITS,
  proposalIntervalsFor,
  proposalLimitsFor,
  type StoreInterval,
} from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../../../lib/integration-hub";
import { financeAdmin, PROPOSAL_STATUS, type AdminProposal } from "../../../../lib/store";

export default function AdminProposalsPage() {
  const [items, setItems] = useState<AdminProposal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void financeAdmin.proposals().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setItems(res.items);
    });
  }, []);
  if (!items) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando propostas" />
    );
  }
  return (
    <div className="vj-hub">
      <PageHeader
        title="Propostas"
        description="Defina preço e limites. O cliente recebe por e-mail e paga pelo site."
      />
      {items.length === 0 ? <p>Nenhum pedido até agora.</p> : null}
      {items.map((item) => {
        const status = PROPOSAL_STATUS[item.status] ?? PROPOSAL_STATUS.cancelled!;
        return (
          <article key={item.id} className="vj-card vj-stack">
            <h2 className="vj-card-title">
              {item.name}: {item.organization}
            </h2>
            <p className="vj-meta">
              {item.email ? `${item.email}, ` : ""}
              {new Date(item.createdAt).toLocaleDateString("pt-BR")}
            </p>
            <p>
              <span className={`vj-state vj-state-${status.tone}`}>{status.text}</span>
              {item.amountCents
                ? ` ${money(item.amountCents)} ${INTERVAL_TEXT[(item.interval ?? "monthly") as StoreInterval]}`
                : ""}
            </p>
            <p className="vj-preline">{item.need}</p>
            {["requested", "sent", "expired"].includes(item.status) ? (
              <details open={item.status === "requested"}>
                <summary>{item.status === "requested" ? "Responder" : "Mudar a proposta"}</summary>
                <ProposalForm item={item} onDone={setItems} />
              </details>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

function ProposalForm({
  item,
  onDone,
}: {
  item: AdminProposal;
  onDone: (items: AdminProposal[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = (name: string) => `${item.id}-${name}`;
  async function run(action: () => ReturnType<typeof financeAdmin.sendProposal>) {
    setBusy(true);
    const res = await action();
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else onDone(res.items);
  }
  return (
    <form
      className="vj-stack vj-form-narrow"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (key: string) => String(form.get(key) ?? "").trim();
        void run(() =>
          financeAdmin.sendProposal(item.id, {
            amountCents: Math.round(
              Number(text("amount").replace(/\./g, "").replace(",", ".")) * 100,
            ),
            interval: text("interval"),
            conditions: text("conditions"),
            validDays: Number(text("validDays")),
            limits: Object.fromEntries(
              Object.keys(PROPOSAL_LIMITS)
                .filter((key) => text(key) !== "")
                .map((key) => [key, Number(text(key))]),
            ),
          }),
        );
      }}
    >
      {error ? <Alert tone="error" title={error} /> : null}
      <FormField id={id("valor")} label="Valor (R$)">
        <Input
          id={id("valor")}
          name="amount"
          inputMode="decimal"
          required
          defaultValue={
            item.amountCents ? (item.amountCents / 100).toFixed(2).replace(".", ",") : ""
          }
        />
      </FormField>
      <FormField id={id("periodo")} label="Cobrança">
        <Select id={id("periodo")} name="interval" defaultValue={item.interval ?? undefined}>
          {proposalIntervalsFor(item.sku).map((interval) => (
            <option key={interval} value={interval}>
              {INTERVAL_TEXT[interval].charAt(0).toUpperCase() + INTERVAL_TEXT[interval].slice(1)}
            </option>
          ))}
        </Select>
      </FormField>
      {proposalLimitsFor(item.sku).map((key) => (
        <FormField key={key} id={id(key)} label={PROPOSAL_LIMITS[key]}>
          <Input
            id={id(key)}
            name={key}
            type="number"
            min={0}
            required
            defaultValue={item.limits[key] ?? ""}
          />
        </FormField>
      ))}
      <FormField id={id("condicoes")} label="O que está incluído">
        <Textarea
          id={id("condicoes")}
          name="conditions"
          rows={5}
          required
          minLength={10}
          maxLength={6_000}
          defaultValue={item.conditions ?? ""}
        />
      </FormField>
      <FormField id={id("validade")} label="Vale por quantos dias">
        <Input
          id={id("validade")}
          name="validDays"
          type="number"
          min={1}
          max={90}
          required
          defaultValue={15}
        />
      </FormField>
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Enviar proposta
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Encerrar este pedido? O cliente será avisado."))
              void run(() => financeAdmin.declineProposal(item.id));
          }}
        >
          Encerrar pedido
        </Button>
      </div>
    </form>
  );
}
