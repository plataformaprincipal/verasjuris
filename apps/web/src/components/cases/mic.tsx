"use client";

import { Button } from "@verasjuris/ui";
import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { assistant } from "../../lib/assistant-app";
import { hubError, isApiFailure } from "../../lib/integration-hub";

const LONGEST_MS = 300_000;

/** Fala vira texto no campo. A gravação não fica guardada. */
export function MicButton({
  orgId,
  onText,
  onError,
}: {
  orgId: string;
  onText: (text: string) => void;
  onError: (message: string) => void;
}) {
  const [phase, setPhase] = useState<"idle" | "recording" | "sending">("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  useEffect(
    () => () => {
      for (const track of recorder.current?.stream.getTracks() ?? []) track.stop();
    },
    [],
  );

  async function start() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onError("Permita o microfone no navegador para falar.");
      return;
    }
    const type = ["audio/webm", "audio/mp4"].find((item) => MediaRecorder.isTypeSupported(item));
    const media = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const parts: Blob[] = [];
    const started = Date.now();
    const limit = window.setTimeout(() => media.stop(), LONGEST_MS);
    media.ondataavailable = (event) => parts.push(event.data);
    media.onstop = async () => {
      window.clearTimeout(limit);
      for (const track of stream.getTracks()) track.stop();
      setPhase("sending");
      const res = await assistant.transcribe(
        orgId,
        new Blob(parts, { type: type ?? "audio/webm" }),
        (Date.now() - started) / 1_000,
        "pt",
      );
      setPhase("idle");
      if (isApiFailure(res)) onError(hubError(res));
      else onText(res.text);
    };
    recorder.current = media;
    media.start();
    setPhase("recording");
  }

  return (
    <Button
      variant="secondary"
      loading={phase === "sending"}
      aria-pressed={phase === "recording"}
      onClick={() => (phase === "recording" ? recorder.current?.stop() : void start())}
    >
      {phase === "recording" ? (
        <Square size={16} aria-hidden="true" />
      ) : (
        <Mic size={16} aria-hidden="true" />
      )}
      {phase === "recording" ? "Parar e escrever" : "Contar falando"}
    </Button>
  );
}
