"use client";

import { useState } from "react";
import { GROUPS, TOOLS, type Tool } from "../lib/tools";

const plain = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function ToolCards({ items }: { items: Tool[] }) {
  return (
    <div className="vj-feature-grid">
      {items.map((tool) => (
        <a key={tool.slug} className="vj-card vj-card-link" href={`/ferramentas/${tool.slug}`}>
          <h3 className="vj-card-title">{tool.name}</h3>
          <p>{tool.text}</p>
        </a>
      ))}
    </div>
  );
}

export function ToolGrid({ group, q = "" }: { group?: string; q?: string }) {
  const [text, setText] = useState(q);
  const [only, setOnly] = useState(group && GROUPS[group] ? group : "");
  const items = TOOLS.filter(
    (tool) =>
      (!only || tool.group === only) &&
      plain(`${tool.name} ${tool.text} ${tool.points.join(" ")}`).includes(plain(text.trim())),
  );
  return (
    <div className="vj-stack">
      <search className="vj-filters">
        <label>
          Procurar
          <input type="search" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <label>
          Assunto
          <select value={only} onChange={(event) => setOnly(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(GROUPS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      {items.length === 0 ? <p>Nada encontrado. Tente outra palavra.</p> : null}
      {Object.entries(GROUPS).map(([key, label]) => {
        const own = items.filter((tool) => tool.group === key);
        return own.length ? (
          <section key={key} className="vj-stack" aria-labelledby={`g-${key}`}>
            <h2 id={`g-${key}`} className="vj-section-title">
              {label}
            </h2>
            <ToolCards items={own} />
          </section>
        ) : null;
      })}
    </div>
  );
}
