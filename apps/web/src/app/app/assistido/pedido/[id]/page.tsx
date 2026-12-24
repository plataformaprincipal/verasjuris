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
  Textarea,
} from "@verasjuris/ui";
import { FALLBACK_MODES } from "@verasjuris/types";
import {
  ASSISTED_OUTCOME_LABELS,
  ASSISTED_OUTCOMES,
  ASSISTED_STATUS_LABELS,
  renderAssistedText,
  renderAssistedUrl,
  type AssistedGuide,
  type AssistedOutcome,
  type AssistedQuestion,
  type AssistedService,
} from "@verasjuris/validation";
import { ExternalLink } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CallLawyer } from "../../../../../components/assisted/call-lawyer";
import { OrgGate } from "../../../../../components/assisted/org-gate";
import { DocumentPicker, uploadOrgDocument } from "../../../../../components/document-picker";
import {
  assisted,
  dueText,
  dueTone,
  formatDate,
  type AssistedRequest,
} from "../../../../../lib/assisted";
import { hubError, isApiFailure } from "../../../../../lib/integration-hub";
import { fetchMatters } from "../../../../../lib/matters";
import type { ApiFailure } from "../../../../../lib/types";

type Result = { request: AssistedRequest } | ApiFailure;
type Act = (task: () => Promise<Result>) => Promise<boolean>;

export default function AssistedRequestPage() {
  const { id } = useParams<{ id: string }>();
  return <OrgGate>{(context) => <RequestView key={id} id={id} {...context} />}</OrgGate>;
}

function RequestView({ id, orgId, canWrite }: { id: string; orgId: string; canWrite: boolean }) {
  const router = useRouter();
  const [request, setRequest] = useState<AssistedRequest | null>(null);
  const [guide, setGuide] = useState<AssistedGuide | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [res, guides] = await Promise.all([assisted.get(orgId, id), assisted.guides(orgId)]);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setRequest(res.request);
    setAnswers(res.request.answers);
    if (!isApiFailure(guides)) {
      setGuide(guides.items.find((item) => item.key === res.request.guideKey) ?? null);
    }
  }, [orgId, id]);
  useEffect(() => void load(), [load]);

  const act: Act = async (task) => {
    setBusy(true);
    setError(null);
    const res = await task();
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return false;
    }
    setRequest(res.request);
    return true;
  };

  if (!request) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando pedido" />
    );
  }
  const service = guide?.services.find((item) => item.key === request.serviceKey) ?? null;
  const locked = !canWrite || request.status === "closed";
  const preparing = request.status === "preparing";
  // Nuvem e agenda da própria pessoa: não há protocolo, prazo nem advogado a chamar.
  const ownTool = request.guideKey in FALLBACK_MODES;
  const shared = { orgId, request, act, busy, locked, ownTool };
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Painel", href: "/app" },
          { label: "Assistido", href: "/app/assistido" },
          { label: request.title },
        ]}
      />
      <PageHeader
        title={request.title}
        description={
          request.status === "closed" && request.outcome
            ? `Encerrado: ${ASSISTED_OUTCOME_LABELS[request.outcome].toLowerCase()}.`
            : ASSISTED_STATUS_LABELS[request.status]
        }
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {guide && guide.notices.length > 0 && preparing ? (
        <Alert tone="info" title="Importante">
          <ul className="vj-notice-list">
            {guide.notices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {preparing ? null : <Deadlines {...shared} service={service} />}
      {service ? (
        <>
          {preparing && startsFromNotice(service) ? (
            <Deadlines {...shared} service={service} />
          ) : null}
          {service.questions.length > 0 ? (
            <Questions {...shared} service={service} answers={answers} onChange={setAnswers} />
          ) : null}
          {service.documents.length > 0 ? <Checklist {...shared} service={service} /> : null}
          {service.template ? <ReadyText service={service} answers={answers} /> : null}
          <Send service={service} answers={answers} ownTool={ownTool} />
        </>
      ) : (
        <Alert tone="info" title="Roteiro em revisão">
          Seus dados, protocolo e prazos continuam aqui.
        </Alert>
      )}
      {ownTool ? null : (
        <>
          {preparing ? <Protocol {...shared} /> : <Filed request={request} />}
          <CallLawyer
            orgId={orgId}
            request={request}
            area={guide?.area ?? null}
            locked={locked}
            onChanged={() => void load()}
          />
        </>
      )}
      {locked ? null : (
        <Finish
          {...shared}
          onDelete={async () => {
            const res = await assisted.remove(orgId, id);
            if (isApiFailure(res)) setError(hubError(res));
            else router.push("/app/assistido");
          }}
        />
      )}
    </div>
  );
}

/** Recurso e defesa já nascem com prazo correndo; benefício novo, não. */
const startsFromNotice = (service: AssistedService) =>
  service.deadlines.some(
    (rule) => rule.from === "notice" && (rule.key !== "exigencia" || service.key === "exigencia"),
  );

type Shared = {
  orgId: string;
  request: AssistedRequest;
  act: Act;
  busy: boolean;
  locked: boolean;
  ownTool: boolean;
};

function Questions({
  orgId,
  request,
  act,
  busy,
  locked,
  service,
  answers,
  onChange,
}: Shared & {
  service: AssistedService;
  answers: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) {
  const [saved, setSaved] = useState(false);
  return (
    <section className="vj-card" aria-labelledby="perguntas">
      <form
        className="vj-stack vj-form-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          const filled = Object.fromEntries(
            Object.entries(answers).filter(([, value]) => value.trim()),
          );
          void act(() => assisted.update(orgId, request.id, { answers: filled })).then(setSaved);
        }}
      >
        <h2 id="perguntas" className="vj-card-title">
          Perguntas
        </h2>
        {service.questions.map((item) => (
          <FormField
            key={item.key}
            id={`q-${item.key}`}
            label={item.required ? item.label : `${item.label} (opcional)`}
            hint={item.help}
          >
            <Answer
              question={item}
              value={answers[item.key] ?? ""}
              disabled={locked}
              onChange={(value) => {
                setSaved(false);
                onChange({ ...answers, [item.key]: value });
              }}
            />
          </FormField>
        ))}
        {locked ? null : (
          <div className="vj-form-actions">
            <Button type="submit" loading={busy}>
              Salvar respostas
            </Button>
            <span role="status" className="vj-hint">
              {saved ? "Salvo. O texto abaixo já foi atualizado." : ""}
            </span>
          </div>
        )}
      </form>
    </section>
  );
}

function Answer({
  question,
  value,
  disabled,
  onChange,
}: {
  question: AssistedQuestion;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const shared = {
    id: `q-${question.key}`,
    value,
    disabled,
    "aria-describedby": question.help ? `q-${question.key}-hint` : undefined,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  if (question.type === "long") return <Textarea {...shared} rows={4} maxLength={4000} />;
  if (question.type === "date") return <Input {...shared} type="date" />;
  if (question.type === "choice") {
    return (
      <Select {...shared}>
        <option value="">Selecione</option>
        {(question.options ?? []).map((option) => (
          <option key={option}>{option}</option>
        ))}
      </Select>
    );
  }
  return <Input {...shared} maxLength={300} />;
}

function Checklist({
  orgId,
  request,
  act,
  busy,
  locked,
  service,
}: Shared & { service: AssistedService }) {
  const [message, setMessage] = useState<string | null>(null);
  const state = (key: string) =>
    request.documents.find((item) => item.key === key) ?? { key, done: false, documentId: null };
  const save = (key: string, patch: { done?: boolean; documentId?: string | null }) =>
    act(() =>
      assisted.update(orgId, request.id, {
        documents: service.documents.map((item) => ({
          ...state(item.key),
          ...(item.key === key ? patch : {}),
        })),
      }),
    );
  const required = service.documents.filter((item) => item.required);
  const ready = required.filter((item) => state(item.key).done).length;
  return (
    <section className="vj-card vj-stack" aria-labelledby="documentos">
      <h2 id="documentos" className="vj-card-title">
        Documentos
      </h2>
      <p className="vj-hint">
        {ready} de {required.length} obrigatórios prontos.
      </p>
      {message ? <Alert tone="error" title={message} /> : null}
      <ul className="vj-checklist">
        {service.documents.map((item) => {
          const current = state(item.key);
          return (
            <li key={item.key}>
              <label className="vj-check">
                <input
                  type="checkbox"
                  checked={current.done}
                  disabled={locked || busy}
                  onChange={(event) => void save(item.key, { done: event.target.checked })}
                />
                <span>
                  {item.label}
                  {item.required || /\bse\b/i.test(item.label) ? "" : " (opcional)"}
                </span>
              </label>
              {locked ? null : (
                <label className="vj-button vj-button-ghost vj-upload">
                  {current.documentId ? "Trocar arquivo" : "Guardar arquivo"}
                  <span className="vj-visually-hidden">: {item.label}</span>
                  <input
                    type="file"
                    className="vj-visually-hidden"
                    accept="application/pdf,image/*"
                    disabled={busy}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file) return;
                      setMessage(null);
                      void uploadOrgDocument(orgId, file, item.label).then((res) => {
                        if ("message" in res) setMessage(res.message);
                        else void save(item.key, { done: true, documentId: res.id });
                      });
                    }}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ReadyText({
  service,
  answers,
}: {
  service: AssistedService;
  answers: Record<string, string>;
}) {
  const [copied, setCopied] = useState(false);
  const content = renderAssistedText(service.template, answers);
  const missing = service.questions.filter(
    (item) => item.required && !answers[item.key]?.trim(),
  ).length;
  useEffect(() => {
    if (content) setCopied(false);
  }, [content]);
  return (
    <section className="vj-card vj-stack" aria-labelledby="texto">
      <h2 id="texto" className="vj-card-title">
        Texto pronto
      </h2>
      {missing > 0 ? (
        <p className="vj-hint">
          {missing === 1 ? "Falta 1 resposta" : `Faltam ${missing} respostas`}. O que falta não
          aparece no texto.
        </p>
      ) : null}
      <pre className="vj-ready-text">{content}</pre>
      <div className="vj-form-actions">
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard.writeText(content).then(() => setCopied(true))}
        >
          Copiar texto
        </Button>
        <span role="status" className="vj-hint">
          {copied ? "Copiado." : "Leia e ajuste antes de enviar."}
        </span>
      </div>
    </section>
  );
}

function Send({
  service,
  answers,
  ownTool,
}: {
  service: AssistedService;
  answers: Record<string, string>;
  ownTool: boolean;
}) {
  return (
    <section className="vj-card vj-stack" aria-labelledby="enviar">
      <h2 id="enviar" className="vj-card-title">
        {ownTool ? "Fazer na sua conta" : "Enviar no site oficial"}
      </h2>
      <ol className="vj-steps">
        {service.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="vj-form-actions">
        <a
          className="vj-button vj-button-primary"
          href={renderAssistedUrl(service.url, answers)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {service.buttonLabel} <ExternalLink size={16} aria-hidden="true" />
          <span className="vj-visually-hidden">(abre em nova aba)</span>
        </a>
      </div>
      <p className="vj-hint">
        {ownTool ? "Você usa o seu login." : "Quem envia é você, com o seu login."} O VerasJuris não
        pede a sua senha.
      </p>
    </section>
  );
}

function Protocol({ orgId, request, act, busy, locked }: Shared) {
  const [protocolNumber, setProtocolNumber] = useState("");
  const [protocolDate, setProtocolDate] = useState("");
  const [receiptDocumentId, setReceiptDocumentId] = useState("");
  if (locked) return null;
  return (
    <section className="vj-card" aria-labelledby="protocolo">
      <form
        className="vj-stack vj-form-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          void act(() =>
            assisted.file(orgId, request.id, {
              protocolNumber,
              protocolDate,
              ...(receiptDocumentId ? { receiptDocumentId } : {}),
            }),
          );
        }}
      >
        <h2 id="protocolo" className="vj-card-title">
          Já enviou? Registre o protocolo
        </h2>
        <FormField id="p-number" label="Número do protocolo ou do pedido">
          <Input
            id="p-number"
            required
            minLength={3}
            maxLength={80}
            value={protocolNumber}
            onChange={(e) => setProtocolNumber(e.target.value)}
          />
        </FormField>
        <FormField id="p-date" label="Data do envio">
          <Input
            id="p-date"
            type="date"
            required
            value={protocolDate}
            onChange={(e) => setProtocolDate(e.target.value)}
          />
        </FormField>
        <DocumentPicker
          orgId={orgId}
          label="Comprovante (opcional)"
          accept="application/pdf,image/*"
          value={receiptDocumentId}
          onChange={setReceiptDocumentId}
        />
        <div className="vj-form-actions">
          <Button type="submit" loading={busy}>
            Registrar protocolo
          </Button>
        </div>
      </form>
    </section>
  );
}

function Filed({ request }: { request: AssistedRequest }) {
  if (!request.protocolNumber) return null;
  return (
    <section className="vj-card vj-stack" aria-label="Protocolo">
      <h2 className="vj-card-title">Protocolo {request.protocolNumber}</h2>
      <p>Enviado em {formatDate(request.protocolDate!)}.</p>
      {request.receiptDocumentId ? (
        <p>
          <a href={`/app/documentos/${request.receiptDocumentId}`}>Abrir comprovante</a>
        </p>
      ) : null}
    </section>
  );
}

function Deadlines({
  orgId,
  request,
  act,
  busy,
  locked,
  service,
}: Shared & { service: AssistedService | null }) {
  const rules = service?.deadlines.filter((rule) => rule.from === "notice") ?? [];
  const preparing = request.status === "preparing";
  const [adding, setAdding] = useState(false);
  const [ruleKey, setRuleKey] = useState(rules[0]?.key ?? "");
  const rule = rules.find((item) => item.key === ruleKey);
  const [description, setDescription] = useState("");
  const [receivedOn, setReceivedOn] = useState("");
  const [dueOn, setDueOn] = useState("");

  return (
    <section className="vj-card vj-stack" aria-labelledby="prazos">
      <h2 id="prazos" className="vj-card-title">
        Prazos
      </h2>
      {request.deadlines.length === 0 ? (
        <p className="vj-hint">
          {preparing
            ? "Recebeu uma decisão ou notificação? Informe a data e o sistema avisa antes de vencer."
            : "Nenhum prazo aberto. Se o órgão pedir algo, registre aqui."}
        </p>
      ) : (
        <ul className="vj-checklist">
          {request.deadlines.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.label}</strong>
                <p className="vj-hint">{item.basis}</p>
                <span className={`vj-state vj-state-${item.doneAt ? "success" : dueTone(item)}`}>
                  {item.doneAt ? "Concluído" : dueText(item)}
                </span>
              </div>
              {locked || item.doneAt ? null : (
                <Button
                  variant="ghost"
                  disabled={busy}
                  aria-label={`Concluir: ${item.label}`}
                  onClick={() => void act(() => assisted.deadlineDone(orgId, request.id, item.id))}
                >
                  Concluir
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {locked ? null : adding ? (
        <form
          className="vj-stack vj-form-narrow"
          onSubmit={(event) => {
            event.preventDefault();
            void act(() =>
              assisted.requirement(orgId, request.id, {
                description: description || rule?.label,
                receivedOn,
                ...(dueOn ? { dueOn } : { days: rule?.days, counting: rule?.counting }),
              }),
            ).then((ok) => {
              if (!ok) return;
              setAdding(false);
              setDescription("");
              setReceivedOn("");
              setDueOn("");
            });
          }}
        >
          {rules.length > 1 ? (
            <FormField id="d-rule" label="Qual prazo?">
              <Select id="d-rule" value={ruleKey} onChange={(e) => setRuleKey(e.target.value)}>
                {rules.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </FormField>
          ) : null}
          <FormField
            id="d-desc"
            label={preparing ? "Observação (opcional)" : "O que o órgão pediu?"}
          >
            <Textarea
              id="d-desc"
              rows={2}
              required={!preparing}
              minLength={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>
          <FormField id="d-received" label="Quando você recebeu ou soube?">
            <Input
              id="d-received"
              type="date"
              required
              value={receivedOn}
              onChange={(e) => setReceivedOn(e.target.value)}
            />
          </FormField>
          <FormField
            id="d-due"
            label={rule ? "Data final, se estiver no aviso (opcional)" : "Data final"}
            hint={rule ? `Sem a data, contamos: ${rule.basis}` : undefined}
          >
            <Input
              id="d-due"
              type="date"
              required={!rule}
              value={dueOn}
              onChange={(e) => setDueOn(e.target.value)}
            />
          </FormField>
          <div className="vj-form-actions">
            <Button type="submit" loading={busy}>
              Guardar prazo
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setAdding(true)}>
            {preparing ? "Informar notificação" : "Registrar exigência"}
          </Button>
        </div>
      )}
    </section>
  );
}

function Finish({
  orgId,
  request,
  act,
  busy,
  ownTool,
  onDelete,
}: Shared & { onDelete: () => Promise<void> }) {
  const [matters, setMatters] = useState<Array<{ id: string; title: string }>>([]);
  const [outcome, setOutcome] = useState<AssistedOutcome | "">("");
  useEffect(() => {
    void fetchMatters(orgId, { limit: 100 }).then((res) => {
      if (!isApiFailure(res as never)) {
        setMatters((res as { items: Array<{ id: string; title: string }> }).items);
      }
    });
  }, [orgId]);
  return (
    <section className="vj-card vj-stack vj-form-narrow" aria-label="Organizar">
      {matters.length > 0 ? (
        <FormField id="f-matter" label="Caso ligado a este pedido">
          <Select
            id="f-matter"
            disabled={busy}
            value={request.legalMatterId ?? ""}
            onChange={(e) =>
              void act(() =>
                assisted.update(orgId, request.id, { legalMatterId: e.target.value || null }),
              )
            }
          >
            <option value="">Nenhum</option>
            {matters.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      {request.status === "preparing" ? (
        <div className="vj-form-actions">
          {ownTool ? (
            <Button
              disabled={busy}
              onClick={() => void act(() => assisted.close(orgId, request.id, "granted"))}
            >
              Concluir
            </Button>
          ) : null}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Descartar este pedido? As respostas serão apagadas.")) {
                void onDelete();
              }
            }}
          >
            Descartar pedido
          </Button>
        </div>
      ) : (
        <FormField id="f-outcome" label="Já saiu o resultado?">
          <div className="vj-doc-picker">
            <Select
              id="f-outcome"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as AssistedOutcome)}
            >
              <option value="">Selecione</option>
              {ASSISTED_OUTCOMES.map((item) => (
                <option key={item} value={item}>
                  {ASSISTED_OUTCOME_LABELS[item]}
                </option>
              ))}
            </Select>
            <Button
              variant="secondary"
              disabled={!outcome || busy}
              onClick={() =>
                void act(() => assisted.close(orgId, request.id, outcome as AssistedOutcome))
              }
            >
              Encerrar pedido
            </Button>
          </div>
        </FormField>
      )}
    </section>
  );
}
