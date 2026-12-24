"use client";

import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import {
  PARTNER_BILLING_LABELS,
  PARTNER_BILLING_MODES,
  type PartnerBillingMode,
} from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import {
  assistedAdmin,
  formatDate,
  type AdminPartner,
  type PartnerProgram,
} from "../../../../lib/assisted";
import { hubError, isApiFailure, money } from "../../../../lib/integration-hub";

const STATUS = {
  pending: { tone: "warning", text: "Conferir OAB" },
  approved: { tone: "success", text: "Aprovado" },
  rejected: { tone: "error", text: "Não aprovado" },
  suspended: { tone: "error", text: "Suspenso" },
} as const;

export default function AdminPartnersPage() {
  const [data, setData] = useState<{
    program: PartnerProgram;
    openCases: number;
    items: AdminPartner[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await assistedAdmin.partners();
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, []);
  useEffect(() => void load(), [load]);

  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando parceiros" />
    );
  }
  const fees = data.items.reduce((sum, item) => sum + item.feeCents, 0);
  const commission = data.items.reduce((sum, item) => sum + item.commissionCents, 0);
  return (
    <div className="vj-stack">
      <PageHeader
        title="Parceiros"
        description="Advogados que recebem casos. Aprove só depois de conferir a inscrição na OAB."
      />
      <p>
        <strong>{data.items.filter((item) => item.status === "approved").length}</strong> aprovados,{" "}
        <strong>{data.openCases}</strong> casos esperando advogado. Honorários informados:{" "}
        <strong>{money(fees)}</strong>. Comissão: <strong>{money(commission)}</strong>.
      </p>
      <Program program={data.program} onSaved={() => void load()} />
      {data.items.length === 0 ? (
        <EmptyState title="Nenhum parceiro">
          Os cadastros aparecem aqui para conferência.
        </EmptyState>
      ) : null}
      {data.items.map((item) => (
        <PartnerCard key={`${item.userId}-${item.status}`} item={item} onDone={() => void load()} />
      ))}
    </div>
  );
}

function PartnerCard({ item, onDone }: { item: AdminPartner; onDone: () => void }) {
  const [checked, setChecked] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `pt-${item.userId}`;

  async function review(action: "approve" | "reject" | "suspend") {
    setBusy(true);
    setError(null);
    const res = await assistedAdmin.review(item.userId, { action, notes, checkedAtCna: checked });
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else onDone();
  }
  const approved = item.status === "approved";
  return (
    <article className="vj-card vj-stack">
      <div className="vj-inline-actions" style={{ justifyContent: "space-between" }}>
        <h2 className="vj-card-title">{item.professionalName}</h2>
        <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].text}</Badge>
      </div>
      <p>
        OAB/{item.oabState} {item.oabNumber} · {item.email}
      </p>
      <p className="vj-hint">
        {item.areas.join(", ")} · {item.states.join(", ")} · {item.accepted} aceito(s),{" "}
        {item.closed} encerrado(s) · honorários {money(item.feeCents)}, comissão{" "}
        {money(item.commissionCents)}
      </p>
      {approved ? null : (
        <label className="vj-check">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>
            Conferi a inscrição no{" "}
            <a href="https://cna.oab.org.br" target="_blank" rel="noopener noreferrer">
              Cadastro Nacional dos Advogados
            </a>
          </span>
        </label>
      )}
      <FormField id={`${id}-notes`} label="Motivo (para recusar ou suspender)">
        <Input id={`${id}-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        {approved ? (
          <Button
            variant="danger"
            disabled={busy || notes.trim().length < 5}
            onClick={() => void review("suspend")}
          >
            Suspender
          </Button>
        ) : (
          <>
            <Button loading={busy} disabled={!checked} onClick={() => void review("approve")}>
              Aprovar
            </Button>
            <Button
              variant="danger"
              disabled={busy || notes.trim().length < 5}
              onClick={() => void review("reject")}
            >
              Recusar
            </Button>
          </>
        )}
      </div>
    </article>
  );
}

function Program({ program, onSaved }: { program: PartnerProgram; onSaved: () => void }) {
  const [mode, setMode] = useState<PartnerBillingMode>(program.mode);
  const [percent, setPercent] = useState(String(program.commissionBps / 100));
  const [monthly, setMonthly] = useState(String(program.monthlyCents / 100));
  const [reviewer, setReviewer] = useState(program.legalReviewer ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        void assistedAdmin
          .saveProgram({
            mode,
            commissionBps: Math.round(Number(percent.replace(",", ".") || 0) * 100),
            monthlyCents: Math.round(Number(monthly.replace(",", ".") || 0) * 100),
            legalReviewer: reviewer,
            legalReviewConfirmed: confirmed,
          })
          .then((res) => {
            setBusy(false);
            if (isApiFailure(res)) setError(hubError(res));
            else onSaved();
          });
      }}
    >
      <h2 className="vj-card-title">Cobrança do parceiro</h2>
      <Alert tone="warning" title="Valide com um advogado antes de ligar">
        O Estatuto da OAB (art. 34, III e IV) proíbe agenciar causas com participação nos
        honorários. Por isso a comissão está pronta, mas desligada. A mensalidade fixa é a
        alternativa. O sistema calcula e gera o extrato; não cobra sozinho.
      </Alert>
      <FormField id="pg-mode" label="Modelo">
        <Select
          id="pg-mode"
          value={mode}
          onChange={(e) => setMode(e.target.value as PartnerBillingMode)}
        >
          {PARTNER_BILLING_MODES.map((item) => (
            <option key={item} value={item}>
              {PARTNER_BILLING_LABELS[item]}
            </option>
          ))}
        </Select>
      </FormField>
      {mode === "commission" ? (
        <FormField
          id="pg-percent"
          label="Percentual sobre os honorários (%)"
          hint="Vale para casos aceitos a partir de agora. Máximo de 50%."
        >
          <Input
            id="pg-percent"
            inputMode="decimal"
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
          />
        </FormField>
      ) : null}
      {mode === "monthly" ? (
        <FormField id="pg-monthly" label="Mensalidade (R$)">
          <Input
            id="pg-monthly"
            inputMode="decimal"
            value={monthly}
            onChange={(e) => setMonthly(e.target.value)}
          />
        </FormField>
      ) : null}
      {mode === "off" ? null : (
        <>
          <FormField id="pg-reviewer" label="Advogado que validou, com OAB">
            <Input
              id="pg-reviewer"
              required
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
            />
          </FormField>
          <label className="vj-check">
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>Este advogado analisou e aprovou o modelo de cobrança</span>
          </label>
        </>
      )}
      {program.legalReviewedAt ? (
        <p className="vj-hint">
          Validado por {program.legalReviewer} em {formatDate(program.legalReviewedAt)}.
        </p>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        <Button type="submit" variant="secondary" loading={busy}>
          Salvar
        </Button>
      </div>
    </form>
  );
}
