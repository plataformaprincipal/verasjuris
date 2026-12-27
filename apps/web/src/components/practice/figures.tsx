"use client";

import { useState } from "react";

type Bars = { title?: string; unit?: string; bars: Array<{ label: string; value: number }> };
type Mind = { center: string; branches: Array<{ label: string; items?: string[] }> };
export type GraphLink = {
  from: string;
  to: string;
  label?: string;
  source?: string;
  date?: string;
  trust?: string;
};
export type GraphData = {
  nodes: Array<{ id: string; label: string; kind?: string }>;
  links?: GraphLink[];
};

const amount = (value: number, unit = "") =>
  unit === "R$"
    ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${unit}`;

/** As mesmas figuras do PDF, na tela. Texto ilegível some sem quebrar a página. */
export function Figure({ kind, source }: { kind: string; source: string }) {
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch {
    return null;
  }
  if (kind === "grafico") return <BarFigure {...(data as Bars)} />;
  if (kind === "mapa") return <MindFigure {...(data as Mind)} />;
  if (kind === "grafo") return <GraphFigure {...(data as GraphData)} />;
  return null;
}

function BarFigure({ title, unit, bars }: Bars) {
  const top = Math.max(...bars.map((bar) => bar.value), 1e-9);
  return (
    <figure className="vj-bars">
      {title ? <figcaption>{title}</figcaption> : null}
      <dl>
        {bars.map((bar) => (
          <div key={bar.label}>
            <dt>{bar.label}</dt>
            <dd>
              <span
                className="vj-bars-fill"
                style={{ inlineSize: `${(bar.value / top) * 70}%` }}
                aria-hidden="true"
              />
              {amount(bar.value, unit)}
            </dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}

function MindFigure({ center, branches }: Mind) {
  return (
    <figure className="vj-mind">
      <figcaption>{center}</figcaption>
      <ul>
        {branches.map((branch) => (
          <li key={branch.label}>
            <strong>{branch.label}</strong>
            {branch.items?.length ? (
              <ul>
                {branch.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </figure>
  );
}

const [W, H] = [760, 480];

/** Toque em um nome para ver só os vínculos dele, com a fonte de cada um. */
export function GraphFigure({ nodes, links = [] }: GraphData) {
  const [picked, setPicked] = useState<string | null>(null);
  const degree = (id: string) => links.filter((link) => link.from === id || link.to === id).length;
  const [hub, ...rest] = [...nodes].sort((a, b) => degree(b.id) - degree(a.id));
  if (!hub) return null;
  const spots = new Map([[hub.id, { x: W / 2, y: H / 2 }]]);
  for (const [i, node] of rest.entries()) {
    const angle = (Math.PI * 2 * i) / rest.length - Math.PI / 2;
    const ring = rest.length > 12 && i % 2 ? 0.6 : 1;
    spots.set(node.id, {
      x: W / 2 + Math.cos(angle) * (W / 2 - 80) * ring,
      y: H / 2 + Math.sin(angle) * (H / 2 - 34) * ring,
    });
  }
  const name = new Map(nodes.map((node) => [node.id, node.label]));
  const shown = picked ? links.filter((link) => link.from === picked || link.to === picked) : links;
  const near = new Set(shown.flatMap((link) => [link.from, link.to]));
  return (
    <figure className="vj-graph">
      <div className="vj-flow">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} aria-hidden="true">
          {links.map((link) => {
            const [a, b] = [spots.get(link.from), spots.get(link.to)];
            return a && b ? (
              <line
                key={`${link.from}-${link.to}-${link.label}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className={shown.includes(link) ? "vj-graph-on" : "vj-graph-off"}
              />
            ) : null;
          })}
          {nodes.map((node) => {
            const spot = spots.get(node.id)!;
            const label = node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label;
            return (
              <g key={node.id} opacity={picked && !near.has(node.id) ? 0.35 : 1}>
                <rect
                  x={spot.x - 74}
                  y={spot.y - 18}
                  width={148}
                  height={36}
                  rx={8}
                  className={node.id === (picked ?? hub.id) ? "vj-graph-hub" : "vj-graph-node"}
                />
                <text
                  x={spot.x}
                  y={spot.y + 5}
                  textAnchor="middle"
                  className={node.id === (picked ?? hub.id) ? "vj-graph-hub-text" : undefined}
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <label className="vj-graph-pick">
        Ver vínculos de
        <select
          className="vj-select"
          value={picked ?? ""}
          onChange={(e) => setPicked(e.target.value || null)}
        >
          <option value="">Todos</option>
          {nodes.map((node) => (
            <option key={node.id} value={node.id}>
              {node.label}
            </option>
          ))}
        </select>
      </label>
      <ul className="vj-rows">
        {shown.map((link) => (
          <li key={`${link.from}-${link.to}-${link.label}`}>
            <div>
              <strong>
                {name.get(link.from)} › {name.get(link.to)}
              </strong>
              <p>{link.label}</p>
              <p className="vj-meta">
                {[link.source, link.date, link.trust ? `confiança ${link.trust}` : ""]
                  .filter(Boolean)
                  .join(". ")}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}
