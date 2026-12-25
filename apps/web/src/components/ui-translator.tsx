"use client";

import { createUiTranslator, type UiEntry } from "@verasjuris/validation";
import { useEffect } from "react";
import { useLocale } from "./locale-provider";

const ATTRIBUTES = ["aria-label", "aria-description", "title", "placeholder", "alt"];
/** Conteúdo de pessoas, peças, contratos e políticas fica no idioma em que foi escrito. */
const KEEP =
  '[translate="no"], [contenteditable="true"], script, style, code, pre, textarea, .vj-md, .vj-chat-plain, .vj-prose-legal';

type Run = (text: string) => string | null;
const loaded = new Map<string, Promise<Run | null>>();

function dictionary(locale: string): Promise<Run | null> {
  const known = loaded.get(locale);
  if (known) return known;
  const pending = fetch(`/api/v1/i18n/ui/${locale}`)
    .then(async (response) => {
      if (!response.ok) return null;
      const { entries } = (await response.json()) as { entries: UiEntry[] };
      return entries.length ? createUiTranslator(entries) : null;
    })
    .catch(() => null)
    .then((run) => {
      if (!run) loaded.delete(locale);
      return run;
    });
  loaded.set(locale, pending);
  return pending;
}

/** Traduz a interface já montada e acompanha as mudanças da tela. */
export function UiTranslator() {
  const { locale } = useLocale();

  useEffect(() => {
    if (locale === "pt-BR") return;
    let active = true;
    let stop = () => {};
    void dictionary(locale).then((run) => {
      if (active && run) stop = watch(run);
    });
    return () => {
      active = false;
      stop();
    };
  }, [locale]);

  return null;
}

/** No sistema de quem tem marca própria, o nome exibido é o da empresa. */
export function BrandNames({ name }: { name: string }) {
  useEffect(() => {
    let stop = () => {};
    // Espera o React assumir a página inteira: mexer no texto antes disso a faria remontar.
    const timer = window.setTimeout(() => {
      stop = watch((text) => text.replaceAll("VerasJuris", name), BRAND_KEEP);
    }, 400);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [name]);
  return null;
}

/** Cobrança e termos continuam com o nome de quem presta o serviço. */
const BRAND_KEEP = `${KEEP}, [data-brand="keep"]`;

function watch(run: Run, keep = KEEP): () => void {
  const texts = new Map<Text, { source: string; shown: string }>();
  const attributes = new Map<Element, Map<string, { source: string; shown: string }>>();

  const text = (node: Text) => {
    const before = texts.get(node);
    // O React só reescreve o nó quando o conteúdo muda: aí o valor novo é o original.
    if (before && node.data === before.shown) return;
    if (node.parentElement?.closest(keep)) return;
    const shown = run(node.data);
    if (shown === null || shown === node.data) {
      texts.delete(node);
      return;
    }
    texts.set(node, { source: node.data, shown });
    node.data = shown;
  };
  const attribute = (element: Element, name: string) => {
    const value = element.getAttribute(name);
    const saved = attributes.get(element);
    if (!value || saved?.get(name)?.shown === value) return;
    if (element.closest('[translate="no"]')) return;
    const shown = run(value);
    if (shown === null || shown === value) return;
    const next = saved ?? new Map<string, { source: string; shown: string }>();
    next.set(name, { source: value, shown });
    attributes.set(element, next);
    element.setAttribute(name, shown);
  };
  const tree = (root: Node) => {
    if (root instanceof Text) return text(root);
    if (!(root instanceof Element) || root.closest(keep)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) text(walker.currentNode as Text);
    const selector = ATTRIBUTES.map((name) => `[${name}]`).join(",");
    for (const element of [root, ...root.querySelectorAll(selector)]) {
      for (const name of ATTRIBUTES) if (element.hasAttribute(name)) attribute(element, name);
    }
  };

  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "characterData") text(change.target as Text);
      else if (change.type === "attributes") {
        attribute(change.target as Element, change.attributeName!);
      } else for (const node of change.addedNodes) tree(node);
    }
    // Nós que saíram da tela não precisam ser lembrados.
    if (texts.size > 8_000) {
      for (const node of texts.keys()) if (!node.isConnected) texts.delete(node);
      for (const element of attributes.keys()) if (!element.isConnected) attributes.delete(element);
    }
  });
  tree(document.documentElement);
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRIBUTES,
  });

  const { confirm, alert, prompt } = window;
  const tr = (message?: string) => (message ? (run(message) ?? message) : message);
  window.confirm = (message) => confirm.call(window, tr(message));
  window.alert = (message?: unknown) => alert.call(window, tr(String(message ?? "")));
  window.prompt = (message, initial) => prompt.call(window, tr(message), initial);

  return () => {
    observer.disconnect();
    Object.assign(window, { confirm, alert, prompt });
    for (const [node, { source, shown }] of texts) if (node.data === shown) node.data = source;
    for (const [element, names] of attributes) {
      for (const [name, { source, shown }] of names) {
        if (element.getAttribute(name) === shown) element.setAttribute(name, source);
      }
    }
  };
}
