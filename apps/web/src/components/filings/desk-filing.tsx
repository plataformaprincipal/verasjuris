"use client";

import { Alert, Badge, Button, FormField, Input, Select, Textarea } from "@verasjuris/ui";
import { FILING_GROUPS, FILING_STATUS, SHARE_STATUS, shareCents } from "@verasjuris/validation";
import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import { filingDesk, filingTone, priceText, type DeskFiling } from "../../lib/filings";
import { money } from "../../lib/integration-hub";
import type { ApiFailure } from "../../lib/types";
import { usePage } from "../business/use-page";
import { cents } from "../market/quote-form";
import { FilingHistory } from "./history";
import { readLines, readTerms, TermsFields } from "./terms-fields";

type Act = (key: string, task: () => Promise<DeskFiling | ApiFailure>) => Promise<boolean>;
type Props = { filing: DeskFiling; act: Act; busy: string | null };

export function DeskFilingView({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, setData, error, notice, busy, run, pending } = usePage(
    useCallback(() => filingDesk.open(id), [id]),
  );
  if (!data) return pending;
  const act: Act = async (key, task) => {
    const res = await run(key, task, "Salvo");
    if (res) setData(res);
    return res !== null;
  };
  const props = { filing: data, act, busy };
  const url = (documentId: string) => filingDesk.fileUrl(id, documentId);
  const working = ["documents", "review", "filed", "requirement"].includes(data.status);
  const shared = data.terms && data.terms.shareBase !== "none" && data.terms.shareBps > 0;
  return (
    <>
      <div>
        <Button variant="ghost" onClick={onClose}>
          Voltar para a fila
        </Button>
      </div>
      <section className="vj-card vj-stack">
        <h2 className="vj-card-title">{data.title}</h2>
        <p>
          <Badge tone={filingTone(data.status)}>{FILING_STATUS[data.status]}</Badge>
        </p>
        <p>
          <strong>{data.client}</strong>
          {data.signerName ? `. Assina: ${data.signerName}, ${data.signerDocument}` : ""}
        </p>
        {data.terms ? <p>{priceText(data.terms)}</p> : null}
        {data.terms?.shareBase === "property" && data.baseCents ? (
          <p>Valor do imóvel informado: {money(data.baseCents)}. Confira no documento.</p>
        ) : null}
        {data.description ? <p className="vj-prewrap">{data.description}</p> : null}
      </section>
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}

      {["quoting", "quoted"].includes(data.status) ? <Quote {...props} /> : null}
      <section className="vj-card vj-stack">
        <h2 className="vj-card-title">Documentos do cliente</h2>
        <ul className="vj-rows">
          {data.files.map((item) => (
            <li key={item.label}>
              <span>{item.label}</span>
              {item.documentId ? (
                <a href={url(item.documentId)}>Baixar</a>
              ) : (
                <Badge tone="warning">Falta</Badge>
              )}
            </li>
          ))}
        </ul>
      </section>
      {working ? <Draft {...props} /> : null}
      {working ? <Steps key={data.status} {...props} /> : null}
      {shared && (working || data.status === "done") ? <Share {...props} /> : null}
      <Form
        title="Escrever ao cliente"
        busy={busy === "note"}
        onSend={(form) =>
          act("note", () => filingDesk.act(id, "notes", { text: form.get("text") }))
        }
      >
        <FormField id="d-note" label="Mensagem">
          <Textarea id="d-note" name="text" rows={3} required minLength={2} maxLength={3000} />
        </FormField>
      </Form>
      <FilingHistory filing={data} fileUrl={url} staff />
      {["quoting", "quoted", "awaiting_payment"].includes(data.status) ? (
        <Form
          title="Recusar pedido"
          button="Recusar"
          busy={busy === "cancel"}
          onSend={(form) =>
            act("cancel", () =>
              filingDesk.act(id, "step", { action: "cancel", text: form.get("text") }),
            )
          }
        >
          <FormField id="d-cancel" label="Motivo, que o cliente vai ler">
            <Input id="d-cancel" name="text" required minLength={5} maxLength={1000} />
          </FormField>
        </Form>
      ) : null}
    </>
  );
}

function Form({
  title,
  button = "Enviar",
  busy,
  onSend,
  children,
}: {
  title: string;
  button?: string;
  busy: boolean;
  onSend: (form: FormData) => Promise<boolean>;
  children: ReactNode;
}) {
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const element = event.currentTarget;
        void onSend(new FormData(element)).then((ok) => ok && element.reset());
      }}
    >
      <h2 className="vj-card-title">{title}</h2>
      {children}
      <div>
        <Button type="submit" loading={busy}>
          {button}
        </Button>
      </div>
    </form>
  );
}

function Quote({ filing, act, busy }: Props) {
  const [save, setSave] = useState(false);
  return (
    <Form
      title="Orçamento"
      button="Enviar orçamento"
      busy={busy === "quote"}
      onSend={(form) =>
        act("quote", () =>
          filingDesk.act(filing.id, "quote", {
            title: form.get("title"),
            ...readTerms(form),
            fixedCents: cents(form.get("fixed")) ?? 0,
            officialFeesCents: form.get("fees") ? (cents(form.get("fees")) ?? null) : null,
            dueDays: Number(form.get("dueDays")),
            validDays: Number(form.get("validDays")),
            note: form.get("note"),
            documents: readLines(form.get("documents")),
            saveToCatalog: save,
            groupKey: form.get("groupKey") ?? "outros",
          }),
        )
      }
    >
      <FormField id="o-title" label="Nome do serviço">
        <Input id="o-title" name="title" required minLength={3} defaultValue={filing.title} />
      </FormField>
      <TermsFields terms={filing.terms} />
      <div className="vj-filters">
        <label htmlFor="o-fees">
          Taxas oficiais previstas, em R$
          <Input id="o-fees" name="fees" inputMode="decimal" />
        </label>
        <label htmlFor="o-due">
          Dias para dar entrada
          <Input id="o-due" name="dueDays" type="number" min={1} max={365} defaultValue={5} />
        </label>
        <label htmlFor="o-valid">
          Validade do preço, em dias
          <Input id="o-valid" name="validDays" type="number" min={1} max={90} defaultValue={15} />
        </label>
      </div>
      <FormField id="o-docs" label="Documentos para pedir, um por linha">
        <Textarea id="o-docs" name="documents" rows={4} />
      </FormField>
      <FormField id="o-note" label="Explicação para o cliente">
        <Textarea id="o-note" name="note" rows={3} maxLength={2000} />
      </FormField>
      <label className="vj-check">
        <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
        <span>Guardar no catálogo com este preço</span>
      </label>
      {save ? (
        <FormField id="o-group" label="Assunto no catálogo">
          <Select id="o-group" name="groupKey" defaultValue="outros">
            {FILING_GROUPS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
    </Form>
  );
}

function Draft({ filing, act, busy }: Props) {
  return (
    <section className="vj-card vj-stack">
      <h2 className="vj-card-title">Minuta do requerimento</h2>
      {filing.draft === null ? (
        <p>A IA escreve o rascunho com o relato e os documentos. Confira tudo antes de usar.</p>
      ) : (
        <form
          className="vj-stack"
          onSubmit={(event) => {
            event.preventDefault();
            const text = new FormData(event.currentTarget).get("text");
            void act("save-draft", () => filingDesk.act(filing.id, "draft", { text }, "PUT"));
          }}
        >
          <FormField id="m-text" label="Texto">
            <Textarea
              key={filing.draft}
              id="m-text"
              name="text"
              rows={14}
              required
              defaultValue={filing.draft}
            />
          </FormField>
          <div className="vj-inline-actions">
            <Button type="submit" variant="secondary" loading={busy === "save-draft"}>
              Salvar
            </Button>
            <a href={filingDesk.draftUrl(filing.id)}>Baixar em Word</a>
          </div>
        </form>
      )}
      <div>
        <Button
          variant={filing.draft === null ? "primary" : "ghost"}
          loading={busy === "draft"}
          onClick={() => void act("draft", () => filingDesk.act(filing.id, "draft"))}
        >
          {filing.draft === null ? "Escrever minuta" : "Escrever de novo"}
        </Button>
      </div>
    </section>
  );
}

/** Envia o arquivo antes, se houver, e segue com o que ele comprova. */
async function withFile<T extends DeskFiling>(
  id: string,
  form: FormData,
  next: (documentId: string | undefined) => Promise<T | ApiFailure>,
): Promise<T | ApiFailure> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return next(undefined);
  const sent = await filingDesk.upload(id, file);
  return "documentId" in sent ? next(sent.documentId) : sent;
}
const FileField = ({ id, label }: { id: string; label: string }) => (
  <FormField id={id} label={label}>
    <Input id={id} name="file" type="file" accept="application/pdf,image/jpeg,image/png" />
  </FormField>
);

const STEPS = [
  ["file", "Dei entrada"],
  ["requirement", "Chegou exigência"],
  ["done", "Concluí"],
  ["review", "Voltar para conferência"],
] as const;

function Steps({ filing, act, busy }: Props) {
  const [action, setAction] = useState<(typeof STEPS)[number][0]>(
    filing.status === "filed" ? "done" : "file",
  );
  return (
    <Form
      title="Andamento"
      button="Registrar"
      busy={busy === "step"}
      onSend={(form) =>
        act("step", () =>
          withFile(filing.id, form, (documentId) =>
            filingDesk.act(filing.id, "step", {
              action,
              ...(action === "file"
                ? { protocol: form.get("protocol"), office: form.get("office") }
                : {}),
              ...(action === "requirement" || action === "done" ? { text: form.get("text") } : {}),
              ...(form.get("dueOn") ? { dueOn: form.get("dueOn") } : {}),
              ...(documentId ? { documentId } : {}),
            }),
          ),
        )
      }
    >
      <FormField id="g-action" label="O que aconteceu">
        <Select
          id="g-action"
          value={action}
          onChange={(e) => setAction(e.target.value as typeof action)}
        >
          {STEPS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </FormField>
      {action === "file" ? (
        <>
          <FormField id="g-office" label="Cartório ou órgão">
            <Input id="g-office" name="office" required minLength={2} />
          </FormField>
          <FormField id="g-protocol" label="Número do protocolo">
            <Input id="g-protocol" name="protocol" required minLength={2} />
          </FormField>
          <FileField id="g-file" label="Comprovante" />
        </>
      ) : null}
      {action === "requirement" ? (
        <>
          <FormField id="g-text" label="O que o cliente precisa fazer">
            <Textarea id="g-text" name="text" rows={3} required minLength={5} />
          </FormField>
          <FormField id="g-due" label="Responder até">
            <Input id="g-due" name="dueOn" type="date" />
          </FormField>
        </>
      ) : null}
      {action === "done" ? (
        <>
          <FormField id="g-result" label="Resultado">
            <Textarea id="g-result" name="text" rows={3} required minLength={5} />
          </FormField>
          <FileField id="g-file" label="Documento final" />
        </>
      ) : null}
    </Form>
  );
}

function Share({ filing, act, busy }: Props) {
  const [value, setValue] = useState("");
  const terms = filing.terms!;
  const base = cents(value) ?? 0;
  const amount =
    shareCents(terms, base) -
    (terms.shareBase === "property" ? shareCents(terms, filing.baseCents ?? 0) : 0);
  return (
    <>
      {filing.shares.map((item) => (
        <section key={item.id} className="vj-card vj-stack">
          <h2 className="vj-card-title">Percentual: {money(item.amountCents)}</h2>
          <Badge tone={item.status === "paid" ? "success" : "neutral"}>
            {SHARE_STATUS[item.status]}
          </Badge>
          {item.clientNote ? <p>Cliente: {item.clientNote}</p> : null}
          {["proposed", "contested", "awaiting_payment"].includes(item.status) ? (
            <div>
              <Button
                variant="ghost"
                loading={busy === item.id}
                onClick={() =>
                  void act(item.id, () => filingDesk.act(filing.id, `shares/${item.id}/waive`))
                }
              >
                Dispensar
              </Button>
            </div>
          ) : null}
        </section>
      ))}
      <Form
        title="Cobrar percentual"
        button="Enviar para o cliente conferir"
        busy={busy === "share"}
        onSend={(form) =>
          act("share", () =>
            withFile(filing.id, form, (documentId) =>
              filingDesk.act(filing.id, "shares", {
                baseCents: base,
                explanation: form.get("explanation"),
                ...(documentId ? { documentId } : {}),
              }),
            ),
          )
        }
      >
        <FormField
          id="h-base"
          label={
            {
              gain: "Quanto o cliente recebeu ou economizou, em R$",
              auction: "Valor arrematado, em R$",
              tender: "Quanto o órgão pagou, em R$",
              sale: "Valor da venda, em R$",
              property: "Valor correto do imóvel, em R$",
              none: "",
            }[terms.shareBase]
          }
          hint={
            terms.shareBase === "gain"
              ? "Atrasados: o valor recebido. Dívida: o desconto. Isenção: a economia de 12 meses."
              : undefined
          }
        >
          <Input
            id="h-base"
            inputMode="decimal"
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </FormField>
        <p role="status">
          Percentual: <strong>{money(Math.max(0, amount))}</strong>
        </p>
        <FormField id="h-text" label="Explique a conta">
          <Textarea id="h-text" name="explanation" rows={3} required minLength={10} />
        </FormField>
        <FileField id="h-file" label="Comprovante do ganho" />
      </Form>
    </>
  );
}
