"use client";

import { IconButton } from "@verasjuris/ui";
import { MessageCircleQuestion, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AgentPanel } from "./assistant/agent-panel";
import { PublicChat } from "./assistant/public-chat";
import { useLocale } from "./locale-provider";

/** Na área logada nada flutua: o botão do topo dispara este aviso. */
export const OPEN_AGENT_EVENT = "vj:open-agent";

/** Na área logada abre o agente operacional, em qualquer tela; no site, a conversa grátis. */
export function VerasJurisAssistant() {
  const { t } = useLocale();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_AGENT_EVENT, show);
    return () => window.removeEventListener(OPEN_AGENT_EVENT, show);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (/^\/(app\/|admin\/|)juris-one/.test(pathname)) return null;
  const inside = /^\/(app|admin)\b/.test(pathname);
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
          {inside ? (
            <AgentPanel />
          ) : (
            <PublicChat ideas={["Como funciona o VerasJuris?", "Como encontro um advogado?"]} />
          )}
        </div>
      ) : null}
    </>
  );
}
