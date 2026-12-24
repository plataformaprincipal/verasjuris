"use client";

import { Alert, Button, Menu, Select, Textarea } from "@verasjuris/ui";
import { Bookmark, Heart, MessageCircle, Repeat2, Share2 } from "lucide-react";
import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import type { Media } from "../../lib/media";
import { network, type Comment, type Person, type Post } from "../../lib/network";
import { MediaList, MediaPicker } from "../media/media";
import { PersonLine } from "./avatar";
import type { ReportTarget } from "./report";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
const VISIBILITY: Record<string, string> = {
  public: "Todos",
  connections: "Só conexões",
  private: "Só eu",
};

/** Liga #assunto, @pessoa e endereços dentro do texto. */
function rich(
  text: string,
  mentions: Post["mentions"],
  onTag: (tag: string) => void,
  onOpen: (userId: string) => void,
): ReactNode[] {
  const names = mentions
    .map((item) => `@${item.name}`)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(
    new RegExp(`(${[...names, "https?:\\/\\/[^\\s]+", "#[\\p{L}\\p{N}_]+"].join("|")})`, "gu"),
  );
  return parts.map((part, index) => {
    const key = `${index}-${part.slice(0, 12)}`;
    const person = mentions.find((item) => `@${item.name}` === part);
    if (person)
      return (
        <button
          key={key}
          type="button"
          className="vj-link-button"
          onClick={() => onOpen(person.userId)}
        >
          {part}
        </button>
      );
    if (/^https?:\/\//.test(part))
      return (
        <a key={key} href={part} target="_blank" rel="noopener noreferrer nofollow ugc">
          {part}
        </a>
      );
    if (part.startsWith("#") && part.length > 1)
      return (
        <button
          key={key}
          type="button"
          className="vj-link-button"
          onClick={() => onTag(part.slice(1).toLowerCase())}
        >
          {part}
        </button>
      );
    return <Fragment key={key}>{part}</Fragment>;
  });
}

export function Composer({
  value,
  onDone,
  onCancel,
}: {
  value?: Post;
  onDone: (post: Post) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const [body, setBody] = useState(value?.body ?? "");
  const [files, setFiles] = useState<Media[]>(value?.attachments ?? []);
  const [mentions, setMentions] = useState(value?.mentions ?? []);
  const [visibility, setVisibility] = useState(value?.visibility ?? "public");
  const [found, setFound] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // "@nome" no fim do texto abre sugestões.
  const typing = /(?:^|\s)@([\p{L}][\p{L}\p{N} ]{1,30})$/u.exec(body)?.[1] ?? "";
  useEffect(() => {
    if (!typing) return setFound([]);
    const timer = window.setTimeout(async () => {
      const res = await network.people(typing);
      if (!isApiFailure(res)) setFound(res.items.slice(0, 5));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [typing]);

  return (
    <form
      className="vj-card vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        const input = {
          body: body.trim(),
          mediaIds: files.map((file) => file.id),
          mentionUserIds: mentions
            .filter((item) => body.includes(`@${item.name}`))
            .map((item) => item.userId),
          visibility,
        };
        const res = value ? await network.edit(value.id, input) : await network.publish(input);
        setBusy(false);
        if (isApiFailure(res)) return setError(hubError(res));
        if (!value) {
          setBody("");
          setFiles([]);
          setMentions([]);
        }
        onDone(res.post);
      }}
    >
      <label htmlFor={id} className="vj-visually-hidden">
        Texto da publicação
      </label>
      <Textarea
        id={id}
        rows={3}
        maxLength={5_000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Compartilhe algo. Use #assunto e @nome."
      />
      {found.length ? (
        <fieldset className="vj-inline-actions" aria-label="Pessoas encontradas">
          {found.map((person) => (
            <button
              key={person.userId}
              type="button"
              className="vj-chat-switch"
              onClick={() => {
                setBody(`${body.slice(0, body.length - typing.length)}${person.displayName} `);
                setMentions([...mentions, { userId: person.userId, name: person.displayName }]);
                setFound([]);
              }}
            >
              {person.displayName}
            </button>
          ))}
        </fieldset>
      ) : null}
      <MediaPicker
        value={files}
        onChange={setFiles}
        onError={setError}
        label="Foto, vídeo ou arquivo"
      />
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Select
          aria-label="Quem pode ver"
          value={visibility}
          onChange={(event) => setVisibility(event.target.value)}
        >
          {Object.entries(VISIBILITY).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
        <Button type="submit" loading={busy} disabled={!body.trim() && !files.length}>
          {value ? "Salvar" : "Publicar"}
        </Button>
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export type CardActions = {
  me: string | null;
  onOpen: (userId: string) => void;
  onTag: (tag: string) => void;
  onReport: (target: ReportTarget) => void;
  onLogin: () => void;
};

export function PostCard({
  post: initial,
  actions,
  onGone,
  expanded = false,
  profileId,
}: {
  post: Post;
  actions: CardActions;
  onGone: (id: string) => void;
  expanded?: boolean;
  /** No perfil, avisa quando o texto é de outra pessoa. */
  profileId?: string;
}) {
  const [post, setPost] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(expanded);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => setPost(initial), [initial]);
  const { me, onLogin } = actions;
  const mine = me === post.authorUserId;

  async function toggle(run: (id: string) => ReturnType<typeof network.like>) {
    if (!me) return onLogin();
    const res = await run(post.id);
    if (isApiFailure(res)) setNotice(hubError(res));
    else setPost(res.post);
  }
  async function away(run: () => Promise<unknown>, question?: string) {
    if (question && !window.confirm(question)) return;
    const res = await run();
    if (isApiFailure(res)) setNotice(hubError(res));
    else onGone(post.id);
  }
  async function share() {
    const url = `${window.location.origin}/explorar?post=${post.id}`;
    try {
      if (navigator.share) return await navigator.share({ url });
      await navigator.clipboard.writeText(url);
      setNotice("Link copiado.");
    } catch {
      // A pessoa fechou a janela de compartilhar.
    }
  }

  if (editing) {
    return (
      <Composer
        value={post}
        onCancel={() => setEditing(false)}
        onDone={(next) => {
          setPost(next);
          setEditing(false);
        }}
      />
    );
  }
  return (
    <article className="vj-card vj-post">
      {profileId && post.authorUserId !== profileId ? (
        <p className="vj-meta">
          <Repeat2 size={16} aria-hidden="true" /> Republicou
        </p>
      ) : null}
      <PersonLine person={post.author} onOpen={actions.onOpen}>
        <Menu label="Mais">
          {mine ? (
            <>
              <button type="button" role="menuitem" onClick={() => setEditing(true)}>
                Editar
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void away(() => network.remove(post.id), "Apagar esta publicação?")}
              >
                Apagar
              </button>
            </>
          ) : me ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => void away(() => network.hide(post.id))}
              >
                Não mostrar mais
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => actions.onReport({ kind: "posts", id: post.id })}
              >
                Denunciar
              </button>
            </>
          ) : (
            <button type="button" role="menuitem" onClick={() => void share()}>
              Copiar link
            </button>
          )}
        </Menu>
      </PersonLine>
      <p className="vj-meta">
        <a href={`/explorar?post=${post.id}`}>{when(post.publishedAt ?? post.createdAt)}</a>
        {post.visibility === "public" ? "" : `, ${VISIBILITY[post.visibility] ?? ""}`}
      </p>
      {post.body ? (
        <p className="vj-prewrap" translate="no">
          {rich(post.body, post.mentions ?? [], actions.onTag, actions.onOpen)}
        </p>
      ) : null}
      <MediaList items={post.attachments ?? []} />
      <div className="vj-post-actions">
        <button
          type="button"
          aria-pressed={post.likedByMe}
          aria-label={`Curtir, ${post.likeCount}`}
          onClick={() => void toggle(network.like)}
        >
          <Heart size={18} aria-hidden="true" fill={post.likedByMe ? "currentColor" : "none"} />{" "}
          {post.likeCount}
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Comentários, ${post.commentCount}`}
          onClick={() => setOpen(!open)}
        >
          <MessageCircle size={18} aria-hidden="true" /> {post.commentCount}
        </button>
        {post.visibility === "public" && !mine ? (
          <button
            type="button"
            aria-pressed={post.repostedByMe}
            aria-label={`Republicar, ${post.repostCount}`}
            onClick={() => void toggle(network.repost)}
          >
            <Repeat2 size={18} aria-hidden="true" /> {post.repostCount}
          </button>
        ) : null}
        <button
          type="button"
          aria-pressed={post.bookmarkedByMe}
          aria-label="Salvar"
          onClick={() => void toggle(network.save)}
        >
          <Bookmark
            size={18}
            aria-hidden="true"
            fill={post.bookmarkedByMe ? "currentColor" : "none"}
          />
        </button>
        <button type="button" aria-label="Compartilhar" onClick={() => void share()}>
          <Share2 size={18} aria-hidden="true" />
        </button>
      </div>
      <p className="vj-meta" role="status">
        {notice}
      </p>
      {open ? (
        <Comments
          postId={post.id}
          actions={actions}
          onCount={(commentCount) => setPost((now) => ({ ...now, commentCount }))}
        />
      ) : null}
    </article>
  );
}

function Comments({
  postId,
  actions,
  onCount,
}: {
  postId: string;
  actions: CardActions;
  onCount: (count: number) => void;
}) {
  const id = useId();
  const [items, setItems] = useState<Comment[] | null>(null);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [editing, setEditing] = useState<Comment | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(count = false) {
    const res = await network.comments(postId);
    if (isApiFailure(res)) return setError(hubError(res));
    // O servidor manda do mais novo ao mais antigo; a conversa se lê ao contrário.
    setItems([...res.items].reverse());
    if (count) onCount(res.items.length);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega ao abrir.
  useEffect(() => void load(), [postId]);

  const roots = items?.filter(
    (item) => !item.parentCommentId || !items.some((other) => other.id === item.parentCommentId),
  );
  // Resposta de resposta aparece junto da conversa original.
  const under = (root: string): Comment[] =>
    (items ?? [])
      .filter((item) => item.parentCommentId === root)
      .flatMap((item) => [item, ...under(item.id)]);

  const line = (item: Comment, reply: boolean) => (
    <li key={item.id} className={reply ? "vj-reply" : undefined}>
      <PersonLine person={item.author} onOpen={actions.onOpen} />
      <p className="vj-prewrap" translate="no">
        {item.body}
      </p>
      <div className="vj-inline-actions">
        <span className="vj-meta">{when(item.createdAt)}</span>
        {actions.me ? (
          <button
            type="button"
            className="vj-link-button"
            onClick={() => {
              setEditing(null);
              setReplyTo(item);
              document.getElementById(id)?.focus();
            }}
          >
            Responder
          </button>
        ) : null}
        {item.authorUserId === actions.me ? (
          <>
            <button
              type="button"
              className="vj-link-button"
              onClick={() => {
                setReplyTo(null);
                setEditing(item);
                setText(item.body ?? "");
                document.getElementById(id)?.focus();
              }}
            >
              Editar
            </button>
            <button
              type="button"
              className="vj-link-button"
              onClick={async () => {
                if (!window.confirm("Apagar este comentário?")) return;
                await network.removeComment(item.id);
                void load(true);
              }}
            >
              Apagar
            </button>
          </>
        ) : actions.me ? (
          <button
            type="button"
            className="vj-link-button"
            onClick={() => actions.onReport({ kind: "comments", id: item.id })}
          >
            Denunciar
          </button>
        ) : null}
      </div>
    </li>
  );

  return (
    <div className="vj-comments">
      {items?.length ? (
        <ul>
          {roots!.map((item) => (
            <Fragment key={item.id}>
              {line(item, false)}
              {under(item.id).map((reply) => line(reply, true))}
            </Fragment>
          ))}
        </ul>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      {actions.me ? (
        <form
          className="vj-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!text.trim()) return;
            setBusy(true);
            const res = editing
              ? await network.editComment(editing.id, text.trim())
              : await network.comment(postId, text.trim(), replyTo?.id);
            setBusy(false);
            if (isApiFailure(res)) return setError(hubError(res));
            setError(null);
            setText("");
            setReplyTo(null);
            setEditing(null);
            void load(true);
          }}
        >
          <label htmlFor={id}>
            {editing
              ? "Editar comentário"
              : replyTo
                ? `Responder a ${replyTo.author.displayName}`
                : "Comentar"}
          </label>
          <Textarea
            id={id}
            rows={2}
            maxLength={2_000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="vj-inline-actions">
            <Button type="submit" variant="secondary" loading={busy} disabled={!text.trim()}>
              Enviar
            </Button>
            {editing || replyTo ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(null);
                  setReplyTo(null);
                  setText("");
                }}
              >
                Cancelar
              </Button>
            ) : null}
          </div>
        </form>
      ) : (
        <Button variant="secondary" onClick={actions.onLogin}>
          Entrar para comentar
        </Button>
      )}
    </div>
  );
}
