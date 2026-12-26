"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import {
  A11Y_CHANGE_EVENT,
  loadLocalAccessibility,
  updateAccessibilityPreferences,
} from "../lib/accessibility";

/** Claro ou escuro num toque. Usa a mesma preferência do painel de acessibilidade. */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(loadLocalAccessibility().colorTheme === "dark");
    read();
    window.addEventListener(A11Y_CHANGE_EVENT, read);
    return () => window.removeEventListener(A11Y_CHANGE_EVENT, read);
  }, []);
  return (
    <button
      type="button"
      className="vj-top-link vj-theme-toggle"
      aria-label={dark ? "Usar modo claro" : "Usar modo escuro"}
      onClick={() => {
        const { underlineLinks, highlightInteractive, letterSpacing } = loadLocalAccessibility();
        void updateAccessibilityPreferences({
          underlineLinks,
          highlightInteractive,
          letterSpacing,
          colorTheme: dark ? "light" : "dark",
        });
      }}
    >
      {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
    </button>
  );
}
