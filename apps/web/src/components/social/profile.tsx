"use client";

import { Alert, Button, Dialog, Input, LoadingState, Select, Textarea } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { inbox } from "../../lib/inbox";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import type { Media } from "../../lib/media";
import { network, type Person, type SocialProfile } from "../../lib/network";
import { MediaPicker } from "../media/media";
import { Avatar, PersonLine } from "./avatar";
import type { CardActions } from "./post";

export function ProfileHeader({ userId, actions }: { userId: string; actions: CardActions }) {
  const [data, setData] = useState<SocialProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [list, setList] = useState<{ title: string; items: Person[] } | null>(null);
  const load = useCallback(async () => {
    const res = await network.profile(userId);
    if (isApiFailure(res)) setError(hubError(res));
    else {
      setError(null);
      setData(res);
    }
  }, [userId]);
  useEffect(() => void load(), [load]);
  if (!data) {
    return error ? (
      <Alert tone="info" title="Perfil não disponível">
        {error}
      </Alert>
    ) : (
      <LoadingState label="Carregando perfil" />
    );
  }
  const { profile, author, connection } = data;
  async function run(action: () => Promise<unknown>) {
    if (!actions.me) return actions.onLogin();
    const res = await action();
    if (isApiFailure(res)) setError(hubError(res));
    else void load();
  }
  async function show(which: "followers" | "following") {
    const res = await network[which](userId);
    if (isApiFailure(res)) return setError(hubError(res));
    setList({
      title: which === "followers" ? "Seguidores" : "Seguindo",
      items: res.items.map((item) => item.user),
    });
  }
  return (
    <section className="vj-card vj-profile" aria-label="Perfil">
      {profile.coverImageUrl ? (
        // biome-ignore lint/performance/noImgElement: capa enviada pela pessoa.
        <img className="vj-cover" src={profile.coverImageUrl} alt="" />
      ) : (
        <div className="vj-cover" aria-hidden="true" />
      )}
      <Avatar name={author.displayName} url={profile.avatarUrl} size={88} />
      <h2 className="vj-section-title">{author.displayName}</h2>
      {author.verified ? <p className="vj-state vj-state-success">OAB conferida</p> : null}
      {author.headline ? <p>{author.headline}</p> : null}
      <p className="vj-meta">
        {[profile.locationLabel, profile.practiceAreas].filter(Boolean).join(" · ")}
      </p>
      {profile.bio ? (
        <p className="vj-prewrap" translate="no">
          {profile.bio}
        </p>
      ) : null}
      <div className="vj-inline-actions">
        <button type="button" className="vj-link-button" onClick={() => void show("followers")}>
          {data.counts.followers} {data.counts.followers === 1 ? "seguidor" : "seguidores"}
        </button>
        <button type="button" className="vj-link-button" onClick={() => void show("following")}>
          {data.counts.following} seguindo
        </button>
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {data.mine ? (
        editing ? (
          <EditProfile
            data={data}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              void load();
            }}
          />
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Editar perfil e privacidade
            </Button>
          </div>
        )
      ) : (
        <div className="vj-inline-actions">
          <Button
            variant={data.following ? "secondary" : "primary"}
            onClick={() => void run(() => network.follow(userId, !data.following))}
          >
            {data.following ? "Deixar de seguir" : "Seguir"}
          </Button>
          {connection?.status === "pending" && connection.incoming ? (
            <Button onClick={() => void run(() => network.answer(connection.id, true))}>
              Aceitar conexão
            </Button>
          ) : connection ? (
            <Button
              variant="secondary"
              onClick={() => void run(() => network.disconnect(connection.id))}
            >
              {connection.status === "pending" ? "Cancelar convite" : "Desfazer conexão"}
            </Button>
          ) : profile.whoCanConnect === "everyone" ? (
            <Button variant="secondary" onClick={() => void run(() => network.connect(userId))}>
              Conectar
            </Button>
          ) : null}
          {profile.whoCanMessage === "nobody" ? null : (
            <Button
              variant="secondary"
              onClick={async () => {
                if (!actions.me) return actions.onLogin();
                const res = await inbox.direct(userId);
                if (isApiFailure(res)) setError(hubError(res));
                else window.location.href = `/app/mensagens?conversa=${res.thread.id}`;
              }}
            >
              Mensagem
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() =>
              actions.me ? actions.onReport({ kind: "users", id: userId }) : actions.onLogin()
            }
          >
            Denunciar
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              if (window.confirm("Bloquear? Vocês deixam de ver um ao outro."))
                void run(() => network.block(userId, true));
            }}
          >
            Bloquear
          </Button>
        </div>
      )}
      <Dialog open={Boolean(list)} title={list?.title ?? ""} onClose={() => setList(null)}>
        {list?.items.length ? (
          list.items.map((person) => (
            <PersonLine
              key={person.userId}
              person={person}
              onOpen={(id) => {
                setList(null);
                actions.onOpen(id);
              }}
            />
          ))
        ) : (
          <p>Ninguém por aqui ainda.</p>
        )}
      </Dialog>
    </section>
  );
}

const CHOICES = {
  profileVisibility: [
    "Quem vê o perfil",
    { public: "Todos", connections: "Só conexões", private: "Só eu" },
  ],
  whoCanFollow: ["Quem pode seguir", { everyone: "Todos", connections: "Só conexões" }],
  whoCanConnect: ["Quem pode pedir conexão", { everyone: "Todos", nobody: "Ninguém" }],
  whoCanMessage: [
    "Quem pode mandar mensagem",
    { everyone: "Todos", connections: "Só conexões", nobody: "Ninguém" },
  ],
} as const;

function EditProfile({
  data,
  onSaved,
  onCancel,
}: {
  data: SocialProfile;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [photo, setPhoto] = useState<Media[]>([]);
  const [cover, setCover] = useState<Media[]>([]);
  const [blocked, setBlocked] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void network.blocked().then((res) => !isApiFailure(res) && setBlocked(res.items));
  }, []);
  const { profile } = data;
  const pictures = ".jpg,.jpeg,.png,.webp";
  return (
    <form
      className="vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const drop = (key: string) => form.get(key) === "on";
        setBusy(true);
        const res = await network.saveMe({
          ...Object.fromEntries(
            ["headline", "bio", "practiceAreas", "locationLabel", ...Object.keys(CHOICES)].map(
              (key) => [key, form.get(key) ?? ""],
            ),
          ),
          ...(photo[0]
            ? { avatarMediaId: photo[0].id }
            : drop("noPhoto")
              ? { avatarMediaId: null }
              : {}),
          ...(cover[0]
            ? { coverMediaId: cover[0].id }
            : drop("noCover")
              ? { coverMediaId: null }
              : {}),
        });
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onSaved();
      }}
    >
      <MediaPicker
        value={photo}
        onChange={setPhoto}
        onError={setError}
        max={1}
        accept={pictures}
        label="Foto do perfil"
      />
      {profile.avatarUrl ? (
        <label className="vj-check">
          <input type="checkbox" name="noPhoto" /> Tirar a foto atual
        </label>
      ) : null}
      <MediaPicker
        value={cover}
        onChange={setCover}
        onError={setError}
        max={1}
        accept={pictures}
        label="Capa"
      />
      {profile.coverImageUrl ? (
        <label className="vj-check">
          <input type="checkbox" name="noCover" /> Tirar a capa atual
        </label>
      ) : null}
      <label className="vj-stack" htmlFor="r-atuacao">
        Atuação em uma linha
        <Input
          id="r-atuacao"
          name="headline"
          maxLength={160}
          defaultValue={profile.headline ?? ""}
        />
      </label>
      <label className="vj-stack" htmlFor="r-bio">
        Sobre você
        <Textarea
          id="r-bio"
          name="bio"
          rows={4}
          maxLength={1_000}
          defaultValue={profile.bio ?? ""}
        />
      </label>
      <label className="vj-stack" htmlFor="r-areas">
        Áreas
        <Input
          id="r-areas"
          name="practiceAreas"
          maxLength={400}
          defaultValue={profile.practiceAreas ?? ""}
        />
      </label>
      <label className="vj-stack" htmlFor="r-local">
        Cidade e estado
        <Input
          id="r-local"
          name="locationLabel"
          maxLength={120}
          defaultValue={profile.locationLabel ?? ""}
        />
      </label>
      <div className="vj-filters">
        {Object.entries(CHOICES).map(([key, [label, options]]) => (
          <label key={key} htmlFor={`r-${key}`}>
            {label}
            <Select id={`r-${key}`} name={key} defaultValue={profile[key as keyof typeof CHOICES]}>
              {Object.entries(options).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </Select>
          </label>
        ))}
      </div>
      {blocked.length ? (
        <fieldset className="vj-stack">
          <legend>Bloqueados</legend>
          {blocked.map((person) => (
            <div key={person.userId} className="vj-inline-actions">
              {person.displayName}
              <Button
                variant="ghost"
                onClick={async () => {
                  const res = await network.block(person.userId, false);
                  if (!isApiFailure(res))
                    setBlocked((now) => now.filter((item) => item.userId !== person.userId));
                }}
              >
                Desbloquear
              </Button>
            </div>
          ))}
        </fieldset>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy}>
          Salvar
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
