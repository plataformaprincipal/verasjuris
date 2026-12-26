"use client";

import { Alert, Button, ErrorState, Input, LoadingState, PageHeader } from "@verasjuris/ui";
import type { AiSettings } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { api, hubError, isApiFailure } from "../../../../lib/integration-hub";

type Report = {
  settings: AiSettings;
  dayMicros: number;
  monthMicros: number;
  publicDayMicros: number;
  features: Array<{ feature: string; model: string | null; calls: number; micros: number }>;
  organizations: Array<{ name: string; calls: number; micros: number }>;
};
type View = {
  configured: boolean;
  report: Report;
  proof: {
    at: string;
    items: Array<{ key: string; label: string; ok: boolean; detail: string }>;
  } | null;
  diagnostic: { checkedAt: string; ok: boolean; detail: string; models: string[] } | null;
};

const MODELS = {
  economy: "Conversas e tarefas simples",
  advanced: "Modelo avançado",
  image: "Imagens",
  transcription: "Transcrição de voz",
} as const;
const CREDITS = {
  chat: "Mensagem simples",
  advanced: "Mensagem com modelo avançado",
  document: "Ler ou criar documento",
  analysis: "Análise jurídica",
  search: "Pesquisa na internet",
  image: "Criar imagem",
  transcription: "Cada minuto de voz",
  agent: "Rotina do agente",
} as const;
const CAPS = {
  platformDayMicros: "Plataforma, por dia",
  platformMonthMicros: "Plataforma, por mês",
  userDayMicros: "Cada pessoa, por dia",
  userMonthMicros: "Cada pessoa, por mês",
  freeMonthMicros: "Cada organização sem plano, por mês",
  publicDayMicros: "Visitantes do site, por dia",
} as const;
const FEATURE: Record<string, string> = {
  "assistant.chat": "Juris One",
  "assistant.image": "Imagens",
  "assistant.transcription": "Voz",
  "assistant.file": "Arquivos",
};

export default function AdminAiPage() {
  const [data, setData] = useState<View | null>(null);
  const [draft, setDraft] = useState<AiSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const show = useCallback((res: View | Parameters<typeof hubError>[0]) => {
    if (isApiFailure(res)) {
      setError(hubError(res));
      return false;
    }
    setData(res as View);
    setDraft((res as View).report.settings);
    return true;
  }, []);
  useEffect(() => {
    void api<View>("/platform/ai").then(show);
  }, [show]);

  if (!data || !draft) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando inteligência artificial" />
    );
  }
  const brl = (micros: number) =>
    ((micros / 1_000_000) * (draft.usdCents / 100)).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  const { report, diagnostic } = data;
  const share = Math.min(100, (report.monthMicros / draft.caps.platformMonthMicros) * 100);

  async function save(next: AiSettings, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await api<View>("/platform/ai", "PUT", next);
    setBusy(false);
    if (show(res)) setNotice(done);
  }

  return (
    <div className="vj-stack">
      <PageHeader
        title="Inteligência artificial"
        description="Gasto real, modelos, créditos e tetos. Ao chegar no teto, a IA para sozinha."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {!data.configured ? (
        <Alert tone="warning" title="A IA está desligada no servidor">
          Falta a chave da OpenAI ou a ativação na Vercel.
        </Alert>
      ) : null}

      <section className="vj-card vj-stack" aria-labelledby="provas">
        <h2 id="provas" className="vj-card-title">
          Prova de cada ferramenta
        </h2>
        <p>
          {data.proof?.items.length
            ? `Testadas de verdade na OpenAI em ${new Date(data.proof.at).toLocaleString("pt-BR")}.`
            : "Ainda não testadas."}
        </p>
        <ul className="vj-rows">
          {data.proof?.items.map((item) => (
            <li key={item.key}>
              <div>
                <strong>{item.label}</strong>
                <p>
                  <span className={`vj-state vj-state-${item.ok ? "success" : "error"}`}>
                    {item.ok ? "Funcionou" : "Falhou"}
                  </span>
                  {`. ${item.detail}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <div>
          <Button
            variant="secondary"
            loading={busy}
            loadingLabel="Testando"
            onClick={async () => {
              setBusy(true);
              setError(null);
              const res = await api<View>("/platform/ai/proof", "POST", {});
              setBusy(false);
              show(res);
            }}
          >
            Testar tudo agora
          </Button>
        </div>
        <p className="vj-meta">Cada teste completo custa alguns centavos na sua conta da OpenAI.</p>
      </section>

      <section className="vj-card vj-stack" aria-labelledby="conexao">
        <h2 id="conexao" className="vj-card-title">
          Conexão com a OpenAI
        </h2>
        <p className={`vj-state vj-state-${diagnostic?.ok ? "success" : "error"}`}>
          {diagnostic?.detail ?? "Ainda não verificada."}
        </p>
        {diagnostic ? (
          <p className="vj-meta">
            Verificada em {new Date(diagnostic.checkedAt).toLocaleString("pt-BR")}.
          </p>
        ) : null}
        <div className="vj-inline-actions">
          <Button
            variant="secondary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              const res = await api<View>("/platform/ai/check", "POST", {});
              setBusy(false);
              show(res);
            }}
          >
            Verificar agora
          </Button>
          <Button
            variant={draft.enabled ? "danger" : "primary"}
            disabled={busy}
            onClick={() => {
              if (!draft.enabled || window.confirm("Pausar a IA para todos agora?"))
                void save(
                  { ...report.settings, enabled: !report.settings.enabled },
                  report.settings.enabled ? "IA pausada." : "IA ligada.",
                );
            }}
          >
            {report.settings.enabled ? "Pausar a IA" : "Ligar a IA"}
          </Button>
        </div>
      </section>

      <section className="vj-stack" aria-labelledby="gasto">
        <h2 id="gasto" className="vj-section-title">
          Gasto
        </h2>
        <dl className="vj-figures">
          <div>
            <dt>Hoje</dt>
            <dd>{brl(report.dayMicros)}</dd>
          </div>
          <div>
            <dt>Este mês</dt>
            <dd>{brl(report.monthMicros)}</dd>
          </div>
          <div>
            <dt>Visitantes, hoje</dt>
            <dd>{brl(report.publicDayMicros)}</dd>
          </div>
          <div>
            <dt>Teto do mês</dt>
            <dd>
              {brl(draft.caps.platformMonthMicros)} ({share.toFixed(0)}% usado)
            </dd>
          </div>
        </dl>
        {[
          {
            title: "Por recurso",
            rows: report.features.map((item) => ({
              name: `${FEATURE[item.feature] ?? item.feature}${item.model ? ` (${item.model})` : ""}`,
              ...item,
            })),
          },
          { title: "Por organização", rows: report.organizations },
        ].map((table) =>
          table.rows.length ? (
            <div key={table.title} className="vj-table-wrap">
              <table className="vj-table">
                <thead>
                  <tr>
                    <th scope="col">{table.title}</th>
                    <th scope="col">Usos</th>
                    <th scope="col">Custo</th>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.name}>
                      <td>{row.name}</td>
                      <td>{row.calls.toLocaleString("pt-BR")}</td>
                      <td>{brl(row.micros)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null,
        )}
      </section>

      <form
        className="vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save(draft, "Alterações salvas.");
        }}
      >
        <fieldset className="vj-card vj-ai-fields">
          <legend>Modelos</legend>
          {Object.entries(MODELS).map(([key, label]) => (
            <label key={key} htmlFor={`m-${key}`}>
              {label}
              <Input
                id={`m-${key}`}
                list="modelos"
                required
                value={draft.models[key as keyof typeof MODELS]}
                onChange={(event) =>
                  setDraft({ ...draft, models: { ...draft.models, [key]: event.target.value } })
                }
              />
            </label>
          ))}
          <datalist id="modelos">
            {(diagnostic?.models ?? []).map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
        </fieldset>
        <fieldset className="vj-card vj-ai-fields">
          <legend>Tetos de gasto, em dólar</legend>
          {Object.entries(CAPS).map(([key, label]) => (
            <label key={key} htmlFor={`c-${key}`}>
              {label}
              <Input
                id={`c-${key}`}
                type="number"
                min={0}
                step="0.01"
                required
                value={draft.caps[key as keyof typeof CAPS] / 1_000_000}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    caps: {
                      ...draft.caps,
                      [key]: Math.round(Number(event.target.value) * 1_000_000),
                    },
                  })
                }
              />
            </label>
          ))}
        </fieldset>
        <fieldset className="vj-card vj-ai-fields">
          <legend>Créditos por uso</legend>
          {Object.entries(CREDITS).map(([key, label]) => (
            <label key={key} htmlFor={`k-${key}`}>
              {label}
              <Input
                id={`k-${key}`}
                type="number"
                min={0}
                required
                value={draft.credits[key as keyof typeof CREDITS]}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    credits: { ...draft.credits, [key]: Number(event.target.value) },
                  })
                }
              />
            </label>
          ))}
        </fieldset>
        <fieldset className="vj-card vj-ai-fields">
          <legend>Limites por pessoa e câmbio</legend>
          <label htmlFor="l-msg">
            Mensagens por dia
            <Input
              id="l-msg"
              type="number"
              min={1}
              required
              value={draft.messagesPerDay}
              onChange={(event) =>
                setDraft({ ...draft, messagesPerDay: Number(event.target.value) })
              }
            />
          </label>
          <label htmlFor="l-img">
            Imagens por dia
            <Input
              id="l-img"
              type="number"
              min={0}
              required
              value={draft.imagesPerDay}
              onChange={(event) => setDraft({ ...draft, imagesPerDay: Number(event.target.value) })}
            />
          </label>
          <label htmlFor="l-usd">
            Dólar, em reais (para mostrar os custos)
            <Input
              id="l-usd"
              type="number"
              min={1}
              step="0.01"
              required
              value={draft.usdCents / 100}
              onChange={(event) =>
                setDraft({ ...draft, usdCents: Math.round(Number(event.target.value) * 100) })
              }
            />
          </label>
        </fieldset>
        <fieldset className="vj-card vj-ai-fields">
          <legend>Preço de cada modelo, em dólar por milhão de tokens</legend>
          {Object.entries(draft.prices).map(([model, price]) => (
            <div key={model} className="vj-stack">
              <strong>{model === "*" ? "Outros modelos" : model}</strong>
              {(["input", "output"] as const).map((side) => (
                <label key={side} htmlFor={`p-${model}-${side}`}>
                  {side === "input" ? "Entrada" : "Saída"}
                  <Input
                    id={`p-${model}-${side}`}
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={price[side] / 1_000_000}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        prices: {
                          ...draft.prices,
                          [model]: {
                            ...price,
                            [side]: Math.round(Number(event.target.value) * 1_000_000),
                          },
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          ))}
          <Button
            variant="ghost"
            onClick={() => {
              const name = window.prompt("Nome do modelo, como aparece na OpenAI:")?.trim();
              if (name && !draft.prices[name])
                setDraft({
                  ...draft,
                  prices: { ...draft.prices, [name]: { ...draft.prices["*"]! } },
                });
            }}
          >
            Adicionar modelo
          </Button>
        </fieldset>
        <div>
          <Button type="submit" loading={busy}>
            Salvar
          </Button>
        </div>
      </form>
    </div>
  );
}
