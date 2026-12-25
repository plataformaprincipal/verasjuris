"use client";

import { Button } from "@verasjuris/ui";
import type { SiteSettings } from "@verasjuris/validation";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { isTracked } from "../lib/tracked-paths";

type Ids = SiteSettings["tracking"];
type SiteInfo = { social: SiteSettings["social"] | null; tracking: Ids | null };
const Context = createContext<SiteInfo>({ social: null, tracking: null });
const KEY = "vj_medicao";
const REVIEW = "vj:rever-cookies";
const any = (ids: Ids | null) => Boolean(ids && Object.values(ids).some(Boolean));

export function SiteProvider({ social, tracking, children }: SiteInfo & { children: ReactNode }) {
  return (
    <Context.Provider value={{ social, tracking }}>
      {children}
      {tracking && any(tracking) ? <Consent ids={tracking} /> : null}
    </Context.Provider>
  );
}

type Global = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  fbq?: ((...args: unknown[]) => void) & Record<string, unknown>;
  _fbq?: unknown;
  ttq?: unknown[] & Record<string, unknown>;
  TiktokAnalyticsObject?: string;
  _linkedin_data_partner_ids?: string[];
};

const script = (src: string) => {
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = src;
  document.head.append(tag);
};

function start(ids: Ids) {
  const w = window as Global;
  const google = [ids.ga4, ids.googleAds].filter(Boolean);
  if (google.length) {
    const layer: unknown[] = w.dataLayer ?? [];
    w.dataLayer = layer;
    // O gtag do Google exige o objeto arguments, não uma lista.
    w.gtag = function gtag() {
      // biome-ignore lint/complexity/noArguments: formato exigido pelo script oficial.
      layer.push(arguments);
    };
    w.gtag("js", new Date());
    for (const id of google) w.gtag("config", id);
    script(`https://www.googletagmanager.com/gtag/js?id=${google[0]}`);
  }
  if (ids.meta && !w.fbq) {
    const queue: unknown[] = [];
    const fbq = Object.assign(
      (...args: unknown[]) => {
        const real = fbq.callMethod as ((...a: unknown[]) => void) | undefined;
        if (real) real.apply(fbq, args);
        else queue.push(args);
      },
      { queue, loaded: true, version: "2.0" } as Record<string, unknown>,
    );
    fbq.push = fbq;
    w.fbq = fbq;
    w._fbq = fbq;
    // Sem coleta automática de botões e campos: só a visita da página.
    fbq("set", "autoConfig", false, ids.meta);
    fbq("init", ids.meta);
    script("https://connect.facebook.net/en_US/fbevents.js");
  }
  if (ids.tiktok && !w.ttq) {
    const ttq = [] as unknown as unknown[] & Record<string, unknown>;
    for (const method of ["page", "track", "identify", "instances", "enableCookie", "ready"]) {
      ttq[method] = (...args: unknown[]) => void ttq.push([method, ...args]);
    }
    w.TiktokAnalyticsObject = "ttq";
    w.ttq = ttq;
    ttq._i = { [ids.tiktok]: [] };
    ttq._t = { [ids.tiktok]: Date.now() };
    ttq._o = { [ids.tiktok]: {} };
    script(`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${ids.tiktok}&lib=ttq`);
  }
  if (ids.linkedin) {
    w._linkedin_data_partner_ids = [ids.linkedin];
    script("https://snap.licdn.com/li.lms-analytics/insight.min.js");
  }
}

function pageView() {
  const w = window as Global;
  w.fbq?.("track", "PageView");
  (w.ttq?.page as (() => void) | undefined)?.();
}

/** Alguém foi para o cadastro: o único resultado enviado, sem dado da pessoa. */
function signupStarted() {
  const w = window as Global;
  w.gtag?.("event", "generate_lead", { method: "cadastro" });
  w.fbq?.("track", "Lead");
  (w.ttq?.track as ((name: string) => void) | undefined)?.("ClickButton");
}

function Consent({ ids }: { ids: Ids }) {
  const pathname = usePathname();
  const tracked = isTracked(pathname);
  const [choice, setChoice] = useState<"yes" | "no" | "ask" | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      saved = null;
    }
    setChoice(saved === "yes" || saved === "no" ? saved : "ask");
    const review = () => setChoice("ask");
    window.addEventListener(REVIEW, review);
    return () => window.removeEventListener(REVIEW, review);
  }, []);

  useEffect(() => {
    if (choice !== "yes" || !tracked || running) return;
    start(ids);
    setRunning(true);
  }, [choice, tracked, running, ids]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: cada endereço novo é uma visita.
  useEffect(() => {
    if (!running) return;
    // Os códigos continuariam vivos na área logada: recarregar os descarta.
    if (tracked) pageView();
    else window.location.reload();
  }, [running, pathname]);

  useEffect(() => {
    if (!running) return;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement;
      if (!link || link.origin !== window.location.origin || link.target === "_blank") return;
      if (isTracked(link.pathname)) return;
      if (link.pathname.startsWith("/cadastro")) signupStarted();
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      window.location.assign(link.href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [running]);

  function decide(next: "yes" | "no") {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Sem armazenamento, a escolha vale só para esta visita.
    }
    setChoice(next);
    if (next === "no" && running) window.location.reload();
  }

  if (!tracked || choice !== "ask") return null;
  return (
    <section className="vj-consent" aria-label="Cookies de medição">
      <p>
        Podemos usar cookies para medir visitas e anúncios? Eles só rodam nas páginas abertas do
        site, nunca na sua conta. <a href="/politicas/cookies">Política de Cookies</a>
      </p>
      <div className="vj-form-actions">
        <Button variant="secondary" onClick={() => decide("yes")}>
          Aceitar
        </Button>
        <Button variant="secondary" onClick={() => decide("no")}>
          Recusar
        </Button>
      </div>
    </section>
  );
}

const NETWORKS = [
  ["instagram", "Instagram"],
  ["linkedin", "LinkedIn"],
  ["facebook", "Facebook"],
  ["youtube", "YouTube"],
  ["tiktok", "TikTok"],
] as const;

/** Redes da empresa e o caminho para mudar de ideia sobre os cookies. */
export function SiteFooterLinks() {
  const { social, tracking } = useContext(Context);
  const links = NETWORKS.filter(([key]) => social?.[key]);
  if (!links.length && !any(tracking)) return null;
  return (
    <div className="vj-inline-actions">
      {links.map(([key, label]) => (
        <a key={key} href={social![key]} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ))}
      {any(tracking) ? (
        <button
          type="button"
          className="vj-link-button"
          onClick={() => {
            if (isTracked(window.location.pathname)) window.dispatchEvent(new Event(REVIEW));
            else {
              try {
                localStorage.removeItem(KEY);
              } catch {
                // Sem armazenamento não há escolha guardada.
              }
              window.location.assign("/");
            }
          }}
        >
          Escolher cookies
        </button>
      ) : null}
    </div>
  );
}
