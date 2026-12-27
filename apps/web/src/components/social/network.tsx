"use client";

import { Alert, Button, ButtonLink, Dialog, EmptyState, LoadingState } from "@verasjuris/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import {
  network,
  type Connection,
  type GroupPage,
  type Person,
  type Post,
} from "../../lib/network";
import { withRedirect } from "../../lib/safe-redirect";
import { NoticeList } from "../notices";
import { PersonLine } from "./avatar";
import { Composer, PostCard, type CardActions } from "./post";
import { GroupHeader, Groups } from "./groups";
import { ProfileHeader } from "./profile";
import { News } from "./news";
import { ReportDialog, type ReportTarget } from "./report";
import { Stories } from "./stories";

type View =
  | { kind: "feed"; mode: string }
  | { kind: "tag"; tag: string }
  | { kind: "search"; q: string }
  | { kind: "post"; id: string }
  | { kind: "profile"; id: string }
  | { kind: "groups" }
  | { kind: "group"; id: string }
  | { kind: "news" }
  | { kind: "people" }
  | { kind: "notices" };

const FEEDS = [
  ["recent", "Recentes"],
  ["trending", "Em alta"],
  ["articles", "Artigos"],
  ["following", "Seguindo"],
  ["saved", "Salvos"],
] as const;

/** A tela fica no endereço: dá para voltar, recarregar e mandar o link. */
function fromUrl(): View {
  const params = new URLSearchParams(window.location.search);
  const get = (key: string) => params.get(key)?.trim();
  if (get("post")) return { kind: "post", id: get("post")! };
  if (get("perfil")) return { kind: "profile", id: get("perfil")! };
  if (get("assunto")) return { kind: "tag", tag: get("assunto")! };
  if (get("busca")) return { kind: "search", q: get("busca")! };
  if (get("grupo")) return { kind: "group", id: get("grupo")! };
  if (get("aba") === "noticias") return { kind: "news" };
  if (get("aba") === "grupos") return { kind: "groups" };
  if (get("aba") === "pessoas") return { kind: "people" };
  if (get("aba") === "avisos") return { kind: "notices" };
  return { kind: "feed", mode: FEEDS.find(([key]) => key === get("aba"))?.[0] ?? "recent" };
}
function toUrl(view: View) {
  const query: Record<string, string> =
    view.kind === "post"
      ? { post: view.id }
      : view.kind === "profile"
        ? { perfil: view.id }
        : view.kind === "tag"
          ? { assunto: view.tag }
          : view.kind === "search"
            ? { busca: view.q }
            : view.kind === "feed"
              ? { aba: view.mode }
              : view.kind === "group"
                ? { grupo: view.id }
                : view.kind === "news"
                  ? { aba: "noticias" }
                  : view.kind === "groups"
                    ? { aba: "grupos" }
                    : { aba: view.kind === "people" ? "pessoas" : "avisos" };
  return `/explorar?${new URLSearchParams(query)}`;
}

export function Network() {
  const [me, setMe] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [login, setLogin] = useState(false);

  useEffect(() => {
    void network.me().then((res) => {
      if (!isApiFailure(res)) setMe(res.profile.userId);
      setView(fromUrl());
    });
    const back = () => setView(fromUrl());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  const go = useCallback((next: View) => {
    window.history.pushState(null, "", toUrl(next));
    window.scrollTo({ top: 0 });
    setView(next);
  }, []);
  const actions = useMemo<CardActions>(
    () => ({
      me,
      onOpen: (id) => go({ kind: "profile", id }),
      onTag: (tag) => go({ kind: "tag", tag }),
      onReport: setReport,
      onLogin: () => setLogin(true),
    }),
    [me, go],
  );

  const [role, setRole] = useState<string | null>(null);
  const onGroup = useCallback((page: GroupPage) => {
    setRole(page.role);
    // Acabou de entrar: agora dá para ler.
    if (page.canRead) {
      setError(null);
      void network
        .feed({ groupId: page.group.id })
        .then((res) => !isApiFailure(res) && setPosts(res.items));
    }
  }, []);
  const load = useCallback(async (from: View, after?: string) => {
    if (["people", "notices", "groups", "news"].includes(from.kind)) return;
    if (from.kind === "post") {
      const res = await network.post(from.id);
      if (isApiFailure(res)) setError(hubError(res));
      else setPosts([res.post]);
      return;
    }
    if (from.kind === "feed" && from.mode === "trending") {
      const res = await network.trending();
      if (isApiFailure(res)) setError(hubError(res));
      else setPosts(res.items);
      return;
    }
    const res = await network.feed({
      mode: from.kind === "feed" && from.mode !== "articles" ? from.mode : "recent",
      ...(from.kind === "feed" && from.mode === "articles" ? { kind: "article" } : {}),
      ...(from.kind === "group" ? { groupId: from.id } : {}),
      ...(from.kind === "tag" ? { hashtag: from.tag } : {}),
      ...(from.kind === "search" ? { q: from.q } : {}),
      ...(from.kind === "profile" ? { authorUserId: from.id } : {}),
      ...(after ? { cursor: after } : {}),
    });
    if (isApiFailure(res)) return setError(hubError(res));
    setPosts((now) => (after ? [...(now ?? []), ...res.items] : res.items));
    setCursor(res.items.length === 20 ? res.nextCursor : null);
  }, []);
  useEffect(() => {
    if (!view) return;
    setPosts(null);
    setRole(null);
    setCursor(null);
    setError(null);
    void load(view);
  }, [view, load]);

  if (!view) return <LoadingState label="Carregando a rede" />;
  const tabs: Array<{ key: string; label: string; to: View; on: boolean }> = [
    ...FEEDS.filter(([mode]) => me || !["following", "saved"].includes(mode)).map(
      ([mode, label]) => ({
        key: mode,
        label,
        to: { kind: "feed" as const, mode },
        on: view.kind === "feed" && view.mode === mode,
      }),
    ),
    { key: "news", label: "Notícias", to: { kind: "news" as const }, on: view.kind === "news" },
    ...(me
      ? [
          {
            key: "groups",
            label: "Grupos",
            to: { kind: "groups" as const },
            on: view.kind === "groups" || view.kind === "group",
          },
          {
            key: "people",
            label: "Pessoas",
            to: { kind: "people" as const },
            on: view.kind === "people",
          },
          {
            key: "notices",
            label: "Avisos",
            to: { kind: "notices" as const },
            on: view.kind === "notices",
          },
          {
            key: "me",
            label: "Meu perfil",
            to: { kind: "profile" as const, id: me },
            on: view.kind === "profile" && view.id === me,
          },
        ]
      : []),
  ];

  return (
    <div className="vj-network">
      <h1 className="vj-title">Rede VerasJuris</h1>
      <nav className="vj-market-tabs" aria-label="Seções da rede">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className="vj-chat-switch"
            aria-pressed={tab.on}
            onClick={() => go(tab.to)}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <search>
        <form
          className="vj-inline-actions"
          onSubmit={(event) => {
            event.preventDefault();
            const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
            if (q)
              go(
                q.startsWith("#")
                  ? { kind: "tag", tag: q.slice(1).toLowerCase() }
                  : { kind: "search", q },
              );
          }}
        >
          <input
            className="vj-input"
            type="search"
            name="q"
            aria-label="Procurar publicações"
            placeholder="Procurar publicações ou #assunto"
            defaultValue={view.kind === "search" ? view.q : ""}
          />
          <Button type="submit" variant="secondary">
            Procurar
          </Button>
        </form>
      </search>

      {view.kind === "feed" && me ? <Stories /> : null}
      {view.kind === "feed" && me && view.mode === "recent" ? (
        <Composer onDone={(post) => setPosts((now) => [post, ...(now ?? [])])} />
      ) : null}
      {view.kind === "tag" ? <h2 className="vj-section-title">#{view.tag}</h2> : null}
      {view.kind === "profile" ? (
        <ProfileHeader key={view.id} userId={view.id} actions={actions} />
      ) : null}
      {view.kind === "group" && me ? (
        <GroupHeader
          key={view.id}
          id={view.id}
          onPage={onGroup}
          onLeft={() => go({ kind: "groups" })}
          onPerson={actions.onOpen}
        />
      ) : null}
      {view.kind === "group" && role ? (
        <Composer groupId={view.id} onDone={(post) => setPosts((now) => [post, ...(now ?? [])])} />
      ) : null}
      {view.kind === "news" ? (
        <News />
      ) : view.kind === "groups" ? (
        <Groups onOpen={(id) => go({ kind: "group", id })} />
      ) : view.kind === "people" ? (
        <People actions={actions} />
      ) : view.kind === "notices" ? (
        <NoticeList />
      ) : (
        <>
          {error ? <Alert tone="info" title={error} /> : null}
          {!posts && !error ? <LoadingState label="Carregando publicações" /> : null}
          {posts?.length === 0 ? (
            <EmptyState title="Nada por aqui ainda">
              {me ? "Publique algo ou siga pessoas." : "Crie sua conta e seja o primeiro."}
            </EmptyState>
          ) : null}
          {posts?.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              actions={actions}
              expanded={view.kind === "post"}
              {...(view.kind === "profile" ? { profileId: view.id } : {})}
              onGone={(id) => setPosts((now) => now?.filter((item) => item.id !== id) ?? null)}
            />
          ))}
          {cursor ? (
            <div>
              <Button variant="secondary" onClick={() => void load(view, cursor)}>
                Mostrar mais
              </Button>
            </div>
          ) : null}
        </>
      )}
      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Dialog open={login} title="Entre para participar" onClose={() => setLogin(false)}>
        <p>Com a conta você curte, comenta, publica e conversa.</p>
        <div className="vj-inline-actions">
          <ButtonLink href={withRedirect("/entrar", toUrl(view))}>Entrar</ButtonLink>
          <ButtonLink variant="secondary" href={withRedirect("/cadastro", toUrl(view))}>
            Criar conta
          </ButtonLink>
        </div>
      </Dialog>
    </div>
  );
}

function People({ actions }: { actions: CardActions }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Person[] | null>(null);
  const [links, setLinks] = useState<Connection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const loadLinks = useCallback(async () => {
    const res = await network.connections();
    if (!isApiFailure(res)) setLinks(res.items);
  }, []);
  useEffect(() => void loadLinks(), [loadLinks]);
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      const res = await network.people(q.trim());
      if (isApiFailure(res)) setError(hubError(res));
      else setItems(res.items);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  const waiting = links.filter((item) => item.status === "pending" && item.incoming);
  const friends = links.filter((item) => item.status === "accepted");
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {waiting.length ? (
        <section className="vj-card vj-stack" aria-labelledby="convites">
          <h2 id="convites" className="vj-card-title">
            Convites
          </h2>
          {waiting.map((item) => (
            <PersonLine key={item.id} person={item.user} onOpen={actions.onOpen}>
              <Button
                onClick={async () => {
                  await network.answer(item.id, true);
                  void loadLinks();
                }}
              >
                Aceitar
              </Button>
              <Button
                variant="ghost"
                onClick={async () => {
                  await network.answer(item.id, false);
                  void loadLinks();
                }}
              >
                Recusar
              </Button>
            </PersonLine>
          ))}
        </section>
      ) : null}
      {friends.length ? (
        <section className="vj-card vj-stack" aria-labelledby="conexoes">
          <h2 id="conexoes" className="vj-card-title">
            Minhas conexões
          </h2>
          {friends.map((item) => (
            <PersonLine key={item.id} person={item.user} onOpen={actions.onOpen} />
          ))}
        </section>
      ) : null}
      <section className="vj-card vj-stack" aria-labelledby="achar">
        <h2 id="achar" className="vj-card-title">
          Encontrar pessoas
        </h2>
        <input
          className="vj-input"
          type="search"
          aria-label="Nome"
          placeholder="Nome"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
        {items?.map((person) => (
          <PersonLine key={person.userId} person={person} onOpen={actions.onOpen} />
        ))}
        {items?.length === 0 ? <p className="vj-meta">Ninguém encontrado.</p> : null}
      </section>
    </div>
  );
}
