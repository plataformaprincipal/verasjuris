"use client";

import { Mic, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { isApiFailure } from "../../lib/integration-hub";
import { workspace, type Hit } from "../../lib/workspace";

export const OPEN_PALETTE_EVENT = "vj:palette";
export const openPalette = () => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));

type Entry = { href: string; label: string; group: string };
const ACTIONS: Entry[] = [
  { href: "/app/juris-one", label: "Perguntar à IA", group: "Ação" },
  { href: "/app/meu-caso", label: "Contar um caso", group: "Ação" },
  { href: "/app/tarefas/nova", label: "Nova tarefa", group: "Ação" },
  { href: "/app/casos/novo", label: "Novo caso", group: "Ação" },
  { href: "/app/marketplace?aba=ajuda", label: "Pedir um serviço", group: "Ação" },
  { href: "/app/horas", label: "Marcar horas", group: "Ação" },
  { href: "/app/mensagens", label: "Escrever mensagem", group: "Ação" },
];
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

type Speech = {
  lang: string;
  onresult: (event: { results: Array<Array<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
  start: () => void;
};
function speech(): Speech | null {
  const scope = window as unknown as Record<string, (new () => Speech) | undefined>;
  const Engine = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  return Engine ? new Engine() : null;
}

/** Abre com Ctrl K ou ⌘ K: telas, ações e tudo o que a pessoa guardou. */
export function CommandPalette({ entries, orgId }: { entries: Entry[]; orgId: string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const [listening, setListening] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);

  useEffect(() => {
    setCanSpeak("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
    const open = () => {
      if (ref.current?.open) return;
      setQ("");
      setActive(0);
      ref.current?.showModal();
      input.current?.focus();
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (ref.current?.open) ref.current.close();
        else open();
      }
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, open);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, open);
    };
  }, []);

  const term = q.trim();
  useEffect(() => {
    setActive(0);
    if (term.length < 2 || !orgId) {
      setHits([]);
      setSearching(false);
      return;
    }
    let current = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void workspace.search(orgId, term).then((res) => {
        if (!current) return;
        setHits(isApiFailure(res) ? [] : res.items);
        setSearching(false);
      });
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [term, orgId]);

  const options = useMemo(() => {
    const words = plain(term).split(/\s+/).filter(Boolean);
    const screens = [
      ...ACTIONS.filter((item) =>
        entries.some((entry) => item.href.startsWith(entry.href) && entry.href !== "/app"),
      ),
      ...entries,
    ]
      .filter((item) => words.every((word) => plain(item.label).includes(word)))
      .slice(0, term ? 8 : 12);
    return [
      ...hits.map((hit) => ({ href: hit.href, label: hit.title, group: hit.kind })),
      ...screens,
      ...(term.length > 2
        ? [
            {
              href: `/app/juris-one?pergunta=${encodeURIComponent(term)}`,
              label: `Perguntar à IA: ${term}`,
              group: "IA",
            },
          ]
        : []),
    ];
  }, [entries, hits, term]);

  const listen = () => {
    const engine = speech();
    if (!engine) return;
    engine.lang = document.documentElement.lang || "pt-BR";
    engine.onresult = (event) => setQ(event.results[0]?.[0]?.transcript ?? "");
    engine.onend = () => setListening(false);
    engine.onerror = () => setListening(false);
    setListening(true);
    engine.start();
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: o teclado fecha com Esc, nativo do dialog.
    <dialog
      ref={ref}
      className="vj-palette"
      aria-label="Buscar"
      onClick={(event) => {
        if (event.target === ref.current) ref.current?.close();
      }}
    >
      <div className="vj-palette-bar">
        <Search size={20} aria-hidden="true" />
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls="vj-palette-list"
          aria-activedescendant={options[active] ? `vj-palette-${active}` : undefined}
          aria-label="Buscar telas, casos, clientes e documentos"
          placeholder={listening ? "Pode falar" : "Buscar telas, casos, clientes"}
          value={q}
          onChange={(event) => setQ(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive((value) => (value + step + options.length) % Math.max(1, options.length));
            }
            if (event.key === "Enter" && options[active]) {
              event.preventDefault();
              window.location.assign(options[active].href);
            }
          }}
        />
        {canSpeak ? (
          <button
            type="button"
            className="vj-top-link"
            aria-label="Buscar por voz"
            aria-pressed={listening}
            onClick={listen}
          >
            <Mic size={20} aria-hidden="true" />
          </button>
        ) : null}
        <button type="button" className="vj-link-button" onClick={() => ref.current?.close()}>
          Fechar
        </button>
      </div>
      <div id="vj-palette-list" role="listbox" aria-label="Resultados" className="vj-palette-list">
        {options.map((item, index) => (
          <a
            key={`${item.group}-${item.href}-${item.label}`}
            id={`vj-palette-${index}`}
            role="option"
            aria-selected={index === active}
            href={item.href}
            tabIndex={-1}
            onMouseEnter={() => setActive(index)}
          >
            <span>{item.label}</span>
            <span className="vj-meta">{item.group}</span>
          </a>
        ))}
      </div>
      <p className="vj-meta vj-palette-foot" role="status">
        {searching ? "Procurando" : options.length ? "" : "Nada encontrado"}
      </p>
    </dialog>
  );
}
