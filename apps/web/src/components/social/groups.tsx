"use client";

import { Alert, Badge, Button, Input, LoadingState, Select, Textarea } from "@verasjuris/ui";
import { GROUP_TOPICS } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { network, type GroupPage, type GroupRow } from "../../lib/network";

const topic = (key: string) => GROUP_TOPICS[key as keyof typeof GROUP_TOPICS] ?? "Geral";

function GroupForm({
  page,
  onDone,
  onCancel,
}: {
  page?: GroupPage;
  onDone: (page: GroupPage) => void;
  onCancel: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const group = page?.group;
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        setBusy(true);
        const res = await network.saveGroup(group?.id ?? null, body);
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onDone(res);
      }}
    >
      <h2 className="vj-card-title">{group ? "Editar grupo" : "Novo grupo"}</h2>
      <label className="vj-stack" htmlFor="gr-nome">
        Nome
        <Input
          id="gr-nome"
          name="name"
          required
          minLength={3}
          maxLength={80}
          defaultValue={group?.name}
        />
      </label>
      <label className="vj-stack" htmlFor="gr-texto">
        Sobre o que é
        <Textarea
          id="gr-texto"
          name="description"
          rows={2}
          maxLength={500}
          defaultValue={group?.description}
        />
      </label>
      <label className="vj-stack" htmlFor="gr-regras">
        Regras (opcional)
        <Textarea
          id="gr-regras"
          name="rules"
          rows={3}
          maxLength={2_000}
          defaultValue={group?.rules}
        />
      </label>
      <div className="vj-pair">
        <label className="vj-stack" htmlFor="gr-area">
          Área
          <Select id="gr-area" name="topic" defaultValue={group?.topic ?? "geral"}>
            {Object.entries(GROUP_TOPICS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        <label className="vj-stack" htmlFor="gr-quem">
          Quem lê
          <Select id="gr-quem" name="privacy" defaultValue={group?.privacy ?? "public"}>
            {group?.privacy === "private" ? null : <option value="public">Todos</option>}
            <option value="private">Só membros aceitos</option>
          </Select>
        </label>
      </div>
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

export function Groups({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<GroupRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      const res = await network.groups(q.trim());
      if (isApiFailure(res)) setError(hubError(res));
      else setItems(res.items);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {adding ? (
        <GroupForm onDone={(page) => onOpen(page.group.id)} onCancel={() => setAdding(false)} />
      ) : (
        <div className="vj-inline-actions">
          <input
            className="vj-input"
            type="search"
            aria-label="Procurar grupos"
            placeholder="Procurar grupos"
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
          <Button onClick={() => setAdding(true)}>Novo grupo</Button>
        </div>
      )}
      {!items && !error ? <LoadingState label="Carregando grupos" /> : null}
      {items?.length === 0 ? <p className="vj-meta">Nenhum grupo encontrado.</p> : null}
      <ul className="vj-bento">
        {items?.map((item) => (
          <li key={item.id} className="vj-tile">
            <button type="button" className="vj-tile-link" onClick={() => onOpen(item.id)}>
              <strong>{item.name}</strong>
              <span>{item.description}</span>
              <span className="vj-meta">
                {topic(item.topic)}, {item.members} {item.members === 1 ? "pessoa" : "pessoas"}
                {item.privacy === "private" ? ", fechado" : ""}
              </span>
              {item.role ? <Badge tone="success">Você participa</Badge> : null}
              {item.status === "pending" ? <Badge tone="warning">Pedido enviado</Badge> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GroupHeader({
  id,
  onPage,
  onLeft,
  onPerson,
}: {
  id: string;
  onPage: (page: GroupPage) => void;
  onLeft: () => void;
  onPerson: (userId: string) => void;
}) {
  const [page, setPage] = useState<GroupPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const show = useCallback(
    (next: GroupPage) => {
      setPage(next);
      onPage(next);
    },
    [onPage],
  );
  useEffect(() => {
    void network.group(id).then((res) => (isApiFailure(res) ? setError(hubError(res)) : show(res)));
  }, [id, show]);
  if (!page) {
    return error ? <Alert tone="error" title={error} /> : <LoadingState label="Carregando grupo" />;
  }
  const { group } = page;
  const moderates = page.role === "owner" || page.role === "moderator";
  const run = async (action: ReturnType<typeof network.group>) => {
    const res = await action;
    if (isApiFailure(res)) setError(hubError(res));
    else show(res);
  };
  if (editing) {
    return (
      <GroupForm
        page={page}
        onCancel={() => setEditing(false)}
        onDone={(next) => {
          show(next);
          setEditing(false);
        }}
      />
    );
  }
  const waiting = page.members.filter((item) => item.status === "pending");
  return (
    <section className="vj-card vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      <h2 className="vj-section-title">{group.name}</h2>
      <p className="vj-meta">
        {topic(group.topic)}
        {group.privacy === "private" ? ", grupo fechado" : ", aberto a todos"}
      </p>
      {group.description ? <p className="vj-prewrap">{group.description}</p> : null}
      <div className="vj-inline-actions">
        {page.role ? (
          <Button
            variant="ghost"
            onClick={async () => {
              if (!window.confirm("Sair deste grupo?")) return;
              const res = await network.leaveGroup(id);
              if (isApiFailure(res)) setError(hubError(res));
              else onLeft();
            }}
          >
            Sair
          </Button>
        ) : page.status === "pending" ? (
          <Badge tone="warning">Esperando a moderação aceitar</Badge>
        ) : (
          <Button onClick={() => void run(network.joinGroup(id))}>
            {group.privacy === "private" ? "Pedir para entrar" : "Entrar no grupo"}
          </Button>
        )}
        {moderates ? (
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Editar
          </Button>
        ) : null}
      </div>
      {waiting.length ? (
        <ul className="vj-rows">
          {waiting.map((item) => (
            <li key={item.userId}>
              <span>{item.name} quer entrar</span>
              <div className="vj-inline-actions">
                <Button onClick={() => void run(network.moderate(id, item.userId, "accept"))}>
                  Aceitar
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => void run(network.moderate(id, item.userId, "remove"))}
                >
                  Recusar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {group.rules ? (
        <details>
          <summary>Regras</summary>
          <p className="vj-prewrap">{group.rules}</p>
        </details>
      ) : null}
      {page.canRead ? (
        <details>
          <summary>
            Pessoas ({page.members.filter((item) => item.status === "active").length})
          </summary>
          <ul className="vj-rows">
            {page.members
              .filter((item) => item.status !== "pending")
              .map((item) => (
                <li key={item.userId}>
                  <button
                    type="button"
                    className="vj-link-button"
                    onClick={() => onPerson(item.userId)}
                  >
                    {item.name}
                  </button>
                  <span className="vj-meta">
                    {item.status === "banned"
                      ? "Banida"
                      : item.role === "owner"
                        ? "Criou o grupo"
                        : item.role === "moderator"
                          ? "Modera"
                          : ""}
                  </span>
                  {moderates && item.role !== "owner" ? (
                    <Select
                      aria-label={`Ação para ${item.name}`}
                      value=""
                      onChange={(event) => {
                        if (
                          event.target.value === "ban" &&
                          !window.confirm(`Banir ${item.name}?`)
                        ) {
                          return;
                        }
                        void run(network.moderate(id, item.userId, event.target.value));
                      }}
                    >
                      <option value="">Moderar</option>
                      {item.status === "banned" ? (
                        <option value="unban">Tirar o banimento</option>
                      ) : (
                        <>
                          {page.role === "owner" ? (
                            <option value={item.role === "moderator" ? "demote" : "promote"}>
                              {item.role === "moderator"
                                ? "Tirar da moderação"
                                : "Tornar moderador"}
                            </option>
                          ) : null}
                          <option value="remove">Tirar do grupo</option>
                          <option value="ban">Banir</option>
                        </>
                      )}
                    </Select>
                  ) : null}
                </li>
              ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
