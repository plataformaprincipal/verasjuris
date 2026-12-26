"use client";

import {
  Alert,
  Badge,
  Button,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { BackupsPanel } from "../../../../components/backoffice/backups";
import { api, dateTime, hubError, isApiFailure } from "../../../../lib/integration-hub";
import { actionLabel } from "../../../../lib/types";

type Security = {
  staff: number;
  codes: { sent: number; used: number };
  sessions: Array<{
    id: string;
    email: string;
    ip: string | null;
    device: string | null;
    verified: boolean;
    startedAt: string;
    lastUsedAt: string | null;
  }>;
};
type Event = {
  id: string;
  at: string;
  action: string;
  resource: string;
  ip: string | null;
  person: string | null;
  email: string | null;
};

const device = (agent: string | null) => {
  if (!agent) return "Aparelho não informado";
  const system =
    /iPad|iPhone|Android|Mac OS|Windows|Linux/.exec(agent)?.[0].replace("Mac OS", "Mac ou iPad") ??
    "Outro";
  const browser = /Edg|OPR|Chrome|CriOS|Firefox|Safari/.exec(agent)?.[0] ?? "";
  const name = { Edg: "Edge", OPR: "Opera", CriOS: "Chrome" }[browser] ?? browser;
  return [system, name].filter(Boolean).join(", ");
};

export default function AdminSecurityPage() {
  const [data, setData] = useState<Security | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState({ q: "", area: "" });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<Security>("/platform/security").then((res) =>
      isApiFailure(res) ? setError(hubError(res)) : setData(res),
    );
  }, []);
  const load = useCallback(
    async (before?: string) => {
      const query = new URLSearchParams(
        Object.entries({ ...filter, before: before ?? "" }).filter(([, value]) => value),
      );
      const res = await api<{ items: Event[] }>(`/platform/audit?${query}`);
      if (isApiFailure(res)) return setError(hubError(res));
      setEvents((now) => (before ? [...now, ...res.items] : res.items));
      setMore(res.items.length === 100);
    },
    [filter],
  );
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);
  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando segurança" />
    );
  }
  return (
    <div className="vj-stack">
      <PageHeader
        title="Segurança"
        description="A equipe confirma um código por e-mail em todo login."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      <dl className="vj-figures">
        <div>
          <dt>Pessoas na equipe</dt>
          <dd>{data.staff}</dd>
        </div>
        <div>
          <dt>Sessões abertas</dt>
          <dd>{data.sessions.length}</dd>
        </div>
        <div>
          <dt>Códigos enviados em 7 dias</dt>
          <dd>{data.codes.sent}</dd>
        </div>
        <div>
          <dt>Códigos usados</dt>
          <dd>{data.codes.used}</dd>
        </div>
      </dl>
      <BackupsPanel />
      <section className="vj-stack" aria-labelledby="sessoes">
        <h2 id="sessoes" className="vj-section-title">
          Sessões da equipe
        </h2>
        <ul className="vj-rows">
          {data.sessions.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.email}</strong>{" "}
                <Badge tone={item.verified ? "success" : "warning"}>
                  {item.verified ? "Código confirmado" : "Sem acesso ao painel"}
                </Badge>
                <p className="vj-meta">
                  {device(item.device)}, {item.ip ?? "sem endereço"}, desde{" "}
                  {dateTime(item.startedAt)}
                </p>
              </div>
              <Button
                variant="secondary"
                onClick={async () => {
                  if (!window.confirm("Encerrar esta sessão?")) return;
                  const res = await api<Security>(
                    `/platform/security/sessions/${item.id}`,
                    "DELETE",
                  );
                  if (isApiFailure(res)) setError(hubError(res));
                  else setData(res);
                }}
              >
                Encerrar
              </Button>
            </li>
          ))}
        </ul>
      </section>
      <section className="vj-stack" aria-labelledby="registro">
        <h2 id="registro" className="vj-section-title">
          Registro de ações
        </h2>
        <div className="vj-filters">
          <label htmlFor="au-q">
            Pessoa ou ação
            <Input
              id="au-q"
              type="search"
              value={filter.q}
              onChange={(event) => setFilter({ ...filter, q: event.target.value })}
            />
          </label>
          <label htmlFor="au-area">
            Assunto
            <Select
              id="au-area"
              value={filter.area}
              onChange={(event) => setFilter({ ...filter, area: event.target.value })}
            >
              <option value="">Tudo</option>
              <option value="platform">Administração</option>
              <option value="auth">Acesso</option>
              <option value="money">Dinheiro e marketplace</option>
              <option value="ai">Inteligência artificial</option>
              <option value="social">Rede social</option>
            </Select>
          </label>
        </div>
        <div className="vj-table-wrap">
          <table className="vj-table">
            <thead>
              <tr>
                <th scope="col">Quando</th>
                <th scope="col">Quem</th>
                <th scope="col">Ação</th>
                <th scope="col">Endereço</th>
              </tr>
            </thead>
            <tbody>
              {events.map((item) => (
                <tr key={item.id}>
                  <td>{dateTime(item.at)}</td>
                  <td>{item.person ?? item.email ?? "Sistema"}</td>
                  <td>{actionLabel(item.action)}</td>
                  <td>{item.ip ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {more ? (
          <div>
            <Button variant="secondary" onClick={() => void load(events.at(-1)?.at)}>
              Mostrar mais
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
