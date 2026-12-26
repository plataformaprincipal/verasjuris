"use client";

import { Button } from "@verasjuris/ui";
import { useCallback, useEffect, useRef, useState } from "react";

type Phase = "starting" | "listening" | "thinking" | "speaking" | "error";
const LABEL: Record<Phase, string> = {
  starting: "Ligando o microfone",
  listening: "Pode falar",
  thinking: "Pensando",
  speaking: "Respondendo",
  error: "A conversa parou",
};
/** Volume a partir do qual conta como fala, e silêncio que encerra a frase. */
const LOUD = 0.02;
const PAUSE_MS = 1_400;
const LONGEST_MS = 60_000;

/** Conversa por voz sem tocar na tela: escuta, entende, responde falando e volta a escutar. */
export function VoiceTalk({
  lang,
  transcribe,
  ask,
  onClose,
}: {
  lang: string;
  transcribe: (audio: Blob, seconds: number) => Promise<string>;
  ask: (text: string) => Promise<string>;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("starting");
  const [heard, setHeard] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const alive = useRef(true);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const skip = useRef<(() => void) | null>(null);
  const work = useRef({ transcribe, ask });
  work.current = { transcribe, ask };

  const listen = useCallback(
    () =>
      new Promise<{ blob: Blob; seconds: number } | null>((resolve) => {
        const audio = context.current!;
        const source = audio.createMediaStreamSource(stream.current!);
        const meter = audio.createAnalyser();
        meter.fftSize = 1_024;
        source.connect(meter);
        const type = ["audio/webm", "audio/mp4"].find((one) => MediaRecorder.isTypeSupported(one));
        const recorder = new MediaRecorder(stream.current!, type ? { mimeType: type } : {});
        const parts: Blob[] = [];
        const samples = new Float32Array(meter.fftSize);
        const started = Date.now();
        let spoke = false;
        let lastLoud = 0;
        const timer = window.setInterval(() => {
          meter.getFloatTimeDomainData(samples);
          const level = Math.sqrt(
            samples.reduce((sum, one) => sum + one * one, 0) / samples.length,
          );
          const now = Date.now();
          if (level > LOUD) {
            spoke = true;
            lastLoud = now;
          }
          const over = spoke && (now - lastLoud > PAUSE_MS || now - started > LONGEST_MS);
          if (over || !alive.current) recorder.stop();
          // Muito tempo em silêncio: recomeça para o arquivo não crescer nem ser cobrado.
          else if (!spoke && now - started > LONGEST_MS) recorder.stop();
        }, 100);
        recorder.ondataavailable = (event) => parts.push(event.data);
        recorder.onstop = () => {
          window.clearInterval(timer);
          source.disconnect();
          resolve(
            spoke && alive.current
              ? {
                  blob: new Blob(parts, { type: type ?? "audio/webm" }),
                  seconds: (Date.now() - started) / 1_000,
                }
              : null,
          );
        };
        recorder.start();
      }),
    [],
  );
  const say = useCallback(
    (text: string) =>
      new Promise<void>((resolve) => {
        const clean = text
          .replace(/https?:\/\/\S+/g, "")
          .replace(/[*#`_|>]/g, " ")
          .slice(0, 1_500);
        const parts = clean.match(/[^.!?\n]+[.!?\n]*/g) ?? [];
        window.speechSynthesis.cancel();
        const done = () => {
          skip.current = null;
          resolve();
        };
        skip.current = () => {
          window.speechSynthesis.cancel();
          done();
        };
        if (!parts.length) return done();
        parts.forEach((part, i) => {
          const speech = new SpeechSynthesisUtterance(part);
          speech.lang = lang;
          if (i === parts.length - 1) {
            speech.onend = done;
            speech.onerror = done;
          }
          window.speechSynthesis.speak(speech);
        });
      }),
    [lang],
  );

  useEffect(() => {
    alive.current = true;
    void (async () => {
      try {
        stream.current = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        context.current = new AudioContext();
        await context.current.resume();
      } catch {
        setMessage("Permita o microfone no navegador para falar.");
        return setPhase("error");
      }
      try {
        while (alive.current) {
          setPhase("listening");
          const take = await listen();
          if (!alive.current) return;
          if (!take) continue;
          setPhase("thinking");
          const text = (await work.current.transcribe(take.blob, take.seconds)).trim();
          if (!text) continue;
          setHeard(text);
          const answer = await work.current.ask(text);
          if (!alive.current) return;
          setPhase("speaking");
          await say(answer);
        }
      } catch (error) {
        if (!alive.current) return;
        setMessage(error instanceof Error ? error.message : "Tente de novo.");
        setPhase("error");
      }
    })();
    return () => {
      alive.current = false;
      window.speechSynthesis.cancel();
      for (const track of stream.current?.getTracks() ?? []) track.stop();
      void context.current?.close();
    };
  }, [listen, say]);

  return (
    <section className={`vj-voice is-${phase}`} aria-label="Conversa por voz">
      <span className="vj-voice-dot" aria-hidden="true" />
      <p role="status">
        <strong>{LABEL[phase]}</strong>
      </p>
      {message ? <p role="alert">{message}</p> : heard ? <p>Você: {heard}</p> : null}
      <div className="vj-inline-actions">
        {phase === "speaking" ? (
          <Button variant="secondary" onClick={() => skip.current?.()}>
            Interromper e falar
          </Button>
        ) : null}
        <Button variant={phase === "error" ? "primary" : "danger"} onClick={onClose}>
          Encerrar conversa
        </Button>
      </div>
    </section>
  );
}
