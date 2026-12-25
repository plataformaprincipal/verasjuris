"use client";

import { Alert, Button, ButtonLink, Input, Select } from "@verasjuris/ui";
import { useState, type FormEvent, type ReactNode } from "react";
import { hubError, isApiFailure } from "../lib/integration-hub";
import { publicAi, type DemoItem } from "../lib/public-ai";
import { Markdown } from "./assistant/markdown";
import { PublicChat } from "./assistant/public-chat";

const TABS = [
  { key: "pergunta", label: "Perguntar à IA" },
  { key: "documento", label: "Entender documento" },
  { key: "texto", label: "Escrever texto" },
  { key: "prazo", label: "Calcular prazo" },
  { key: "cnpj", label: "Consultar CNPJ" },
  { key: "lei", label: "Projeto de lei" },
  { key: "diario", label: "Diário oficial" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const CITIES = [
  ["2507507", "João Pessoa, PB"],
  ["2504009", "Campina Grande, PB"],
  ["2611606", "Recife, PE"],
  ["2408102", "Natal, RN"],
  ["2304400", "Fortaleza, CE"],
  ["2927408", "Salvador, BA"],
  ["3304557", "Rio de Janeiro, RJ"],
  ["3550308", "São Paulo, SP"],
] as const;
const date = (iso: string) => iso.split("-").reverse().join("/");

/** Demonstrações com resultado real. Cada uma tem limite diário no servidor. */
export function HomeTry() {
  const [tab, setTab] = useState<Tab>("pergunta");
  const move = (step: number) => {
    const at = TABS.findIndex((item) => item.key === tab);
    const next = TABS[(at + step + TABS.length) % TABS.length]!;
    setTab(next.key);
    document.getElementById(`teste-${next.key}`)?.focus();
  };
  return (
    <div id="teste" className="vj-card vj-try">
      <div className="vj-try-tabs" role="tablist" aria-label="Testes grátis">
        {TABS.map((item) => (
          <button
            key={item.key}
            id={`teste-${item.key}`}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            aria-controls="teste-painel"
            tabIndex={tab === item.key ? 0 : -1}
            onClick={() => setTab(item.key)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") move(1);
              if (event.key === "ArrowLeft") move(-1);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        id="teste-painel"
        role="tabpanel"
        aria-labelledby={`teste-${tab}`}
        className="vj-try-panel"
      >
        {tab === "pergunta" ? (
          <PublicChat
            key="pergunta"
            ideas={[
              "Comprei com defeito. Posso devolver?",
              "Fui demitido. O que tenho a receber?",
              "Preciso de advogado no juizado?",
            ]}
          />
        ) : tab === "texto" ? (
          <PublicChat
            key="texto"
            ideas={[
              "Escreva um recibo de pagamento de aluguel",
              "Escreva uma reclamação para o Procon",
              "Escreva uma notificação de cobrança educada",
            ]}
          />
        ) : tab === "documento" ? (
          <DocumentTry />
        ) : tab === "prazo" ? (
          <DeadlineTry />
        ) : (
          <LookupTry key={tab} kind={tab} />
        )}
      </div>
    </div>
  );
}

function useTry() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run<T extends object>(action: () => Promise<T>, done: (value: T) => void) {
    setBusy(true);
    setError(null);
    const res = await action();
    setBusy(false);
    if (isApiFailure(res)) setError(hubError(res));
    else done(res);
  }
  return { busy, error, run };
}

function TryForm({
  onSubmit,
  busy,
  label,
  error,
  children,
}: {
  onSubmit: (form: FormData) => void;
  busy: boolean;
  label: string;
  error: string | null;
  children: ReactNode;
}) {
  return (
    <>
      <form
        className="vj-try-form"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget));
        }}
      >
        {children}
        <Button type="submit" loading={busy}>
          {label}
        </Button>
      </form>
      {error ? <Alert tone="warning" title={error} /> : null}
    </>
  );
}

function DocumentTry() {
  const { busy, error, run } = useTry();
  const [summary, setSummary] = useState<string | null>(null);
  return (
    <div className="vj-stack">
      <p>
        Envie um contrato, uma carta ou uma decisão. A IA lê e explica em linguagem simples. O
        arquivo não fica guardado.
      </p>
      <TryForm
        busy={busy}
        error={error}
        label="Explicar documento"
        onSubmit={(form) => {
          const file = form.get("file");
          if (file instanceof File && file.size)
            void run(
              () => publicAi.document(file),
              (value) => "summary" in value && setSummary(value.summary),
            );
        }}
      >
        <label htmlFor="t-doc">
          PDF, Word, texto ou foto, até 4 MB
          <Input
            id="t-doc"
            name="file"
            type="file"
            required
            accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
          />
        </label>
      </TryForm>
      <div aria-live="polite">{summary ? <Markdown text={summary} /> : null}</div>
      {summary ? (
        <div>
          <ButtonLink href="/cadastro">Criar conta para guardar e perguntar mais</ButtonLink>
        </div>
      ) : null}
    </div>
  );
}

function DeadlineTry() {
  const { busy, error, run } = useTry();
  const [result, setResult] = useState<{
    publishedOn: string;
    termStartsOn: string;
    dueOn: string;
  } | null>(null);
  return (
    <div className="vj-stack">
      <p>Prazo em dias úteis do CPC, com feriados nacionais e o recesso de fim de ano.</p>
      <TryForm
        busy={busy}
        error={error}
        label="Calcular"
        onSubmit={(form) =>
          void run(
            () => publicAi.deadline(String(form.get("date")), String(form.get("days"))),
            (value) => "dueOn" in value && setResult(value),
          )
        }
      >
        <label htmlFor="t-data">
          Disponibilizado no diário em
          <Input id="t-data" name="date" type="date" required />
        </label>
        <label htmlFor="t-dias">
          Dias úteis
          <Input
            id="t-dias"
            name="days"
            type="number"
            min={1}
            max={180}
            defaultValue={15}
            required
          />
        </label>
      </TryForm>
      <div aria-live="polite">
        {result ? (
          <>
            <p className="vj-try-answer">Vence em {date(result.dueOn)}</p>
            <p className="vj-meta">
              Publicado em {date(result.publishedOn)}. A contagem começa em{" "}
              {date(result.termStartsOn)}. Confira feriados locais.
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}

function LookupTry({ kind }: { kind: "cnpj" | "lei" | "diario" }) {
  const { busy, error, run } = useTry();
  const [found, setFound] = useState<{ source: string; items: DemoItem[] } | null>(null);
  const key = kind === "lei" ? "proposicao" : kind;
  return (
    <div className="vj-stack">
      <p>
        {kind === "cnpj"
          ? "Situação, atividade e cidade de qualquer empresa."
          : kind === "lei"
            ? "Encontre um projeto e acompanhe a tramitação na Câmara."
            : "Procure um nome ou assunto no diário oficial do município."}
      </p>
      <TryForm
        busy={busy}
        error={error}
        label="Consultar"
        onSubmit={(form) =>
          void run(
            () =>
              publicAi.lookup(
                key,
                Object.fromEntries([...form].map(([name, value]) => [name, String(value)])),
              ),
            (value) => "items" in value && setFound(value),
          )
        }
      >
        {kind === "cnpj" ? (
          <label htmlFor="t-cnpj">
            CNPJ
            <Input id="t-cnpj" name="cnpj" required maxLength={20} autoComplete="off" />
          </label>
        ) : kind === "lei" ? (
          <>
            <label htmlFor="t-tipo">
              Tipo
              <Select id="t-tipo" name="sigla">
                {["PL", "PEC", "PLP", "MPV", "PDL"].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </Select>
            </label>
            <label htmlFor="t-num">
              Número
              <Input id="t-num" name="numero" inputMode="numeric" required maxLength={6} />
            </label>
            <label htmlFor="t-ano">
              Ano
              <Input id="t-ano" name="ano" inputMode="numeric" required maxLength={4} />
            </label>
          </>
        ) : (
          <>
            <label htmlFor="t-termo">
              O que procurar
              <Input id="t-termo" name="termo" required minLength={3} maxLength={80} />
            </label>
            <label htmlFor="t-cidade">
              Município
              <Select id="t-cidade" name="municipio">
                {CITIES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </Select>
            </label>
          </>
        )}
      </TryForm>
      <div aria-live="polite" className="vj-stack">
        {found?.items.length === 0 ? (
          <p>
            {kind === "cnpj"
              ? "Não achamos este CNPJ. Confira os números. Empresa aberta há poucas semanas pode ainda não aparecer."
              : "Nada encontrado."}
          </p>
        ) : null}
        {found?.items.map((item) => (
          <article key={`${item.title}-${item.href}`} className="vj-try-result">
            <h3>{item.title}</h3>
            <dl>
              {item.fields.map((part) => (
                <div key={part.label}>
                  <dt>{part.label}</dt>
                  <dd>{part.value}</dd>
                </div>
              ))}
            </dl>
            {item.href ? (
              <a href={item.href} target="_blank" rel="noreferrer">
                Abrir na fonte
              </a>
            ) : null}
          </article>
        ))}
        {found ? <p className="vj-meta">Fonte: {found.source}.</p> : null}
      </div>
    </div>
  );
}
