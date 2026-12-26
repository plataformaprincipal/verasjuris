"use client";

import { NEEDS } from "@verasjuris/validation";
import { Input } from "@verasjuris/ui";
import {
  Briefcase,
  Building2,
  CircleHelp,
  FileText,
  Gavel,
  HeartPulse,
  House,
  Landmark,
  Receipt,
  Scale,
  ShieldAlert,
  ShoppingBag,
  Umbrella,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

const ICONS: Record<string, LucideIcon> = {
  previdencia: Umbrella,
  trabalho: Briefcase,
  consumidor: ShoppingBag,
  familia: Users,
  imoveis: House,
  banco: Landmark,
  impostos: Receipt,
  orgaos: FileText,
  empresa: Building2,
  acidentes: ShieldAlert,
  criminal: Gavel,
  saude: HeartPulse,
  direitos: Scale,
  outros: CircleHelp,
};

const bare = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Central de necessidades: a pessoa escolhe o problema, não um profissional. */
export function Needs({ base }: { base: string }) {
  const [q, setQ] = useState("");
  const words = bare(q).split(/\s+/).filter(Boolean);
  const found = NEEDS.filter((need) => {
    const text = bare(`${need.name} ${need.text} ${need.actions.map((a) => a.label).join(" ")}`);
    return words.every((word) => text.includes(word));
  });
  // Sem assunto igual, sobra o pedido livre: ninguém fica sem caminho.
  const shown = found.length ? found : NEEDS.filter((need) => need.key === "outros");
  return (
    <div className="vj-stack">
      <label className="vj-stack vj-form-narrow" htmlFor="needs-q">
        O que você procura?
        <Input
          id="needs-q"
          type="search"
          placeholder="Ex.: aposentadoria, contrato, multa"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <ul className="vj-bento vj-bento-tight">
        {shown.map((need, index) => {
          const Icon = ICONS[need.key] ?? CircleHelp;
          return (
            <li key={need.key} className={index === 0 && !q ? "vj-tile vj-tile-wide" : "vj-tile"}>
              <a className="vj-tile-link" href={`${base}${need.key}`}>
                <Icon size={22} aria-hidden="true" />
                <strong>{need.name}</strong>
                <span>{need.text}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
