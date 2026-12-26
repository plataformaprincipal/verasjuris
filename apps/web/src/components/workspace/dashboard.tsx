"use client";

import { Alert, Button, IconButton, Select } from "@verasjuris/ui";
import { WIDGETS, type WidgetKey } from "@verasjuris/validation";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  CalendarDays,
  Coins,
  FileSignature,
  FileText,
  FolderKanban,
  Handshake,
  Hourglass,
  Inbox,
  ListChecks,
  Maximize2,
  Minimize2,
  Store,
  Users,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { workspace, type Home, type Widget } from "../../lib/workspace";
import { NoticeList } from "../notices";

const ICON: Record<WidgetKey, LucideIcon> = {
  prazos: Hourglass,
  agenda: CalendarDays,
  tarefas: ListChecks,
  casos: Briefcase,
  intimacoes: Inbox,
  clientes: Users,
  receber: Wallet,
  contratos: FileSignature,
  documentos: FileText,
  solicitacoes: Store,
  parceiro: Handshake,
  cartoes: BookOpen,
  espacos: FolderKanban,
  creditos: Coins,
  avisos: Bell,
  atalhos: Zap,
};
const EMPTY: Partial<Record<WidgetKey, string>> = {
  prazos: "Nenhum prazo aberto.",
  agenda: "Nada nos próximos 14 dias.",
  tarefas: "Nenhuma tarefa com você.",
  casos: "Nenhum caso em andamento.",
  intimacoes: "Nenhuma intimação nova.",
  clientes: "Nenhum cliente ainda.",
  contratos: "Nenhum contrato ativo.",
  documentos: "Nenhum documento ainda.",
  solicitacoes: "Nenhuma solicitação aberta.",
  parceiro: "Nada esperando sua resposta.",
  cartoes: "Nada para revisar hoje.",
  espacos: "Nenhum espaço ainda.",
};
const when = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

export type Shortcut = { href: string; label: string };

function Body({ widget, shortcuts }: { widget: Widget; shortcuts: Shortcut[] }) {
  if (widget.failed) return <p className="vj-meta">Não carregou agora. Atualize a tela.</p>;
  if (widget.key === "avisos") return <NoticeList limit={3} />;
  if (widget.key === "atalhos") {
    return (
      <ul className="vj-widget-links">
        {shortcuts.map((item) => (
          <li key={item.href}>
            <a href={item.href}>{item.label}</a>
          </li>
        ))}
      </ul>
    );
  }
  const { data } = widget;
  if (!data) return null;
  return (
    <>
      {data.amountCents !== undefined ? (
        <strong className="vj-widget-number">{money(data.amountCents)}</strong>
      ) : data.total !== null && (data.total > 0 || !data.items.length) ? (
        <strong className="vj-widget-number">{data.total.toLocaleString("pt-BR")}</strong>
      ) : null}
      {data.items.length ? (
        <ul className="vj-widget-items">
          {data.items.map((item) => (
            <li key={`${item.href}-${item.title}-${item.at}`}>
              <a href={item.href}>{item.title}</a>
              <span className="vj-meta">
                {[item.detail, item.at ? when(item.at) : null].filter(Boolean).join(" ")}
              </span>
            </li>
          ))}
        </ul>
      ) : EMPTY[widget.key] && !data.total ? (
        <p className="vj-meta">{EMPTY[widget.key]}</p>
      ) : null}
    </>
  );
}

/** Painel montado pela pessoa: arrasta, aumenta, tira e põe blocos. */
export function Dashboard({ orgId, shortcuts }: { orgId: string; shortcuts: Shortcut[] }) {
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => {
    void workspace
      .home(orgId)
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setHome(res)));
  }, [orgId]);
  if (!home) {
    return error ? (
      <Alert tone="error" title={error} />
    ) : (
      <div className="vj-bento vj-board-home" aria-busy="true">
        <span className="vj-visually-hidden" role="status">
          Carregando painel
        </span>
        {[true, false, false, true, false].map((wide, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: blocos de espera, sem identidade.
            key={index}
            className={`vj-tile vj-skeleton ${wide ? "vj-tile-wide" : ""}`}
          />
        ))}
      </div>
    );
  }
  const save = async (widgets: Array<{ key: WidgetKey; wide: boolean }>) => {
    // Mostra na hora e confirma com o servidor.
    setHome({
      ...home,
      widgets: widgets.map((item) => ({
        ...(home.widgets.find((one) => one.key === item.key) ?? { failed: false, data: null }),
        ...item,
      })),
    });
    const res = await workspace.saveHome(orgId, widgets);
    if (isApiFailure(res)) setError(hubError(res));
    else {
      setError(null);
      setHome(res);
    }
  };
  const layout = home.widgets.map(({ key, wide }) => ({ key, wide }));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= layout.length || from === to) return;
    const next = [...layout];
    next.splice(to, 0, ...next.splice(from, 1));
    setSaid(`${WIDGETS[layout[from]!.key]} na posição ${to + 1} de ${layout.length}`);
    void save(next);
  };
  const missing = home.available.filter((key) => !layout.some((item) => item.key === key));
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button variant="secondary" onClick={() => setEditing(!editing)}>
          {editing ? "Pronto" : "Montar painel"}
        </Button>
        {editing && missing.length ? (
          <Select
            aria-label="Pôr um bloco"
            value=""
            onChange={(event) =>
              void save([...layout, { key: event.target.value as WidgetKey, wide: false }])
            }
          >
            <option value="" disabled>
              Pôr um bloco
            </option>
            {missing.map((key) => (
              <option key={key} value={key}>
                {WIDGETS[key]}
              </option>
            ))}
          </Select>
        ) : null}
        {editing && home.custom ? (
          <Button
            variant="ghost"
            onClick={async () => {
              const res = await workspace.resetHome(orgId);
              if (isApiFailure(res)) setError(hubError(res));
              else setHome(res);
            }}
          >
            Voltar ao original
          </Button>
        ) : null}
      </div>
      <p className="vj-visually-hidden" aria-live="polite">
        {said}
      </p>
      {layout.length ? null : <p className="vj-meta">Painel vazio. Ponha um bloco.</p>}
      <ul className={`vj-bento vj-board-home ${editing ? "is-editing" : ""}`}>
        {home.widgets.map((widget, index) => {
          const Icon = ICON[widget.key] ?? Bot;
          const name = WIDGETS[widget.key];
          return (
            <li
              key={widget.key}
              className={`vj-tile ${widget.wide ? "vj-tile-wide" : ""} ${dragging === index ? "is-dragging" : ""}`}
              draggable={editing}
              onDragStart={() => setDragging(index)}
              onDragEnd={() => setDragging(null)}
              onDragOver={(event) => editing && event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging !== null) move(dragging, index);
                setDragging(null);
              }}
            >
              <h2 className="vj-widget-title">
                <Icon size={18} aria-hidden="true" />
                {widget.data ? <a href={widget.data.href}>{name}</a> : name}
              </h2>
              {editing ? (
                <div className="vj-widget-tools">
                  <IconButton
                    label={`${name} para antes`}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ArrowLeft size={18} aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={`${name} para depois`}
                    disabled={index === layout.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <ArrowRight size={18} aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={widget.wide ? `Diminuir ${name}` : `Aumentar ${name}`}
                    onClick={() =>
                      void save(
                        layout.map((item, at) =>
                          at === index ? { ...item, wide: !item.wide } : item,
                        ),
                      )
                    }
                  >
                    {widget.wide ? (
                      <Minimize2 size={18} aria-hidden="true" />
                    ) : (
                      <Maximize2 size={18} aria-hidden="true" />
                    )}
                  </IconButton>
                  <IconButton
                    label={`Tirar ${name}`}
                    onClick={() => void save(layout.filter((_, at) => at !== index))}
                  >
                    <X size={18} aria-hidden="true" />
                  </IconButton>
                </div>
              ) : (
                <Body widget={widget} shortcuts={shortcuts} />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
