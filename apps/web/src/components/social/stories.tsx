"use client";

import { Alert, Button, IconButton, Textarea } from "@verasjuris/ui";
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { mediaUrl, type Media } from "../../lib/media";
import { network, type StoryPerson } from "../../lib/network";
import { MediaPicker } from "../media/media";
import { Avatar } from "./avatar";

export function Stories() {
  const [people, setPeople] = useState<StoryPerson[]>([]);
  const [adding, setAdding] = useState(false);
  const [files, setFiles] = useState<Media[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState<{ person: number; item: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    void network.stories().then((res) => !isApiFailure(res) && setPeople(res.people));
  }, []);

  const person = at ? people[at.person] : undefined;
  const story = person?.items[at!.item];
  useEffect(() => {
    if (!story) return dialog.current?.close();
    if (!dialog.current?.open) dialog.current?.showModal();
    if (!story.seen) void network.seeStory(story.id);
  }, [story]);

  function open(index: number) {
    const first = people[index]!.items.findIndex((item) => !item.seen);
    setAt({ person: index, item: Math.max(0, first) });
  }
  function move(step: 1 | -1) {
    if (!at) return;
    // Marca como visto só ao sair, para a lista não mudar debaixo do dedo.
    setPeople((now) =>
      now.map((item, index) =>
        index === at.person
          ? {
              ...item,
              items: item.items.map((one, n) => (n === at.item ? { ...one, seen: true } : one)),
            }
          : item,
      ),
    );
    const next = at.item + step;
    if (person?.items[next]) return setAt({ ...at, item: next });
    const other = at.person + step;
    if (step === 1 && people[other]) return setAt({ person: other, item: 0 });
    if (step === -1 && people[other])
      return setAt({ person: other, item: people[other]!.items.length - 1 });
    if (step === 1) setAt(null);
  }

  return (
    <section className="vj-stack" aria-label="Stories">
      <div className="vj-stories">
        <button type="button" onClick={() => setAdding(!adding)} aria-expanded={adding}>
          <span className="vj-avatar" style={{ width: 60, height: 60 }}>
            <Plus size={24} aria-hidden="true" />
          </span>
          Seu story
        </button>
        {people.map((item, index) => (
          <button
            key={item.userId}
            type="button"
            className={item.items.every((one) => one.seen) ? undefined : "is-new"}
            onClick={() => open(index)}
          >
            <Avatar name={item.name} url={item.avatarUrl} size={60} />
            {item.mine ? "Meus" : item.name.split(" ")[0]}
          </button>
        ))}
      </div>
      {adding ? (
        <form
          className="vj-card vj-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const body = String(new FormData(event.currentTarget).get("body") ?? "").trim();
            setBusy(true);
            const res = await network.addStory({
              ...(body ? { body } : {}),
              ...(files[0] ? { mediaId: files[0].id } : {}),
            });
            setBusy(false);
            if (isApiFailure(res)) return setError(hubError(res));
            setPeople(res.people);
            setFiles([]);
            setError(null);
            setAdding(false);
          }}
        >
          <label htmlFor="story-texto">Texto do story</label>
          <Textarea id="story-texto" name="body" rows={2} maxLength={300} />
          <MediaPicker
            value={files}
            onChange={setFiles}
            onError={setError}
            max={1}
            accept=".jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
            label="Foto ou vídeo"
          />
          {error ? <Alert tone="error" title={error} /> : null}
          <div className="vj-inline-actions">
            <Button type="submit" loading={busy}>
              Publicar por 24 horas
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : null}
      <dialog
        ref={dialog}
        className="vj-story"
        aria-label={person ? `Story de ${person.name}` : "Story"}
        onClose={() => setAt(null)}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") move(1);
          if (event.key === "ArrowLeft") move(-1);
        }}
      >
        {person && story ? (
          <>
            <header>
              <Avatar name={person.name} url={person.avatarUrl} size={36} />
              <span>
                <strong>{person.name}</strong>{" "}
                {new Date(story.createdAt).toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {story.views === null ? "" : `, visto por ${story.views}`}
              </span>
              {person.mine ? (
                <IconButton
                  label="Apagar story"
                  onClick={async () => {
                    const res = await network.removeStory(story.id);
                    if (isApiFailure(res)) return;
                    setAt(null);
                    setPeople(res.people);
                  }}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </IconButton>
              ) : null}
              <IconButton label="Fechar" onClick={() => setAt(null)}>
                <X size={20} aria-hidden="true" />
              </IconButton>
            </header>
            <div className="vj-story-body">
              {story.mediaId && story.mediaType?.startsWith("video/") ? (
                // biome-ignore lint/a11y/useMediaCaption: vídeo enviado por pessoas, sem legenda própria.
                <video key={story.id} src={mediaUrl(story.mediaId)} controls autoPlay playsInline />
              ) : story.mediaId ? (
                // biome-ignore lint/performance/noImgElement: foto enviada pela pessoa.
                <img src={mediaUrl(story.mediaId)} alt={story.body ?? "Foto do story"} />
              ) : null}
              {story.body ? <p translate="no">{story.body}</p> : null}
            </div>
            <footer>
              <IconButton label="Anterior" onClick={() => move(-1)}>
                <ChevronLeft size={24} aria-hidden="true" />
              </IconButton>
              <IconButton label="Próximo" onClick={() => move(1)}>
                <ChevronRight size={24} aria-hidden="true" />
              </IconButton>
            </footer>
          </>
        ) : null}
      </dialog>
    </section>
  );
}
