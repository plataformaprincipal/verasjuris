"use client";

import { Alert, Button, FormField, Textarea } from "@verasjuris/ui";
import { INTERVAL_TEXT, type StoreInterval } from "@verasjuris/validation";
import { useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import {
  limitText,
  PROPOSAL_STATUS,
  store,
  type Proposal,
  type StoreProduct,
} from "../../lib/store";

export function ProposalRequest({
  orgId,
  product,
  onDone,
  onClose,
}: {
  orgId: string;
  product: StoreProduct;
  onDone: () => void;
  onClose: () => void;
}) {
  const [need, setNeed] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="vj-card vj-stack vj-form-narrow" aria-labelledby="pedir">
      <h2 id="pedir" className="vj-card-title">
        Proposta: {product.name}
      </h2>
      <p>{product.description}</p>
      {error ? <Alert tone="error" title={error} /> : null}
      <form
        className="vj-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          const res = await store.requestProposal(orgId, product.sku, need);
          setBusy(false);
          if (isApiFailure(res)) setError(hubError(res));
          else onDone();
        }}
      >
        <FormField
          id="pp-need"
          label="Do que você precisa?"
          hint="Conte quantas pessoas vão usar, quantos processos e o que não pode faltar."
        >
          <Textarea
            id="pp-need"
            rows={5}
            required
            minLength={20}
            maxLength={4_000}
            value={need}
            onChange={(event) => setNeed(event.target.value)}
          />
        </FormField>
        <p className="vj-hint">
          Você recebe o valor e as condições por e-mail. Nada é cobrado agora.
        </p>
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Pedir proposta
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Voltar
          </Button>
        </div>
      </form>
    </section>
  );
}

export function ProposalList({
  orgId,
  items,
  onAccept,
  onChange,
}: {
  orgId: string;
  items: Proposal[];
  onAccept: (proposal: Proposal) => void;
  onChange: () => void;
}) {
  const open = items.filter((item) => ["requested", "sent", "expired"].includes(item.status));
  if (open.length === 0) return null;
  return (
    <section className="vj-card vj-stack" aria-labelledby="propostas">
      <h2 id="propostas" className="vj-card-title">
        Propostas
      </h2>
      <ul className="vj-rows">
        {open.map((item) => {
          const status = PROPOSAL_STATUS[item.status]!;
          const limits = Object.entries(item.limits)
            .map(([key, value]) => limitText({ key, type: "count", value }))
            .filter(Boolean);
          return (
            <li key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <p>
                  <span className={`vj-state vj-state-${status.tone}`}>{status.text}</span>
                </p>
                {item.amountCents ? (
                  <p>
                    <strong>{money(item.amountCents)}</strong>{" "}
                    {INTERVAL_TEXT[(item.interval ?? "monthly") as StoreInterval]}
                    {item.validUntil
                      ? `, vale até ${new Date(item.validUntil).toLocaleDateString("pt-BR")}`
                      : ""}
                  </p>
                ) : null}
                {limits.length ? <p>{limits.join(", ")}</p> : null}
                {item.conditions ? <p className="vj-preline">{item.conditions}</p> : null}
              </div>
              <div className="vj-form-actions">
                {item.status === "sent" ? (
                  <Button onClick={() => onAccept(item)}>Contratar</Button>
                ) : null}
                <Button
                  variant="ghost"
                  onClick={async () => {
                    if (!window.confirm("Desistir desta proposta?")) return;
                    await store.cancelProposal(orgId, item.id);
                    onChange();
                  }}
                >
                  Desistir
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
