"use client";

import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { uploadMedia, type Media } from "../../lib/media";

const LIMIT_SECONDS = 300;

/** Grava pelo microfone e anexa à mensagem. A pessoa ouve antes de enviar. */
export function VoiceNote({
  onDone,
  onError,
}: {
  onDone: (media: Media) => void;
  onError: (message: string | null) => void;
}) {
  const recorder = useRef<MediaRecorder | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [can, setCan] = useState(false);
  useEffect(() => {
    setCan("MediaRecorder" in window && Boolean(navigator.mediaDevices));
    return () => {
      const active = recorder.current;
      if (active?.state === "recording") {
        active.onstop = null;
        active.stop();
        for (const track of active.stream.getTracks()) track.stop();
      }
    };
  }, []);
  const recording = seconds !== null;
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setSeconds((value) => (value ?? 0) + 1), 1_000);
    return () => window.clearInterval(timer);
  }, [recording]);
  useEffect(() => {
    if ((seconds ?? 0) >= LIMIT_SECONDS) recorder.current?.stop();
  }, [seconds]);

  async function start() {
    onError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onError("Libere o microfone para gravar.");
    }
    const type = ["audio/webm", "audio/mp4"].find((item) => MediaRecorder.isTypeSupported(item));
    const next = new MediaRecorder(stream, type ? { mimeType: type } : {});
    const parts: Blob[] = [];
    next.ondataavailable = (event) => parts.push(event.data);
    next.onstop = async () => {
      for (const track of stream.getTracks()) track.stop();
      setSeconds(null);
      const kind = next.mimeType || "audio/webm";
      const blob = new Blob(parts, { type: kind });
      if (blob.size < 1_000) return;
      setBusy(true);
      const file = new File([blob], `voz-${Date.now()}.${kind.includes("mp4") ? "m4a" : "webm"}`, {
        type: kind,
      });
      const res = await uploadMedia(file);
      setBusy(false);
      if (isApiFailure(res)) onError(hubError(res));
      else onDone(res.media);
    };
    recorder.current = next;
    next.start(1_000);
    setSeconds(0);
  }
  if (!can) return null;
  return (
    <button
      type="button"
      className="vj-chat-switch"
      disabled={busy}
      aria-pressed={recording}
      onClick={() => (recording ? recorder.current?.stop() : void start())}
    >
      {recording ? (
        <>
          <Square size={18} aria-hidden="true" /> Parar{" "}
          {`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
        </>
      ) : (
        <>
          <Mic size={18} aria-hidden="true" /> {busy ? "Enviando" : "Gravar voz"}
        </>
      )}
    </button>
  );
}
