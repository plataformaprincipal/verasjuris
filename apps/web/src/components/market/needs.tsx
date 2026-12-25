import { NEEDS } from "@verasjuris/validation";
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

/** Central de necessidades: a pessoa escolhe o problema, não um profissional. */
export function Needs({ base }: { base: string }) {
  return (
    <ul className="vj-bento vj-bento-tight">
      {NEEDS.map((need, index) => {
        const Icon = ICONS[need.key] ?? CircleHelp;
        return (
          <li key={need.key} className={index === 0 ? "vj-tile vj-tile-wide" : "vj-tile"}>
            <a className="vj-tile-link" href={`${base}${need.key}`}>
              <Icon size={22} aria-hidden="true" />
              <strong>{need.name}</strong>
              <span>{need.text}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
