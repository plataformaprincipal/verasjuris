"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarFeed } from "../../../components/calendar-feed";
import { calendar, type EventDetail } from "../../../lib/calendar";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

type Item = {
  id: string;
  kind: "event" | "deadline" | "task";
  title: string;
  at: Date;
  time: string | null;
  href: string | null;
  event: EventDetail | null;
};
const KIND = { event: "Compromisso", deadline: "Prazo", task: "Tarefa" } as const;
const key = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const add = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const clock = (date: Date) =>
  date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
/** Valor do campo de data e hora, no horário do aparelho. */
const local = (date: Date) => `${key(date)}T${clock(date)}`;

export default function AgendaPage() {
  const { ready, orgId, permissions } = useOrgContext();
  const can = (permission: string) => permissions.includes(permission);
  const [view, setView] = useState<"month" | "week">("month");
  const [day, setDay] = useState(() => add(new Date(), 0));
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<EventDetail | "new" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const days = useMemo(() => {
    if (view === "week") {
      const start = add(day, -day.getDay());
      return Array.from({ length: 7 }, (_, i) => add(start, i));
    }
    const first = new Date(day.getFullYear(), day.getMonth(), 1);
    const start = add(first, -first.getDay());
    const last = new Date(day.getFullYear(), day.getMonth() + 1, 0);
    const weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => add(start, i));
  }, [day, view]);
  const from = days[0]!.getTime();
  const to = add(days.at(-1)!, 1).getTime();
  const readsTasks = can("task.read");
  const readsDeadlines = can("deadline.read");

  const load = useCallback(async () => {
    if (!orgId) return;
    const [events, tasks, deadlines] = await Promise.all([
      calendar.events(orgId, new Date(from), new Date(to)),
      readsTasks ? calendar.tasks(orgId) : null,
      readsDeadlines ? calendar.deadlines(orgId) : null,
    ]);
    if (isApiFailure(events)) return setError(hubError(events));
    setError(null);
    const inside = (date: Date) => date.getTime() >= from && date.getTime() < to;
    setItems(
      [
        ...events.events
          .filter((event) => event.status !== "cancelled")
          .map((event) => ({
            id: event.id,
            kind: "event" as const,
            title: event.title,
            at: new Date(event.startsAt),
            time: event.allDay ? null : clock(new Date(event.startsAt)),
            href: null,
            event,
          })),
        ...(tasks && !isApiFailure(tasks) ? tasks.tasks : [])
          .filter((task) => task.dueAt && !["done", "cancelled", "archived"].includes(task.status))
          .map((task) => ({
            id: task.id,
            kind: "task" as const,
            title: task.title,
            at: new Date(task.dueAt!),
            time: null,
            href: `/app/tarefas/${task.id}`,
            event: null,
          })),
        ...(deadlines && !isApiFailure(deadlines) ? deadlines.deadlines : [])
          .filter(
            (item) =>
              (item.confirmedDueAt ?? item.calculatedDueAt) &&
              !["completed", "cancelled"].includes(item.status),
          )
          .map((item) => ({
            id: item.id,
            kind: "deadline" as const,
            title: item.title,
            at: new Date((item.confirmedDueAt ?? item.calculatedDueAt)!),
            time: null,
            href: `/app/prazos/${item.id}`,
            event: null,
          })),
      ]
        .filter((item) => inside(item.at))
        .sort((a, b) => a.at.getTime() - b.at.getTime()),
    );
  }, [orgId, from, to, readsTasks, readsDeadlines]);
  useEffect(() => void load(), [load]);

  const close = useCallback(() => {
    setEditing(null);
    setFormError(null);
  }, []);
  const move = (step: number) =>
    setDay(
      view === "week" ? add(day, step * 7) : new Date(day.getFullYear(), day.getMonth() + step, 1),
    );
  if (ready && !can("calendar.read")) {
    return <EmptyState title="Sem permissão">Peça acesso à agenda para a organização.</EmptyState>;
  }
  const today = key(new Date());
  const of = (date: Date) => items?.filter((item) => key(item.at) === key(date)) ?? [];
  const chosen = of(day);
  const canCreate = can("calendar.create");
  const canEdit = can("calendar.update");
  const start = editing && editing !== "new" ? new Date(editing.startsAt) : null;
  const base = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9);

  return (
    <div className="vj-stack">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Agenda" }]} />
      <PageHeader
        title="Agenda"
        actions={
          canCreate ? (
            <Button onClick={() => setEditing("new")}>Novo compromisso</Button>
          ) : undefined
        }
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="warning" title={notice} /> : null}
      <div className="vj-header-actions">
        <IconButton label="Anterior" onClick={() => move(-1)}>
          <ChevronLeft size={20} aria-hidden="true" />
        </IconButton>
        <h2 className="vj-section-title" aria-live="polite">
          {day.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}
        </h2>
        <IconButton label="Próximo" onClick={() => move(1)}>
          <ChevronRight size={20} aria-hidden="true" />
        </IconButton>
        <Button variant="ghost" onClick={() => setDay(add(new Date(), 0))}>
          Hoje
        </Button>
        {(["month", "week"] as const).map((item) => (
          <button
            key={item}
            type="button"
            className="vj-chat-switch"
            aria-pressed={view === item}
            onClick={() => setView(item)}
          >
            {item === "month" ? "Mês" : "Semana"}
          </button>
        ))}
      </div>
      {!items && !error ? <LoadingState label="Carregando agenda" /> : null}
      <div className="vj-month">
        {days.slice(0, 7).map((date) => (
          <span key={date.getDay()} className="vj-month-head">
            <abbr title={date.toLocaleDateString("pt-BR", { weekday: "long" })}>
              {date.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}
            </abbr>
          </span>
        ))}
        {days.map((date) => {
          const list = of(date);
          return (
            <button
              key={key(date)}
              type="button"
              className={`vj-month-day ${view === "month" && date.getMonth() !== day.getMonth() ? "is-out" : ""}`}
              aria-pressed={key(date) === key(day)}
              aria-current={key(date) === today ? "date" : undefined}
              aria-label={`${date.toLocaleDateString("pt-BR", { day: "numeric", month: "long" })}, ${list.length} ${list.length === 1 ? "item" : "itens"}`}
              onClick={() => setDay(date)}
              onDoubleClick={() => canCreate && setEditing("new")}
            >
              <strong>{date.getDate()}</strong>
              {list.slice(0, view === "week" ? 8 : 3).map((item) => (
                <span key={item.id} className={`vj-month-item is-${item.kind}`}>
                  {item.time ? `${item.time} ` : ""}
                  {item.title}
                </span>
              ))}
              {view === "month" && list.length > 3 ? (
                <span className="vj-meta">mais {list.length - 3}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <section className="vj-stack" aria-labelledby="dia">
        <h2 id="dia" className="vj-section-title">
          {day.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
        </h2>
        {items && !chosen.length ? <p className="vj-meta">Nada neste dia.</p> : null}
        <ul className="vj-rows">
          {chosen.map((item) => (
            <li key={item.id}>
              <div>
                {item.href ? (
                  <a href={item.href}>{item.title}</a>
                ) : (
                  <button
                    type="button"
                    className="vj-link-button"
                    onClick={() => setEditing(item.event)}
                  >
                    {item.title}
                  </button>
                )}
                <p className="vj-meta">
                  {KIND[item.kind]}
                  {item.event && !item.event.allDay
                    ? `, ${item.time} às ${clock(new Date(item.event.endsAt))}`
                    : ""}
                  {item.event?.locationText ? `, ${item.event.locationText}` : ""}
                </p>
              </div>
              {item.event?.meetingUrl ? (
                <a href={item.event.meetingUrl} target="_blank" rel="noopener noreferrer">
                  Entrar na reunião
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      {orgId ? <CalendarFeed orgId={orgId} /> : null}
      <Dialog
        open={editing !== null}
        title={editing === "new" ? "Novo compromisso" : "Compromisso"}
        onClose={close}
      >
        {editing ? (
          <form
            className="vj-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const text = (name: string) => String(form.get(name) ?? "").trim();
              const begins = new Date(text("starts"));
              const ends = new Date(text("ends"));
              if (ends <= begins) return setFormError("O término tem de ser depois do início.");
              const link = text("link");
              const fresh = editing === "new";
              const body = {
                title: text("title"),
                startsAt: begins.toISOString(),
                endsAt: ends.toISOString(),
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
                ...(text("place") || !fresh ? { locationText: text("place") || null } : {}),
                ...(link || !fresh ? { meetingUrl: link || null } : {}),
                ...(text("notes") || !fresh ? { description: text("notes") || null } : {}),
              };
              setBusy(true);
              const res = fresh
                ? await calendar.create(orgId!, body)
                : await calendar.update(orgId!, editing.id, body);
              setBusy(false);
              if (isApiFailure(res)) return setFormError(hubError(res));
              setNotice((res as { conflictWarning?: string | null }).conflictWarning ?? null);
              setDay(add(begins, 0));
              close();
              void load();
            }}
          >
            {formError ? <Alert tone="error" title={formError} /> : null}
            <fieldset
              className="vj-plain-fieldset vj-stack"
              disabled={editing !== "new" && !canEdit}
            >
              <label className="vj-stack" htmlFor="ag-titulo">
                Título
                <Input
                  id="ag-titulo"
                  name="title"
                  required
                  maxLength={300}
                  defaultValue={editing === "new" ? "" : editing.title}
                />
              </label>
              <div className="vj-pair">
                <label className="vj-stack" htmlFor="ag-inicio">
                  Início
                  <Input
                    id="ag-inicio"
                    name="starts"
                    type="datetime-local"
                    required
                    defaultValue={local(start ?? base)}
                  />
                </label>
                <label className="vj-stack" htmlFor="ag-fim">
                  Término
                  <Input
                    id="ag-fim"
                    name="ends"
                    type="datetime-local"
                    required
                    defaultValue={local(
                      editing === "new"
                        ? new Date(base.getTime() + 3_600_000)
                        : new Date(editing.endsAt),
                    )}
                  />
                </label>
              </div>
              <label className="vj-stack" htmlFor="ag-local">
                Local (opcional)
                <Input
                  id="ag-local"
                  name="place"
                  maxLength={500}
                  defaultValue={editing === "new" ? "" : (editing.locationText ?? "")}
                />
              </label>
              <label className="vj-stack" htmlFor="ag-link">
                Link da reunião (opcional)
                <Input
                  id="ag-link"
                  name="link"
                  type="url"
                  maxLength={500}
                  defaultValue={editing === "new" ? "" : (editing.meetingUrl ?? "")}
                />
              </label>
              <label className="vj-stack" htmlFor="ag-notas">
                Anotações (opcional)
                <Textarea
                  id="ag-notas"
                  name="notes"
                  rows={3}
                  maxLength={8_000}
                  defaultValue={editing === "new" ? "" : (editing.description ?? "")}
                />
              </label>
            </fieldset>
            <div className="vj-form-actions">
              {editing === "new" || canEdit ? (
                <Button type="submit" loading={busy}>
                  Salvar
                </Button>
              ) : null}
              {editing !== "new" && canEdit ? (
                <Button
                  variant="danger"
                  onClick={async () => {
                    if (!window.confirm("Cancelar este compromisso?")) return;
                    const res = await calendar.cancel(orgId!, editing.id);
                    if (isApiFailure(res)) return setFormError(hubError(res));
                    close();
                    void load();
                  }}
                >
                  Cancelar compromisso
                </Button>
              ) : null}
              <Button variant="ghost" onClick={close}>
                Fechar
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}
