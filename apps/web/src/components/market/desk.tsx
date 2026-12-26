"use client";

import { Alert, Button, Input, LoadingState, Select, Textarea } from "@verasjuris/ui";
import { LEGAL_AREA_GROUPS, LEGAL_AREAS } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { market, STATES, type Category, type Desk } from "../../lib/market";
import { Opportunities } from "./opportunities";

const STATUS = {
  pending: ["info", "Cadastro em conferência", "Avisamos quando for aprovado."],
  approved: ["success", "Cadastro aprovado", "Seu cadastro é interno e não aparece no site."],
  rejected: ["error", "Cadastro não aprovado", "Corrija e envie de novo."],
  suspended: ["error", "Cadastro suspenso", "Fale com o atendimento."],
} as const;

/** Central do parceiro: recebe uma solicitação por vez e decide dentro do prazo. */
export function PartnerDesk() {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    void market.desk().then((res) => (isApiFailure(res) ? setError(hubError(res)) : setDesk(res)));
  }, []);
  if (!desk) {
    return error ? (
      <Alert tone="error" title={error} />
    ) : (
      <LoadingState label="Carregando central" />
    );
  }
  const { partner } = desk;
  async function answer(id: string, accept: boolean) {
    const reason = accept ? "" : window.prompt("Motivo da recusa (opcional)");
    if (reason === null) return;
    setBusy(id);
    const res = await market.answerOffer(id, accept, reason);
    setBusy(null);
    if (isApiFailure(res)) return setError(hubError(res));
    setError(null);
    setDesk(res);
    setRound((value) => value + 1);
  }
  if (!partner || editing) {
    return (
      <PartnerForm
        desk={desk}
        onDone={(next) => {
          setDesk(next);
          setEditing(false);
        }}
        {...(partner ? { onCancel: () => setEditing(false) } : {})}
      />
    );
  }
  const [tone, title, text] = STATUS[partner.status];
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      <Alert tone={tone} title={title}>
        {partner.reviewNotes || text}
      </Alert>
      <dl className="vj-figures">
        <div>
          <dt>Recebidas</dt>
          <dd>{desk.record.received}</dd>
        </div>
        <div>
          <dt>Aceitas</dt>
          <dd>{desk.record.accepted}</dd>
        </div>
        <div>
          <dt>Sem resposta no prazo</dt>
          <dd>{desk.record.late}</dd>
        </div>
      </dl>
      <div className="vj-inline-actions">
        <Button variant="secondary" onClick={() => setEditing(true)}>
          Mudar cadastro
        </Button>
        <Button
          variant="ghost"
          onClick={async () => {
            const res = await market.saveDesk({
              ...partner,
              registration: partner.registration ?? "",
              available: !partner.available,
            });
            if (isApiFailure(res)) setError(hubError(res));
            else setDesk(res);
          }}
        >
          {partner.available ? "Parar de receber" : "Voltar a receber"}
        </Button>
      </div>
      {partner.status === "approved" ? (
        <>
          <h2 className="vj-card-title">Esperando sua resposta</h2>
          {desk.offers.length ? null : (
            <p className="vj-meta">
              {partner.available ? "Nada esperando resposta." : "Você não está recebendo."}
            </p>
          )}
          {desk.offers.map((item) => (
            <article key={item.id} className="vj-card vj-stack">
              <h3 className="vj-card-title">{item.title}</h3>
              <p className="vj-meta">
                {[item.category, item.area, [item.city, item.state].filter(Boolean).join(", ")]
                  .filter(Boolean)
                  .join(" · ")}
                . Responda até{" "}
                {new Date(item.expiresAt).toLocaleString("pt-BR", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
                .
              </p>
              <p className="vj-prewrap">{item.description}</p>
              <div className="vj-inline-actions">
                <Button loading={busy === item.id} onClick={() => void answer(item.id, true)}>
                  Aceitar
                </Button>
                <Button variant="secondary" onClick={() => void answer(item.id, false)}>
                  Recusar
                </Button>
              </div>
            </article>
          ))}
          <h2 className="vj-card-title">Aceitas, para enviar proposta</h2>
          <Opportunities key={round} />
        </>
      ) : null}
    </div>
  );
}

function PartnerForm({
  desk,
  onDone,
  onCancel,
}: {
  desk: Desk;
  onDone: (desk: Desk) => void;
  onCancel?: () => void;
}) {
  const { partner } = desk;
  const [kind, setKind] = useState(partner?.kind ?? (desk.lawyerApproved ? "legal" : "service"));
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void market.categories().then((res) => !isApiFailure(res) && setCategories(res.items));
  }, []);
  const services = categories.filter((item) => kind === "legal" || !item.regulated);
  return (
    <form
      className="vj-card vj-stack vj-form-narrow"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        const res = await market.saveDesk({
          kind,
          name: form.get("name"),
          profession: form.get("profession"),
          registration: form.get("registration") ?? "",
          presentation: form.get("presentation"),
          categoryIds: form.getAll("category"),
          areaKeys: kind === "legal" ? form.getAll("area") : [],
          states: form.getAll("state"),
          remote: form.get("remote") === "on",
          available: partner?.available ?? true,
          capacity: Number(form.get("capacity")),
        });
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onDone(res);
      }}
    >
      <h2 className="vj-card-title">{partner ? "Mudar cadastro" : "Atender pela plataforma"}</h2>
      <p>
        Você recebe solicitações da sua área, uma por vez, e escolhe aceitar ou recusar. O cadastro
        é interno: não há vitrine nem anúncio.
      </p>
      <p>
        {kind === "legal"
          ? "Na advocacia, a plataforma não fica com parte dos honorários. Você paga só o seu plano."
          : "A comissão da plataforma é de 10% em serviços e 15% em produtos digitais. Você vê o valor líquido em Meus ganhos."}
      </p>
      <label className="vj-stack" htmlFor="p-tipo">
        Você atende como
        <Select
          id="p-tipo"
          value={kind}
          onChange={(event) => setKind(event.target.value as "legal" | "service")}
        >
          <option value="service">Prestador de serviço (não advocacia)</option>
          <option value="legal">Advogado</option>
        </Select>
      </label>
      {kind === "legal" && !desk.lawyerApproved ? (
        <Alert tone="info" title="Primeiro, a sua OAB">
          Faça o <a href="/app/parceiro">cadastro de advogado</a> para conferirmos a inscrição.
        </Alert>
      ) : null}
      {kind === "legal" && !desk.legalOpen ? (
        <Alert tone="info" title="Casos de advocacia ainda não são encaminhados">
          Você pode deixar o cadastro pronto.
        </Alert>
      ) : null}
      <label className="vj-stack" htmlFor="p-nome">
        Nome profissional
        <Input
          id="p-nome"
          name="name"
          required
          minLength={3}
          maxLength={160}
          defaultValue={partner?.name}
        />
      </label>
      <label className="vj-stack" htmlFor="p-prof">
        Profissão
        <Input
          id="p-prof"
          name="profession"
          required
          minLength={3}
          maxLength={120}
          placeholder={kind === "legal" ? "Advogada" : "Tradutora, contador, perito"}
          defaultValue={partner?.profession}
        />
      </label>
      {kind === "service" ? (
        <label className="vj-stack" htmlFor="p-reg">
          Registro profissional (se houver)
          <Input
            id="p-reg"
            name="registration"
            maxLength={80}
            placeholder="CRC, CREA, matrícula"
            defaultValue={partner?.registration ?? ""}
          />
        </label>
      ) : null}
      <label className="vj-stack" htmlFor="p-texto">
        Experiência (só a nossa equipe lê)
        <Textarea
          id="p-texto"
          name="presentation"
          rows={3}
          maxLength={2_000}
          defaultValue={partner?.presentation}
        />
      </label>
      <fieldset className="vj-stack vj-plain">
        <legend>Serviços que atende</legend>
        {services.map((item) => (
          <label key={item.id} className="vj-check">
            <input
              type="checkbox"
              name="category"
              value={item.id}
              defaultChecked={partner?.categoryIds.includes(item.id)}
            />
            {item.name}
          </label>
        ))}
      </fieldset>
      {kind === "legal" ? (
        <fieldset className="vj-stack vj-plain">
          <legend>Áreas do direito em que atua</legend>
          <p className="vj-hint">Você só recebe casos das áreas marcadas.</p>
          {LEGAL_AREA_GROUPS.map((group) => (
            <details key={group}>
              <summary>{group}</summary>
              <div className="vj-stack">
                {LEGAL_AREAS.filter((area) => area.group === group).map((area) => (
                  <label key={area.key} className="vj-check">
                    <input
                      type="checkbox"
                      name="area"
                      value={area.key}
                      defaultChecked={partner?.areaKeys.includes(area.key)}
                    />
                    {area.name}
                  </label>
                ))}
              </div>
            </details>
          ))}
        </fieldset>
      ) : null}
      <label className="vj-check">
        <input type="checkbox" name="remote" defaultChecked={partner?.remote ?? true} />
        Atendo on-line, em todo o Brasil
      </label>
      <label className="vj-stack" htmlFor="p-uf">
        Estados em que atendo presencialmente
        <select
          id="p-uf"
          className="vj-input"
          name="state"
          multiple
          size={5}
          defaultValue={partner?.states ?? []}
        >
          {STATES.map((state) => (
            <option key={state}>{state}</option>
          ))}
        </select>
      </label>
      <label className="vj-stack" htmlFor="p-cap">
        Atendimentos ao mesmo tempo
        <Input
          id="p-cap"
          name="capacity"
          type="number"
          min={1}
          max={50}
          required
          defaultValue={partner?.capacity ?? 5}
        />
      </label>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy}>
          {partner ? "Salvar" : "Enviar para conferência"}
        </Button>
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}
