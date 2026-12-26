"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  FormField,
  Input,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { LISTEN_MODES } from "@verasjuris/validation";
import { Mic, Pause } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Markdown } from "../../../../components/assistant/markdown";
import { usePage } from "../../../../components/business/use-page";
import { FileLinks } from "../../../../components/practice/shared";
import { hubError, isApiFailure } from "../../../../lib/integration-hub";
import { practice, type Listen } from "../../../../lib/practice";
import { useOrgContext } from "../../../../lib/use-org-context";

/** Cada trecho é um arquivo inteiro: se um falhar, os outros continuam. */
const SLICE_MS = 45_000;
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export default function ListenPage() {
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrgContext();
  return orgId ? <Session orgId={orgId} id={id} /> : <LoadingState label="Carregando" />;
}

/** Grava em trechos e envia um de cada vez, na ordem da conversa. */
function useRecorder(send: (audio: Blob, seconds: number) => Promise<string | null>) {
  const [on, setOn] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef(send);
  latest.current = send;

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    const media = recorder.current;
    recorder.current = null;
    if (media?.state === "recording") media.stop();
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    setOn(false);
  }, []);
  useEffect(() => stop, [stop]);

  const slice = useCallback(() => {
    const source = stream.current;
    if (!source) return;
    const type = ["audio/webm", "audio/mp4"].find((item) => MediaRecorder.isTypeSupported(item));
    const media = new MediaRecorder(source, {
      audioBitsPerSecond: 32_000,
      ...(type ? { mimeType: type } : {}),
    });
    const parts: Blob[] = [];
    const started = Date.now();
    media.ondataavailable = (event) => parts.push(event.data);
    media.onstop = () => {
      const seconds = (Date.now() - started) / 1_000;
      if (recorder.current === media) slice();
      if (seconds < 1) return;
      const audio = new Blob(parts, { type: type ?? "audio/webm" });
      setWaiting((count) => count + 1);
      queue.current = queue.current.then(async () => {
        const problem = await latest.current(audio, seconds);
        setWaiting((count) => count - 1);
        if (!problem) return;
        setFailure(problem);
        stop();
      });
    };
    recorder.current = media;
    media.start();
    timer.current = window.setTimeout(() => media.stop(), SLICE_MS);
  }, [stop]);

  const start = useCallback(async () => {
    setFailure(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setFailure("Permita o microfone no navegador para começar.");
      return;
    }
    setOn(true);
    slice();
  }, [slice]);
  return { on, waiting, failure, start, stop };
}

function Session({ orgId, id }: { orgId: string; id: string }) {
  const router = useRouter();
  const load = useCallback(() => practice.listen(orgId, id), [orgId, id]);
  const { data, setData, error, busy, run, pending } = usePage(load);
  const recorder = useRecorder(async (audio, seconds) => {
    const res = await practice.hear(orgId, id, audio, seconds);
    if (isApiFailure(res)) return hubError(res);
    setData(res);
    return null;
  });
  if (!data) return pending;
  const act = async (key: string, task: () => ReturnType<typeof practice.listen>) => {
    const res = await run(key, task);
    if (res) setData(res);
    return res !== null;
  };
  const mode = LISTEN_MODES[data.mode];
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[{ label: "Fixador de casos", href: "/app/fixador" }, { label: data.title }]}
      />
      <PageHeader
        title={data.title}
        description={`${mode.name}. ${clock(data.seconds)} ouvidos.`}
      />
      {(recorder.failure ?? error) ? (
        <Alert tone="error" title={(recorder.failure ?? error)!} />
      ) : null}
      {data.status === "done" ? (
        <>
          <FileLinks orgId={orgId} kind="listen" id={id} />
          <section className="vj-card" aria-label="Estratégia">
            <Markdown text={data.strategy ?? ""} />
          </section>
        </>
      ) : (
        <>
          <section className="vj-card vj-stack">
            <div className="vj-inline-actions">
              <Button
                aria-pressed={recorder.on}
                onClick={() => (recorder.on ? recorder.stop() : void recorder.start())}
              >
                {recorder.on ? (
                  <Pause size={18} aria-hidden="true" />
                ) : (
                  <Mic size={18} aria-hidden="true" />
                )}
                {recorder.on ? "Pausar" : data.lines.length ? "Continuar" : "Abrir microfone"}
              </Button>
              <Button
                variant="secondary"
                loading={busy === "finish"}
                disabled={recorder.on || recorder.waiting > 0 || data.lines.length === 0}
                onClick={() => void act("finish", () => practice.finishListen(orgId, id))}
              >
                Encerrar e ver estratégia
              </Button>
            </div>
            <p role="status" className="vj-hint">
              {recorder.on
                ? "Ouvindo. As sugestões chegam a cada 45 segundos. Deixe esta tela aberta."
                : recorder.waiting
                  ? "Escrevendo o que foi dito."
                  : "O áudio vira texto e é descartado."}
            </p>
          </section>
          <Tips data={data} />
          <form
            className="vj-card vj-stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const text = String(new FormData(form).get("text"));
              void act("note", () => practice.listenNote(orgId, id, text)).then(
                (ok) => ok && form.reset(),
              );
            }}
          >
            <FormField id="s-note" label="Anotar algo que não foi dito em voz alta">
              <Input id="s-note" name="text" required minLength={2} maxLength={4000} />
            </FormField>
            <div>
              <Button type="submit" variant="secondary" loading={busy === "note"}>
                Anotar
              </Button>
            </div>
          </form>
        </>
      )}
      {data.lines.length ? (
        <details className="vj-card">
          <summary>Transcrição</summary>
          <ol className="vj-rows">
            {data.lines.map((line) => (
              <li key={`${line.at}-${line.text.slice(0, 20)}`}>
                <p>
                  <strong>
                    {clock(line.at)}
                    {line.by === "nota" ? ", anotação" : ""}
                  </strong>{" "}
                  {line.text}
                </p>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      <div>
        <Button
          variant="ghost"
          loading={busy === "delete"}
          disabled={recorder.on}
          onClick={async () => {
            if (!window.confirm("Apagar este encontro, a transcrição e a estratégia?")) return;
            if (await run("delete", () => practice.removeListen(orgId, id))) {
              router.push("/app/fixador");
            }
          }}
        >
          Apagar encontro
        </Button>
      </div>
    </div>
  );
}

/** A mais nova fica em cima, em letra grande: dá para ler de relance durante a conversa. */
function Tips({ data }: { data: Listen }) {
  const [last, ...before] = data.tips.toReversed();
  return (
    <section className="vj-card vj-stack" aria-labelledby="sugestoes" aria-live="polite">
      <h2 id="sugestoes" className="vj-card-title">
        Sugestões
      </h2>
      {last ? (
        <ul className="vj-lead">
          {last.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="vj-meta">Aparecem aqui durante a conversa.</p>
      )}
      {before.length ? (
        <details>
          <summary>Anteriores</summary>
          <ul>
            {before
              .flatMap((tip) => tip.items)
              .map((item) => (
                <li key={item}>{item}</li>
              ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
