"use client";

import {
  INTEGRATION_CATEGORIES,
  INTEGRATION_CATEGORY_LABELS,
  INTEGRATION_GROUPS,
  integrationGroup,
  type IntegrationGroup,
  INTEGRATION_MODE_HINTS,
  INTEGRATION_MODE_LABELS,
  INTEGRATION_MODES,
  integrationMode,
  type IntegrationMode,
} from "@verasjuris/types";
import { Button, Input } from "@verasjuris/ui";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { matchesSearch, type HubConnector } from "../../lib/integration-hub";

/** Onde a pessoa vai ao escolher: abre aqui ou leva à tela que atende aquele modo. */
export function connectorHref(item: HubConnector, mode: IntegrationMode): string | null {
  if (mode === "assisted") return `/app/assistido/${item.key}`;
  if (mode === "lookup") return `/app/consultas?fonte=${item.key}`;
  if (item.nativePath && item.status === "operational") return item.nativePath;
  if (mode === "connect" && item.connectionStatus !== "active") {
    if (COURT_MODELS.has(item.key)) return "/app/conexoes#conectar";
    return item.selfService ? `/app/conexoes?conectar=${item.key}` : null;
  }
  return null;
}

const COURT_MODELS = new Set(["pje", "eproc", "esaj", "projudi", "seeu"]);

export function connectorState(
  item: HubConnector,
  mode: IntegrationMode,
): { tone: "success" | "warning" | "error" | "info" | "neutral"; text: string } {
  if (item.status === "unavailable") return { tone: "error", text: "Pausada" };
  if (mode === "assisted" || mode === "lookup") return { tone: "success", text: "Disponível" };
  if (mode === "connect") {
    if (item.connectionStatus === "active") return { tone: "success", text: "Conectada" };
    if (item.connectionStatus === "failed") return { tone: "error", text: "Reconectar" };
    if (item.status === "operational") return { tone: "success", text: "Disponível" };
    if (item.selfService || COURT_MODELS.has(item.key)) return { tone: "info", text: "Conectar" };
    return { tone: "neutral", text: "Em preparação" };
  }
  if (item.status === "operational" && !item.down) return { tone: "success", text: "Disponível" };
  if (item.lastWorkedAt) {
    const day = new Date(item.lastWorkedAt).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      timeZone: "America/Sao_Paulo",
    });
    return { tone: "warning", text: `Fora do ar. Funcionou em ${day}` };
  }
  return item.down
    ? { tone: "warning", text: "Fora do ar agora" }
    : { tone: "neutral", text: "Em ativação" };
}

export function CentralCatalog({
  items,
  onOpen,
  onRequest,
}: {
  items: HubConnector[];
  onOpen: (key: string) => void;
  onRequest: () => void;
}) {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<IntegrationGroup | null>(null);
  const [mode, setMode] = useState<IntegrationMode | null>(null);
  const withMode = useMemo(
    () =>
      items.map((item) => ({
        item,
        mode: item.fallbackMode ?? integrationMode(item.key, item.accessMode),
      })),
    [items],
  );
  const visible = withMode.filter(
    (entry) =>
      matchesSearch(entry.item, search) &&
      (!mode || entry.mode === mode) &&
      (!group || integrationGroup(entry.item.category) === group),
  );

  return (
    <>
      <nav className="vj-market-tabs" aria-label="Para que serve">
        {([null, ...Object.keys(INTEGRATION_GROUPS)] as Array<IntegrationGroup | null>).map(
          (key) => (
            <button
              key={key ?? "todas"}
              type="button"
              className="vj-chat-switch"
              aria-pressed={group === key}
              onClick={() => setGroup(key)}
            >
              {key ? INTEGRATION_GROUPS[key].name : "Todas"}
            </button>
          ),
        )}
      </nav>
      {group ? <p className="vj-hint">{INTEGRATION_GROUPS[group].text}</p> : null}
      <div className="vj-hub-toolbar">
        <div className="vj-hub-search">
          <Search size={18} aria-hidden="true" />
          <Input
            type="search"
            aria-label="Buscar integração"
            placeholder="Buscar por nome ou finalidade"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <fieldset className="vj-chips" aria-label="Como funciona">
          {INTEGRATION_MODES.map((key) => (
            <button
              key={key}
              type="button"
              className="vj-chip"
              aria-pressed={mode === key}
              onClick={() => setMode(mode === key ? null : key)}
            >
              {INTEGRATION_MODE_LABELS[key]}{" "}
              <span>{withMode.filter((entry) => entry.mode === key).length}</span>
            </button>
          ))}
        </fieldset>
      </div>
      {mode ? <p className="vj-hint">{INTEGRATION_MODE_HINTS[mode]}</p> : null}
      <p className="vj-visually-hidden" role="status">
        {visible.length} integrações encontradas
      </p>
      {INTEGRATION_CATEGORIES.map((category) => {
        const entries = visible.filter((entry) => entry.item.category === category);
        if (entries.length === 0) return null;
        return (
          <section key={category} className="vj-hub-group" aria-labelledby={`cat-${category}`}>
            <h2 id={`cat-${category}`}>{INTEGRATION_CATEGORY_LABELS[category]}</h2>
            <div className="vj-hub-grid">
              {entries.map((entry) => (
                <Tile key={entry.item.key} {...entry} onOpen={onOpen} />
              ))}
            </div>
          </section>
        );
      })}
      {visible.length === 0 ? (
        <div className="vj-card vj-stack">
          <h2 className="vj-card-title">Nenhuma integração com esse filtro</h2>
          <p>Mude a busca ou peça uma integração nova. A análise sai em até 48 horas.</p>
          <div className="vj-inline-actions">
            <Button
              variant="secondary"
              onClick={() => {
                setSearch("");
                setMode(null);
              }}
            >
              Limpar busca
            </Button>
            <Button variant="ghost" onClick={onRequest}>
              Pedir integração
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Tile({
  item,
  mode,
  onOpen,
}: {
  item: HubConnector;
  mode: IntegrationMode;
  onOpen: (key: string) => void;
}) {
  const state = connectorState(item, mode);
  const href = connectorHref(item, mode);
  const content = (
    <>
      <strong>{item.name}</strong>
      <p>{item.purpose}</p>
      <span className="vj-hub-tile-foot">
        <span className={`vj-state vj-state-${state.tone}`}>{state.text}</span>
        <span className="vj-mode">{INTEGRATION_MODE_LABELS[mode]}</span>
      </span>
    </>
  );
  return href ? (
    <a className="vj-hub-tile" href={href}>
      {content}
    </a>
  ) : (
    <button type="button" className="vj-hub-tile" onClick={() => onOpen(item.key)}>
      {content}
    </button>
  );
}
