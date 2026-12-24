"use client";

import { IconButton } from "@verasjuris/ui";
import { FileText, Paperclip, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { mediaUrl, uploadMedia, type Media } from "../../lib/media";

/** Mostra foto e vídeo na tela e os demais arquivos como link para baixar. */
export function MediaList({ items }: { items: Media[] }) {
  if (!items.length) return null;
  return (
    <div className="vj-media">
      {items.map((item) =>
        item.mimeType.startsWith("image/") ? (
          <a key={item.id} href={mediaUrl(item.id)} target="_blank" rel="noreferrer">
            {/* biome-ignore lint/performance/noImgElement: arquivo privado, servido com a sessão. */}
            <img src={mediaUrl(item.id)} alt={item.name} loading="lazy" />
          </a>
        ) : item.mimeType.startsWith("video/") ? (
          // biome-ignore lint/a11y/useMediaCaption: vídeo enviado por pessoas, sem legenda própria.
          <video key={item.id} src={mediaUrl(item.id)} controls preload="metadata" playsInline />
        ) : (
          <a key={item.id} className="vj-media-file" href={mediaUrl(item.id)} download={item.name}>
            <FileText size={18} aria-hidden="true" /> {item.name}
          </a>
        ),
      )}
    </div>
  );
}

/** Escolher, enviar e tirar arquivos antes de publicar ou mandar. */
export function MediaPicker({
  value,
  onChange,
  onError,
  max = 5,
  accept = ".jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.webm,.pdf,.docx,.xlsx,.pptx,.csv,.txt",
  label = "Anexar arquivo",
}: {
  value: Media[];
  onChange: (value: Media[]) => void;
  onError: (message: string | null) => void;
  max?: number;
  accept?: string;
  label?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    onError(null);
    const next = [...value];
    for (const file of [...files].slice(0, max - value.length)) {
      const res = await uploadMedia(file);
      if (isApiFailure(res)) onError(hubError(res));
      else next.push(res.media);
    }
    onChange(next);
    setBusy(false);
    if (ref.current) ref.current.value = "";
  }
  return (
    <div className="vj-picker">
      <input
        ref={ref}
        id={id}
        type="file"
        className="vj-visually-hidden"
        tabIndex={-1}
        aria-label={label}
        multiple={max > 1}
        accept={accept}
        onChange={(event) => void pick(event.target.files)}
      />
      <button
        type="button"
        className="vj-chat-switch"
        disabled={busy || value.length >= max}
        onClick={() => ref.current?.click()}
      >
        <Paperclip size={18} aria-hidden="true" /> {busy ? "Enviando" : label}
      </button>
      {value.map((item) => (
        <span key={item.id} className="vj-picker-item">
          {item.mimeType.startsWith("image/") ? (
            // biome-ignore lint/performance/noImgElement: miniatura do próprio envio.
            <img src={mediaUrl(item.id)} alt="" />
          ) : null}
          {item.name}
          <IconButton
            label={`Tirar ${item.name}`}
            onClick={() => onChange(value.filter((other) => other.id !== item.id))}
          >
            <X size={16} aria-hidden="true" />
          </IconButton>
        </span>
      ))}
    </div>
  );
}
