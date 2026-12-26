"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { findTool, STRATEGIC_PLANS, toolSku, WAR_STAGES } from "@verasjuris/validation";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Markdown } from "../../../../components/assistant/markdown";
import { usePage } from "../../../../components/business/use-page";
import { MicButton } from "../../../../components/cases/mic";
import { BuyHere } from "../../../../components/practice/shared";
import { strategic, type StrategicRun } from "../../../../lib/strategic";
import { useOrgContext } from "../../../../lib/use-org-context";

const FORMATS = [
  ["pdf", "PDF"],
  ["docx", "Word"],
  ["xlsx", "Excel"],
  ["csv", "CSV"],
] as const;

export default function StrategicRunPage() {
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrgContext();
  return orgId ? <Run orgId={orgId} id={id} /> : <LoadingState label="Carregando" />;
}

function Run({ orgId, id }: { orgId: string; id: string }) {
  const router = useRouter();
  const load = useCallback(() => strategic.run(orgId, id), [orgId, id]);
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  if (!data) return pending;
  const tool = findTool(data.tool)!;
  const act = (key: string, task: () => ReturnType<typeof strategic.run>, done?: string) =>
    run(key, task, done).then((res) => {
      if (res) setData(res);
      return res;
    });
  const write = () => act("write", () => strategic.report(orgId, id));
  const waiting = data.status !== "insufficient" && !data.markdown;
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[{ label: "Strategic Intelligence", href: "/app/estrategia" }, { label: tool.name }]}
      />
      <PageHeader
        title={data.title === tool.name ? tool.name : `${tool.name}: ${data.title}`}
        description={tool.text}
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {tool.uses.includes("decisoes") ? (
        <dl className="vj-figures">
          <div>
            <dt>Publicações encontradas</dt>
            <dd>{data.searched.toLocaleString("pt-BR")}</dd>
          </div>
          <div>
            <dt>Decisões para ler</dt>
            <dd>{data.sources}</dd>
          </div>
        </dl>
      ) : null}
      {data.status === "insufficient" ? (
        <Alert tone="warning" title="Pouco material para uma análise séria">
          São precisas pelo menos {data.minimum} decisões. Nada foi cobrado.{" "}
          <a href={`/app/estrategia/nova/${tool.key}`}>Tente com outras palavras</a>.
        </Alert>
      ) : null}
      {data.markdown ? (
        <>
          <div className="vj-inline-actions">
            {FORMATS.map(([format, name]) => (
              <a
                key={format}
                className={`vj-button ${format === "pdf" ? "vj-button-primary" : "vj-button-secondary"}`}
                href={strategic.fileUrl(orgId, id, format)}
              >
                Baixar em {name}
              </a>
            ))}
            {data.process ? (
              <Button
                variant="secondary"
                loading={busy === "refresh"}
                onClick={() =>
                  act(
                    "refresh",
                    () => strategic.refresh(orgId, id),
                    "Análise em dia com o processo.",
                  )
                }
              >
                Procurar novidades
              </Button>
            ) : null}
          </div>
          {data.history.length > 1 ? <History items={data.history} /> : null}
          <section className="vj-card">
            <Markdown text={data.markdown} />
          </section>
          {tool.opportunities ? (
            <p>
              <a href="/app/estrategia/oportunidades">Ver os valores no painel de oportunidades</a>
            </p>
          ) : null}
        </>
      ) : null}
      {waiting && !data.allowed ? (
        <section className="vj-stack" aria-labelledby="abrir">
          <h2 id="abrir" className="vj-section-title">
            Tudo pronto para começar
          </h2>
          <BuyHere
            orgId={orgId}
            skus={[toolSku(tool.key), STRATEGIC_PLANS[0][0]]}
            onPaid={() => void act("reload", load)}
          />
        </section>
      ) : null}
      {waiting && data.allowed && tool.live ? (
        <Simulation orgId={orgId} data={data} busy={busy} act={act} onReport={write} />
      ) : null}
      {waiting && data.allowed && !tool.live ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">
            {data.status === "running" ? "Análise em andamento" : "Tudo pronto para começar"}
          </h2>
          <p>A análise leva até quatro minutos. Você pode sair e voltar depois.</p>
          <div className="vj-inline-actions">
            <Button loading={busy === "write"} onClick={write}>
              Fazer análise
            </Button>
            {data.status === "running" ? (
              <Button
                variant="secondary"
                loading={busy === "reload"}
                onClick={() => act("reload", load)}
              >
                Ver se terminou
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}
      {data.markdown && data.turns.length ? <Talk turns={data.turns} closed /> : null}
      <div>
        <Button
          variant="ghost"
          loading={busy === "delete"}
          onClick={async () => {
            if (!window.confirm("Apagar esta análise, o relatório e os valores ligados a ela?"))
              return;
            if (await run("delete", () => strategic.remove(orgId, id))) {
              router.push("/app/estrategia");
            }
          }}
        >
          Apagar
        </Button>
      </div>
    </div>
  );
}

function History({ items }: { items: StrategicRun["history"] }) {
  return (
    <details className="vj-card">
      <summary>Histórico do processo ({items.length} análises)</summary>
      <ul className="vj-rows">
        {items.toReversed().map((item) => (
          <li key={item.at}>
            <span>{item.text}</span>
            <span className="vj-meta">{new Date(item.at).toLocaleString("pt-BR")}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Talk({ turns, closed }: { turns: StrategicRun["turns"]; closed?: boolean }) {
  const list = (
    <ol className="vj-sim">
      {turns.map((turn, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a conversa só cresce no fim.
        <li key={i} data-by={turn.by}>
          <strong>{turn.role}</strong>
          <p className="vj-prewrap">{turn.text}</p>
        </li>
      ))}
    </ol>
  );
  return closed ? (
    <details className="vj-card">
      <summary>Ler a simulação</summary>
      {list}
    </details>
  ) : (
    list
  );
}

function Simulation({
  orgId,
  data,
  busy,
  act,
  onReport,
}: {
  orgId: string;
  data: StrategicRun;
  busy: string | null;
  act: (key: string, task: () => ReturnType<typeof strategic.run>) => Promise<StrategicRun | null>;
  onReport: () => void;
}) {
  const war = data.tool === "warroom";
  const [text, setText] = useState("");
  const [stage, setStage] = useState(data.stage ?? WAR_STAGES[0][0]);
  const [voice, setVoice] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const changed = war && stage !== data.stage;
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  const send = async () => {
    const res = await act("turn", () =>
      strategic.turn(orgId, data.id, { text, ...(war ? { stage } : {}) }),
    );
    if (!res) return;
    setText("");
    const last = res.turns.at(-1);
    if (voice && last) {
      const speech = new SpeechSynthesisUtterance(last.text);
      speech.lang = "pt-BR";
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(speech);
    }
  };
  return (
    <section className="vj-card vj-stack" aria-label="Simulação">
      {problem ? <Alert tone="error" title={problem} /> : null}
      {data.turns.length ? (
        <Talk turns={data.turns} />
      ) : (
        <p>
          {war
            ? "Escolha a fase e comece. Cada papel fala sobre o seu caso."
            : "Comece. O juiz abre os trabalhos e você responde."}
        </p>
      )}
      {war ? (
        <label htmlFor="stage" className="vj-stack">
          Fase
          <Select id="stage" value={stage} onChange={(e) => setStage(e.target.value as never)}>
            {WAR_STAGES.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      {data.turns.length ? (
        <label htmlFor="answer" className="vj-stack">
          Sua resposta
          <Textarea
            id="answer"
            rows={4}
            maxLength={4000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      ) : null}
      <div className="vj-inline-actions">
        <Button
          loading={busy === "turn"}
          disabled={data.turnsLeft < 1 || (data.turns.length > 0 && !text.trim() && !changed)}
          onClick={send}
        >
          {data.turns.length
            ? changed && !text.trim()
              ? "Ir para a fase"
              : "Responder"
            : "Começar"}
        </Button>
        {data.turns.length ? (
          <MicButton
            orgId={orgId}
            onText={(value) => setText((now) => [now, value].filter(Boolean).join(" "))}
            onError={setProblem}
          />
        ) : null}
        {data.turns.length > 1 ? (
          <Button variant="secondary" loading={busy === "write"} onClick={onReport}>
            Terminar e ver o relatório
          </Button>
        ) : null}
      </div>
      <label className="vj-check">
        <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} />
        Ouvir as falas
      </label>
      <p className="vj-hint">
        É um treino. Ninguém pode orientar testemunha a mudar fatos. Restam {data.turnsLeft} falas.
      </p>
    </section>
  );
}
