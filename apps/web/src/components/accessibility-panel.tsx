"use client";

import { Button, IconButton } from "@verasjuris/ui";
import { Accessibility, Minus, Plus, Volume2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  A11Y_CHANGE_EVENT,
  DEFAULT_A11Y,
  applyAccessibilityToDocument,
  fetchAccessibilityPreferences,
  loadLocalAccessibility,
  saveLocalAccessibility,
  updateAccessibilityPreferences,
  type AccessibilityPreferences,
} from "../lib/accessibility";
import { isApiFailure } from "../lib/ai";
import { useAnnouncer } from "./live-announcer";
import { useLocale } from "./locale-provider";

const CONTRAST = [
  ["default", "Normal"],
  ["high", "Alto contraste"],
  ["dark_high_contrast", "Fundo escuro"],
] as const;
const SPACING = [
  ["normal", "Normal", "normal"],
  ["relaxed", "Maior", "wide"],
  ["loose", "Bem maior", "wider"],
] as const;
const SWITCHES = [
  ["highlightInteractive", "Destacar links e botões"],
  ["focusEnhancement", "Destacar onde estou no teclado"],
  ["reducedMotion", "Reduzir animações"],
  ["dyslexiaFriendlyMode", "Fonte para dislexia"],
  ["readingGuide", "Guia de leitura"],
  ["largeControls", "Botões maiores"],
  ["highVisibilityCursor", "Cursor grande"],
  ["signLanguagePreferred", "Libras (VLibras, do governo)"],
] as const satisfies ReadonlyArray<readonly [keyof AccessibilityPreferences, string]>;

/** Abre o painel a partir de qualquer página, inclusive da página de acessibilidade. */
export const OPEN_A11Y_EVENT = "vj:open-accessibility";

export function AccessibilityPanel() {
  const { locale } = useLocale();
  const { announce } = useAnnouncer();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<AccessibilityPreferences>(DEFAULT_A11Y);
  const [speaking, setSpeaking] = useState(false);
  const id = useId();
  const fabRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const show = (next: AccessibilityPreferences) => {
      setPrefs(next);
      applyAccessibilityToDocument(next);
    };
    show(loadLocalAccessibility());
    let live = true;
    void fetchAccessibilityPreferences().then((remote) => {
      if (!live || isApiFailure(remote)) return;
      saveLocalAccessibility(remote);
      show(remote);
    });
    const onOpen = () => setOpen(true);
    // Outra aba mudou a preferência.
    const onStorage = (event: StorageEvent) => event.key && show(loadLocalAccessibility());
    window.addEventListener(OPEN_A11Y_EVENT, onOpen);
    window.addEventListener("storage", onStorage);
    return () => {
      live = false;
      window.removeEventListener(OPEN_A11Y_EVENT, onOpen);
      window.removeEventListener("storage", onStorage);
      window.speechSynthesis?.cancel();
    };
  }, []);

  useEffect(() => {
    if (!prefs.readingGuide) return;
    const move = (y: number) => {
      if (guideRef.current) guideRef.current.style.top = `${Math.max(0, y - 20)}px`;
    };
    const onMove = (event: PointerEvent) => move(event.clientY);
    const onFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement)) return;
      const rect = event.target.getBoundingClientRect();
      move(rect.top + rect.height / 2);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("focusin", onFocus);
    };
  }, [prefs.readingGuide]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    panelRef.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus();
      else fabRef.current?.focus();
    };
  }, [open]);

  function commit(next: AccessibilityPreferences, message: string) {
    setPrefs(next);
    applyAccessibilityToDocument(next);
    saveLocalAccessibility(next);
    window.dispatchEvent(new CustomEvent(A11Y_CHANGE_EVENT, { detail: next }));
    announce(message);
    void updateAccessibilityPreferences(next);
  }
  const change = (partial: Partial<AccessibilityPreferences>, message: string) =>
    commit({ ...prefs, ...partial, activeProfile: null }, message);

  const size = Number.parseInt(prefs.fontScale, 10) || 100;
  const resize = (step: number) => {
    const next = Math.min(200, Math.max(80, size + step));
    change({ fontScale: String(next) }, `Texto em ${next}%`);
  };

  function readPage() {
    window.speechSynthesis.cancel();
    if (speaking) return setSpeaking(false);
    const text = document.getElementById("conteudo")?.innerText ?? document.body.innerText;
    // Trechos curtos: alguns navegadores param no meio de textos longos.
    const parts = text.match(/[^.!?\n]+[.!?\n]*/g)?.slice(0, 400) ?? [];
    if (!parts.length) return;
    for (const [i, part] of parts.entries()) {
      const speech = new SpeechSynthesisUtterance(part);
      speech.lang = locale;
      if (i === parts.length - 1) speech.onend = () => setSpeaking(false);
      window.speechSynthesis.speak(speech);
    }
    setSpeaking(true);
  }

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        className="vj-fab vj-fab-a11y"
        aria-label="Acessibilidade"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((now) => !now)}
      >
        <Accessibility size={24} aria-hidden="true" />
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={id}
          className="vj-a11y-panel"
          role="dialog"
          aria-labelledby={`${id}-titulo`}
        >
          <div className="vj-a11y-panel-header">
            <h2 id={`${id}-titulo`} className="vj-section-title">
              Acessibilidade
            </h2>
            <IconButton label="Fechar" onClick={() => setOpen(false)}>
              <X size={20} aria-hidden="true" />
            </IconButton>
          </div>

          <fieldset className="vj-a11y-group">
            <legend>Tamanho do texto</legend>
            <div className="vj-a11y-size">
              <IconButton label="Diminuir texto" disabled={size <= 80} onClick={() => resize(-10)}>
                <Minus size={20} aria-hidden="true" />
              </IconButton>
              <output>{size}%</output>
              <IconButton label="Aumentar texto" disabled={size >= 200} onClick={() => resize(10)}>
                <Plus size={20} aria-hidden="true" />
              </IconButton>
            </div>
          </fieldset>

          <fieldset className="vj-a11y-group">
            <legend>Contraste</legend>
            <div className="vj-a11y-options">
              {CONTRAST.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={prefs.contrastMode === value}
                  onClick={() =>
                    change({ contrastMode: value, colorTheme: "system" }, `Contraste: ${label}`)
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="vj-a11y-group">
            <legend>Espaço entre letras e linhas</legend>
            <div className="vj-a11y-options">
              {SPACING.map(([lineSpacing, label, letterSpacing]) => (
                <button
                  key={lineSpacing}
                  type="button"
                  aria-pressed={prefs.lineSpacing === lineSpacing}
                  onClick={() => change({ lineSpacing, letterSpacing }, `Espaço: ${label}`)}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="vj-a11y-group">
            <legend>Ajudas</legend>
            {SWITCHES.map(([key, label]) => (
              <label key={key} className="vj-check-row">
                <input
                  type="checkbox"
                  checked={Boolean(prefs[key])}
                  onChange={(event) =>
                    change(
                      { [key]: event.target.checked },
                      `${label}: ${event.target.checked ? "ligado" : "desligado"}`,
                    )
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>

          <Button variant="secondary" aria-pressed={speaking} onClick={readPage}>
            <Volume2 size={18} aria-hidden="true" />{" "}
            {speaking ? "Parar leitura" : "Ouvir esta página"}
          </Button>
          <Button variant="ghost" onClick={() => commit({ ...DEFAULT_A11Y }, "Padrão restaurado")}>
            Restaurar padrão
          </Button>
          <a href="/acessibilidade">Recursos e declaração de acessibilidade</a>
        </div>
      ) : null}
      {prefs.readingGuide ? (
        <div ref={guideRef} className="vj-reading-guide" aria-hidden="true" />
      ) : null}
    </>
  );
}
