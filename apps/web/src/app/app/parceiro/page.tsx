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
  Select,
} from "@verasjuris/ui";
import { BRAZIL_STATES, PARTNER_AREAS, type PartnerArea } from "@verasjuris/validation";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatDate, partner as api, type Partner, type PartnerPanel } from "../../../lib/assisted";
import { hubError, isApiFailure, money } from "../../../lib/integration-hub";

const STATUS: Record<
  Partner["status"],
  { tone: "info" | "success" | "warning" | "error"; title: string; text: string }
> = {
  pending: {
    tone: "info",
    title: "Cadastro em análise",
    text: "Vamos conferir a sua inscrição no Cadastro Nacional dos Advogados. Você recebe um aviso.",
  },
  approved: { tone: "success", title: "Cadastro aprovado", text: "" },
  rejected: { tone: "error", title: "Cadastro não aprovado", text: "Corrija os dados e reenvie." },
  suspended: { tone: "error", title: "Cadastro suspenso", text: "Fale com o suporte." },
};

export default function PartnerPage() {
  const router = useRouter();
  const [panel, setPanel] = useState<PartnerPanel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const res = await api.panel();
    if (isApiFailure(res)) setError(hubError(res));
    else setPanel(res);
  }, []);
  useEffect(() => void load(), [load]);

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    setError(null);
    const res = await (accept ? api.accept(id) : api.decline(id));
    setBusy(null);
    if (isApiFailure(res)) {
      setError(hubError(res));
      void load();
    } else if (accept) router.push(`/app/parceiro/${id}`);
    else void load();
  }

  if (!panel) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando painel" />
    );
  }
  const { partner } = panel;
  const approved = partner?.status === "approved";
  const active = panel.cases.filter((item) => item.status === "accepted");
  const past = panel.cases.filter((item) => item.status !== "accepted");
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Painel do parceiro" }]} />
      <PageHeader
        title="Painel do parceiro"
        description="Para advogados que querem receber casos de clientes do VerasJuris."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {partner && !approved ? (
        <Alert tone={STATUS[partner.status].tone} title={STATUS[partner.status].title}>
          {partner.reviewNotes ? `${partner.reviewNotes} ` : ""}
          {STATUS[partner.status].text}
        </Alert>
      ) : null}
      {approved ? (
        <>
          <section className="vj-hub-group" aria-labelledby="convites">
            <h2 id="convites">Convites</h2>
            {panel.invitations.length === 0 ? (
              <p className="vj-hint">
                {partner.available
                  ? "Nenhum convite agora. Avisamos quando chegar um caso da sua área."
                  : "Você está indisponível. Mude em Meu cadastro para receber convites."}
              </p>
            ) : (
              <ul className="vj-plain-list">
                {panel.invitations.map((item) => (
                  <li key={item.id} className="vj-card vj-service">
                    <div>
                      <strong>
                        {item.area}, {item.state}
                      </strong>
                      <p>{item.summary}</p>
                      <p className="vj-hint">
                        Recebido em {formatDate(item.createdAt)}. Nome e documentos aparecem depois
                        do aceite. Confira conflito de interesses antes.
                      </p>
                    </div>
                    <div className="vj-inline-actions">
                      <Button
                        loading={busy === item.id}
                        onClick={() => void respond(item.id, true)}
                      >
                        Aceitar
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => void respond(item.id, false)}
                      >
                        Recusar
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {active.length > 0 ? (
            <section className="vj-hub-group" aria-labelledby="casos">
              <h2 id="casos">Casos em andamento</h2>
              <div className="vj-hub-grid">
                {active.map((item) => (
                  <a key={item.id} className="vj-hub-tile" href={`/app/parceiro/${item.id}`}>
                    <strong>{item.client}</strong>
                    <p>{item.title}</p>
                    <span className="vj-hub-tile-foot">
                      <span className="vj-state vj-state-info">
                        {item.area}, {item.state}
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            </section>
          ) : null}
          {past.length > 0 ? <Statement panel={panel} items={past} /> : null}
        </>
      ) : null}
      {partner?.status === "suspended" ? null : partner && !editing ? (
        <div>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Meu cadastro
          </Button>
        </div>
      ) : (
        <PartnerForm
          current={partner}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function Statement({ panel, items }: { panel: PartnerPanel; items: PartnerPanel["cases"] }) {
  const charges = panel.billing === "commission" || panel.totals.commissionCents > 0;
  return (
    <section className="vj-hub-group" aria-labelledby="extrato">
      <h2 id="extrato">Extrato</h2>
      <p>
        Honorários informados: <strong>{money(panel.totals.feeCents)}</strong>
        {charges ? (
          <>
            . Comissão: <strong>{money(panel.totals.commissionCents)}</strong>
          </>
        ) : (
          ". Nenhuma cobrança do VerasJuris."
        )}
      </p>
      <div className="vj-table-wrap">
        <table className="vj-table">
          <caption className="vj-visually-hidden">Casos encerrados</caption>
          <thead>
            <tr>
              <th scope="col">Caso</th>
              <th scope="col">Encerrado</th>
              <th scope="col">Honorários</th>
              {charges ? <th scope="col">Comissão</th> : null}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <th scope="row">
                  {item.client}: {item.title}
                </th>
                <td data-label="Encerrado">
                  {item.closedAt ? formatDate(item.closedAt) : "—"}
                  {item.status === "cancelled" ? " (pelo cliente)" : ""}
                </td>
                <td data-label="Honorários">{money(item.feeCents ?? 0)}</td>
                {charges ? <td data-label="Comissão">{money(item.commissionCents ?? 0)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PartnerForm({ current, onSaved }: { current: Partner | null; onSaved: () => void }) {
  const [form, setForm] = useState({
    professionalName: current?.professionalName ?? "",
    oabNumber: current?.oabNumber ?? "",
    oabState: current?.oabState ?? "",
    areas: current?.areas ?? ([] as PartnerArea[]),
    states: current?.states ?? ([] as string[]),
    available: current?.available ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  return (
    <section className="vj-card" aria-labelledby="cadastro">
      <form
        className="vj-stack vj-form-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          void api.save(form).then((res) => {
            setBusy(false);
            if (isApiFailure(res)) setError(hubError(res));
            else onSaved();
          });
        }}
      >
        <h2 id="cadastro" className="vj-card-title">
          {current ? "Meu cadastro" : "Quero receber casos"}
        </h2>
        <FormField id="pt-name" label="Nome como está na OAB">
          <Input
            id="pt-name"
            required
            minLength={5}
            autoComplete="name"
            value={form.professionalName}
            onChange={(e) => setForm({ ...form, professionalName: e.target.value })}
          />
        </FormField>
        <FormField id="pt-oab" label="Número da OAB">
          <Input
            id="pt-oab"
            required
            inputMode="numeric"
            value={form.oabNumber}
            onChange={(e) => setForm({ ...form, oabNumber: e.target.value })}
          />
        </FormField>
        <FormField id="pt-uf" label="Seccional">
          <Select
            id="pt-uf"
            required
            value={form.oabState}
            onChange={(e) =>
              setForm({
                ...form,
                oabState: e.target.value,
                states: form.states.length > 0 ? form.states : [e.target.value],
              })
            }
          >
            <option value="">Selecione</option>
            {BRAZIL_STATES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </Select>
        </FormField>
        <fieldset className="vj-fieldset">
          <legend className="vj-label">Áreas de atuação</legend>
          <div className="vj-chips">
            {PARTNER_AREAS.map((item) => (
              <button
                key={item}
                type="button"
                className="vj-chip"
                aria-pressed={form.areas.includes(item)}
                onClick={() => setForm({ ...form, areas: toggle(form.areas, item) })}
              >
                {item}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="vj-fieldset">
          <legend className="vj-label">Estados onde atende</legend>
          <div className="vj-chips">
            {BRAZIL_STATES.map((item) => (
              <button
                key={item}
                type="button"
                className="vj-chip"
                aria-pressed={form.states.includes(item)}
                onClick={() => setForm({ ...form, states: toggle(form.states, item) })}
              >
                {item}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="vj-check">
          <input
            type="checkbox"
            checked={form.available}
            onChange={(e) => setForm({ ...form, available: e.target.checked })}
          />
          <span>Quero receber convites agora</span>
        </label>
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            {current ? "Salvar" : "Enviar cadastro"}
          </Button>
        </div>
      </form>
    </section>
  );
}
