"use client";

import { Alert, Badge, Button, Input, PageHeader, Select } from "@verasjuris/ui";
import { FILING_STATUS, SHARE_STATUS } from "@verasjuris/validation";
import { useCallback, useEffect, useState } from "react";
import { usePage } from "../../../../components/business/use-page";
import { DeskFilingView } from "../../../../components/filings/desk-filing";
import { ServiceEditor } from "../../../../components/filings/service-editor";
import { filingDesk, filingTone, priceText } from "../../../../lib/filings";
import { dateTime, isApiFailure } from "../../../../lib/integration-hub";

const TABS = [
  ["queue", "Fila"],
  ["catalog", "Serviços e preços"],
  ["auctioneers", "Leiloeiros"],
] as const;

export default function AdminFilingsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("queue");
  return (
    <div className="vj-hub">
      <PageHeader
        title="Extrajudicial"
        description="O conteúdo do pedido só abre para quem assume."
      />
      <div className="vj-inline-actions">
        {TABS.map(([key, label]) => (
          <Button
            key={key}
            variant={tab === key ? "primary" : "secondary"}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>
      {tab === "queue" ? <Queue /> : tab === "catalog" ? <Catalog /> : <Auctioneers />}
    </div>
  );
}

function Queue() {
  const { data, setData, error, busy, run, pending } = usePage(filingDesk.queue);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("open");
  useEffect(() => setOpen(new URLSearchParams(window.location.search).get("pedido")), []);
  const refresh = useCallback(() => {
    void filingDesk.queue().then((res) => !isApiFailure(res) && setData(res));
  }, [setData]);
  if (!data) return pending;
  const current = data.items.find((item) => item.id === open);
  const items = data.items.filter((item) =>
    filter === "mine"
      ? item.assigneeUserId === data.me && item.status !== "done"
      : filter === "free"
        ? !item.assigneeUserId && item.status !== "done"
        : filter === "late"
          ? item.late
          : filter === "done"
            ? item.status === "done"
            : item.status !== "done",
  );
  const assign = async (id: string, userId: string) => {
    const res = await run(`a-${id}`, () => filingDesk.assign(id, userId));
    if (res) setData(res);
    return res;
  };
  if (current && current.assigneeUserId === data.me) {
    return (
      <DeskFilingView
        id={current.id}
        onClose={() => {
          setOpen(null);
          refresh();
        }}
      />
    );
  }
  return (
    <>
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-filters">
        <label htmlFor="q-filter">
          Mostrar
          <Select id="q-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="open">Abertos</option>
            <option value="mine">Meus</option>
            <option value="free">Sem responsável</option>
            <option value="late">Atrasados</option>
            <option value="done">Concluídos</option>
          </Select>
        </label>
      </div>
      {items.length ? null : <p className="vj-meta">Nenhum pedido aqui.</p>}
      <ul className="vj-stack vj-plain-list">
        {items.map((item) => (
          <li key={item.id} className="vj-card vj-stack">
            <h2 className="vj-card-title">{item.title}</h2>
            <p>
              <Badge tone={filingTone(item.status)}>{FILING_STATUS[item.status]}</Badge>
              {item.urgent ? <Badge tone="warning">Urgente</Badge> : null}
              {item.late ? <Badge tone="error">Atrasado</Badge> : null}
              {item.share ? <Badge>Percentual: {SHARE_STATUS[item.share]}</Badge> : null}
            </p>
            <p className="vj-meta">
              Aberto em {dateTime(item.createdAt)}
              {item.dueAt ? `. Prazo ${dateTime(item.dueAt)}` : ""}
            </p>
            <div className="vj-filters">
              <label htmlFor={`p-${item.id}`}>
                Responsável
                <Select
                  id={`p-${item.id}`}
                  value={item.assigneeUserId ?? ""}
                  disabled={busy === `a-${item.id}`}
                  onChange={(e) => e.target.value && void assign(item.id, e.target.value)}
                >
                  <option value="">Ninguém</option>
                  {data.staff.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <div>
              <Button
                loading={busy === `a-${item.id}`}
                onClick={async () => {
                  if (item.assigneeUserId === data.me || (await assign(item.id, data.me))) {
                    setOpen(item.id);
                  }
                }}
              >
                {item.assigneeUserId === data.me ? "Abrir" : "Assumir e abrir"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Catalog() {
  const { data, setData, pending } = usePage(filingDesk.catalog);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  if (!data) return pending;
  if (editing !== null) {
    return (
      <ServiceEditor
        service={data.items.find((item) => item.key === editing) ?? null}
        staff={data.staff}
        onClose={() => setEditing(null)}
        onSaved={(next) => {
          setData(next);
          setEditing(null);
        }}
      />
    );
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = data.items.filter((item) =>
    words.every((word) => `${item.number} ${item.name}`.toLowerCase().includes(word)),
  );
  return (
    <section className="vj-card vj-stack">
      <p className="vj-hint">Mudar um preço não mexe em pedido já feito.</p>
      <div className="vj-filters">
        <label htmlFor="c-q">
          Buscar
          <Input id="c-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="vj-form-actions">
          <Button variant="secondary" onClick={() => setEditing("")}>
            Criar serviço
          </Button>
        </div>
      </div>
      <ul className="vj-rows">
        {items.map((item) => (
          <li key={item.key}>
            <div>
              <strong>
                {item.number}. {item.name}
              </strong>
              <p className="vj-meta">
                {priceText(item)}
                {item.active ? "" : ". Fora de venda"}
              </p>
            </div>
            <Button variant="ghost" onClick={() => setEditing(item.key)}>
              Editar
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Auctioneers() {
  const { data, setData, error, busy, run, pending } = usePage(filingDesk.auctioneers);
  if (!data) return pending;
  return (
    <section className="vj-card vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      <p className="vj-meta">
        Busca pública:{" "}
        {data.sync?.error
          ? `com falha. ${data.sync.error}`
          : data.sync?.finishedAt
            ? `atualizada em ${dateTime(data.sync.finishedAt)}`
            : "primeira carga em andamento"}
      </p>
      {data.items.length ? null : <p>Nenhum leiloeiro cadastrado.</p>}
      <ul className="vj-rows">
        {data.items.map((item) => (
          <li key={item.userId}>
            <div>
              <strong>{item.name}</strong>
              <p className="vj-meta">
                Matrícula {item.registration}/{item.state}. Confira na Junta Comercial.
              </p>
              <a href={item.website} target="_blank" rel="noopener noreferrer">
                {item.website}
              </a>
            </div>
            <span className="vj-inline-actions">
              {item.status === "approved" ? <Badge tone="success">Aprovado</Badge> : null}
              {item.status === "refused" ? <Badge>Recusado</Badge> : null}
              {([true, false] as const)
                .filter((approve) => item.status !== (approve ? "approved" : "refused"))
                .map((approve) => (
                  <Button
                    key={String(approve)}
                    variant={approve ? "primary" : "ghost"}
                    loading={busy === `${item.userId}-${approve}`}
                    onClick={() =>
                      void run(`${item.userId}-${approve}`, () =>
                        filingDesk.decide(item.userId, approve),
                      ).then((res) => res && setData(res))
                    }
                  >
                    {approve ? "Aprovar" : "Recusar"}
                  </Button>
                ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
