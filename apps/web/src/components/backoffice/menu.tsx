"use client";

import {
  Activity,
  Banknote,
  Briefcase,
  Building2,
  Calculator,
  CalendarDays,
  CreditCard,
  FileSignature,
  Folder,
  Globe,
  Handshake,
  Headphones,
  Heart,
  ListChecks,
  Megaphone,
  Palette,
  Plug,
  Rocket,
  ScrollText,
  Server,
  Shield,
  Sparkles,
  Store,
  Tags,
  Target,
  TrendingUp,
  Users,
  UsersRound,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { createContext, useContext } from "react";
import type { Area, Menu } from "../../lib/backoffice";

export const ICONS: Record<string, LucideIcon> = {
  activity: Activity,
  banknote: Banknote,
  briefcase: Briefcase,
  building: Building2,
  calculator: Calculator,
  calendar: CalendarDays,
  card: CreditCard,
  checks: ListChecks,
  folder: Folder,
  globe: Globe,
  handshake: Handshake,
  headphones: Headphones,
  heart: Heart,
  megaphone: Megaphone,
  palette: Palette,
  plug: Plug,
  rocket: Rocket,
  scroll: ScrollText,
  server: Server,
  shield: Shield,
  signature: FileSignature,
  sparkles: Sparkles,
  store: Store,
  tags: Tags,
  target: Target,
  team: UsersRound,
  trending: TrendingUp,
  users: Users,
  workflow: Workflow,
};
export const ICON_NAMES: Record<string, string> = {
  folder: "Pasta",
  megaphone: "Megafone",
  calculator: "Calculadora",
  rocket: "Foguete",
  briefcase: "Maleta",
  server: "Servidor",
  workflow: "Fluxo",
  handshake: "Aperto de mão",
  trending: "Gráfico",
  palette: "Paleta",
  target: "Alvo",
  users: "Pessoas",
  shield: "Escudo",
  calendar: "Calendário",
  heart: "Coração",
};

export const areaHref = (area: Area) => area.href ?? `/admin/areas/${area.key}`;

export const MenuContext = createContext<{
  menu: Menu | null;
  setMenu: (menu: Menu) => void;
}>({ menu: null, setMenu: () => undefined });
export const useMenu = () => useContext(MenuContext);
