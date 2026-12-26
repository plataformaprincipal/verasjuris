"use client";

import { Alert, Button, FormField, Select, Textarea } from "@verasjuris/ui";
import {
  BRAZIL_STATES,
  officialAccess,
  PARTNER_AREAS,
  representationTerm,
} from "@verasjuris/validation";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { assisted, type AssistedRequest } from "../../lib/assisted";
import { hubError, isApiFailure } from "../../lib/integration-hub";

/** Leva o resumo aos advogados parceiros. Nome, respostas e documentos só vão para quem aceitar. */
export function CallLawyer({
  orgId,
  request,
  area,
  locked,
  onChanged,
}: {
  orgId: string;
  request: AssistedRequest;
  area: string | null;
  locked: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    area: area && (PARTNER_AREAS as readonly string[]).includes(area) ? area : "",
    state: "",
    summary: "",
    shareDocuments: true,
    authorizeFiling: request.status === "preparing",
    consent: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const current = request.lawyer;
  const active = current && ["open", "accepted"].includes(current.status) ? current : null;

  async function send() {
    setBusy(true);
    setError(null);
    const res = await assisted.callLawyer(orgId, request.id, form);
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setOpen(false);
    setNotice(
      res.invited > 0
        ? "Pedido enviado. Você recebe um aviso quando um advogado aceitar."
        : "Pedido guardado. Ainda não há advogado disponível nessa área e estado. Avisamos quando alguém aceitar.",
    );
    onChanged();
  }

  async function cancel(caseId: string) {
    setBusy(true);
    setError(null);
    const res = await assisted.cancelLawyer(orgId, caseId);
    setBusy(false);
    setNotice(null);
    if (isApiFailure(res)) setError(hubError(res));
    else onChanged();
  }

  if (locked && !active) return null;
  return (
    <section className="vj-card vj-stack" aria-labelledby="advogado">
      <h2 id="advogado" className="vj-card-title">
        {active ? "Advogado" : "Quer que um advogado dê entrada por você?"}
      </h2>
      {notice ? <Alert tone="success" title={notice} /> : null}
      {error ? <Alert tone="error" title={error} /> : null}
      {active?.lawyer ? (
        <p>
          <strong>{active.lawyer.name}</strong>, OAB/{active.lawyer.oabState}{" "}
          {active.lawyer.oabNumber}.{" "}
          <a href={`mailto:${active.lawyer.email}`}>{active.lawyer.email}</a>
        </p>
      ) : active ? (
        <p>Aguardando um advogado aceitar.</p>
      ) : (
        <p>
          Um advogado com inscrição conferida na OAB dá entrada com o acesso dele e devolve o
          protocolo aqui. Os honorários são combinados direto com ele.
        </p>
      )}
      {active?.lawyer && active.mayFile && request.status === "preparing" ? (
        <Authorize request={request} lawyer={active.lawyer} />
      ) : null}
      {active && !locked ? (
        <div>
          <Button
            variant="ghost"
            loading={busy}
            onClick={() => {
              if (
                window.confirm(
                  active.lawyer
                    ? "Retirar o acesso do advogado a este pedido?"
                    : "Cancelar a busca por advogado?",
                )
              ) {
                void cancel(active.caseId);
              }
            }}
          >
            {active.lawyer ? "Retirar o acesso" : "Cancelar busca"}
          </Button>
        </div>
      ) : null}
      {active || locked ? null : open ? (
        <form
          className="vj-stack vj-form-narrow"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <FormField id="cl-area" label="Área">
            <Select
              id="cl-area"
              required
              value={form.area}
              onChange={(e) => setForm({ ...form, area: e.target.value })}
            >
              <option value="">Selecione</option>
              {PARTNER_AREAS.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </Select>
          </FormField>
          <FormField id="cl-state" label="Estado">
            <Select
              id="cl-state"
              required
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
            >
              <option value="">Selecione</option>
              {BRAZIL_STATES.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </Select>
          </FormField>
          <FormField
            id="cl-summary"
            label="Resumo"
            hint="Vai a mais de um advogado. Não escreva nome, CPF, doença ou telefone."
          >
            <Textarea
              id="cl-summary"
              rows={3}
              required
              minLength={20}
              maxLength={1000}
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
            />
          </FormField>
          <label className="vj-check">
            <input
              type="checkbox"
              checked={form.shareDocuments}
              onChange={(e) =>
                setForm({
                  ...form,
                  shareDocuments: e.target.checked,
                  authorizeFiling: e.target.checked && form.authorizeFiling,
                })
              }
            />
            <span>Mostrar minhas respostas e documentos a quem aceitar o caso</span>
          </label>
          {request.status === "preparing" ? (
            <label className="vj-check">
              <input
                type="checkbox"
                checked={form.authorizeFiling}
                onChange={(e) =>
                  setForm({
                    ...form,
                    authorizeFiling: e.target.checked,
                    shareDocuments: e.target.checked || form.shareDocuments,
                  })
                }
              />
              <span>Autorizo quem aceitar a dar entrada neste pedido em meu nome</span>
            </label>
          ) : null}
          <label className="vj-check">
            <input
              type="checkbox"
              required
              checked={form.consent}
              onChange={(e) => setForm({ ...form, consent: e.target.checked })}
            />
            <span>
              Autorizo enviar o resumo aos advogados parceiros e o meu nome e e-mail só a quem
              aceitar. Posso retirar o acesso quando quiser.
            </span>
          </label>
          <div className="vj-form-actions">
            <Button type="submit" loading={busy}>
              Procurar advogado
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Agora não
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Pedir a um advogado
          </Button>
        </div>
      )}
    </section>
  );
}

/** A pessoa autoriza na conta oficial dela. A senha nunca passa por aqui. */
function Authorize({
  request,
  lawyer,
}: {
  request: AssistedRequest;
  lawyer: { name: string; oabNumber: string; oabState: string };
}) {
  const [copied, setCopied] = useState(false);
  const access = officialAccess(request.guideKey);
  const term = representationTerm({
    client: request.answers.nome ?? "",
    lawyer,
    service: request.title,
  });
  return (
    <div className="vj-stack">
      <h3 className="vj-card-title">{access.title}</h3>
      <ol className="vj-steps">
        {access.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="vj-form-actions">
        <a
          className="vj-button vj-button-primary"
          href={access.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {access.buttonLabel} <ExternalLink size={16} aria-hidden="true" />
          <span className="vj-visually-hidden">(abre em nova aba)</span>
        </a>
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard.writeText(term).then(() => setCopied(true))}
        >
          {copied ? "Termo copiado" : "Copiar termo"}
        </Button>
      </div>
      <pre className="vj-ready-text">{term}</pre>
      <p className="vj-hint">
        Não passe a sua senha do gov.br a ninguém, nem ao advogado. O protocolo aparece aqui assim
        que ele der entrada.
      </p>
    </div>
  );
}
