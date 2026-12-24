"use client";

import { Globe } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  LOCALE_META,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  browserPreferredLocale,
  interpolate,
  resolveLocale,
  translate,
  type Locale,
} from "../lib/i18n";
import { isApiFailure, updateAccountLocale } from "../lib/platform";

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale, options?: { persist?: boolean }) => Promise<void>;
  t: (key: string, fallback?: string, params?: Record<string, string | number>) => string;
  labels: typeof LOCALE_LABELS;
  supported: readonly Locale[];
};

const LOCALE_NAMES: Record<Locale, string> = {
  "pt-BR": "Português",
  "en-US": "English",
  "es-ES": "Español",
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

function readStoredLocale(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredLocale(locale: Locale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // private mode / blocked storage
  }
}

function applyDocumentLocale(locale: Locale): void {
  document.documentElement.lang = locale;
  document.documentElement.dir = LOCALE_META[locale].dir;
}

export function LocaleProvider({
  children,
  userLocale,
  orgLocale,
  persist = true,
}: {
  children: ReactNode;
  userLocale?: string | null;
  orgLocale?: string | null;
  persist?: boolean;
}) {
  // Primeiro render idêntico no servidor e no cliente (sem localStorage/navigator)
  // para evitar mismatch de hidratação; preferências do browser entram no effect.
  const [locale, setLocaleState] = useState<Locale>(() =>
    resolveLocale({
      userLocale,
      orgLocale,
      storedLocale: null,
      browserLocale: null,
    }),
  );

  useEffect(() => {
    setLocaleState(
      resolveLocale({
        userLocale,
        orgLocale,
        storedLocale: readStoredLocale(),
        browserLocale: browserPreferredLocale(),
      }),
    );
  }, [userLocale, orgLocale]);

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const setLocale = useCallback(
    async (next: Locale, options?: { persist?: boolean }) => {
      setLocaleState(next);
      applyDocumentLocale(next);
      writeStoredLocale(next);
      const shouldPersist = options?.persist ?? persist;
      if (!shouldPersist) return;
      try {
        const profileRes = await fetch("/api/v1/account/profile", { cache: "no-store" });
        if (!profileRes.ok) return;
        const body = (await profileRes.json()) as {
          profile: { displayName: string; locale: string; timeZone: string };
        };
        const updated = await updateAccountLocale({
          displayName: body.profile.displayName,
          locale: next,
          timeZone: body.profile.timeZone || "America/Sao_Paulo",
        });
        if (isApiFailure(updated)) {
          // Preferência local permanece mesmo se a API ainda não existir.
        }
      } catch {
        // offline / anonymous
      }
    },
    [persist],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, fallback, params) => interpolate(translate(locale, key, fallback), params),
      labels: LOCALE_LABELS,
      supported: SUPPORTED_LOCALES,
    }),
    [locale, setLocale],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    return {
      locale: DEFAULT_LOCALE,
      setLocale: async () => undefined,
      t: (key, fallback, params) => interpolate(translate(DEFAULT_LOCALE, key, fallback), params),
      labels: LOCALE_LABELS,
      supported: SUPPORTED_LOCALES,
    };
  }
  return ctx;
}

/** Um único seletor para o site inteiro: cabeçalho, rodapé, conta e página de idiomas. */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, supported } = useLocale();
  return (
    <label className={`vj-language ${className ?? ""}`.trim()} translate="no">
      <Globe size={18} aria-hidden="true" />
      <span className="vj-visually-hidden">Idioma, language, idioma</span>
      <select value={locale} onChange={(event) => void setLocale(event.target.value as Locale)}>
        {supported.map((code) => (
          <option key={code} value={code} lang={code}>
            {LOCALE_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  );
}
