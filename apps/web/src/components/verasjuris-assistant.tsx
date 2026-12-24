"use client";

import { IconButton } from "@verasjuris/ui";
import { MessageCircleQuestion, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicChat } from "./assistant/public-chat";
import { useLocale } from "./locale-provider";

/** Botão de ajuda: na área logada leva ao Juris One completo; no site abre a conversa grátis. */
export function VerasJurisAssistant() {
  const { t } = useLocale();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (/^\/(app\/|)juris-one/.test(pathname) || pathname.startsWith("/admin")) return null;
  if (pathname.startsWith("/app")) {
    return (
      <a className="vj-fab vj-fab-assistant" href="/app/juris-one" aria-label={t("assistant.open")}>
        <MessageCircleQuestion size={22} aria-hidden="true" />
      </a>
    );
  }
  return (
    <>
      <button
        type="button"
        className="vj-fab vj-fab-assistant"
        aria-label={t("assistant.open")}
        aria-expanded={open}
        aria-controls="vj-assistant-panel"
        onClick={() => setOpen((value) => !value)}
      >
        <MessageCircleQuestion size={22} aria-hidden="true" />
      </button>
      {open ? (
        <div
          id="vj-assistant-panel"
          className="vj-assistant-panel"
          role="dialog"
          aria-label="Juris One"
        >
          <div className="vj-a11y-panel-header">
            <h2 className="vj-section-title">Juris One</h2>
            <IconButton label={t("common.close")} onClick={() => setOpen(false)}>
              <X size={20} aria-hidden="true" />
            </IconButton>
          </div>
          <PublicChat ideas={["Como funciona o VerasJuris?", "Como encontro um advogado?"]} />
        </div>
      ) : null}
    </>
  );
}
