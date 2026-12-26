import type { PersonaModules, WidgetKey } from "@verasjuris/validation";
import type { Area } from "./backoffice";
import { api } from "./integration-hub";

export type WidgetItem = { title: string; detail: string | null; at: string | null; href: string };
export type Widget = {
  key: WidgetKey;
  wide: boolean;
  failed: boolean;
  data: {
    total: number | null;
    items: WidgetItem[];
    href: string;
    amountCents?: number;
  } | null;
};
export type Home = {
  persona: string | null;
  custom: boolean;
  available: WidgetKey[];
  widgets: Widget[];
};
export type SpaceMenu = {
  areas: Area[];
  canManage: boolean;
  templates: Array<{
    key: string;
    name: string;
    description: string;
    icon: string;
    lists: string[];
    recommended: boolean;
    added: boolean;
  }>;
};
export type StudyCard = {
  id: string;
  deck: string;
  front: string;
  back: string;
  dueOn: string;
  intervalDays: number;
  reviews: number;
  lapses: number;
};
export type Study = {
  decks: Array<{ name: string; total: number; due: number; learned: number }>;
  due: StudyCard[];
  cards: StudyCard[];
};
export type Hit = { kind: string; title: string; detail: string | null; href: string };

const org = (id: string) => `/organizations/${id}`;
export const workspace = {
  home: (id: string) => api<Home>(`${org(id)}/home`),
  saveHome: (id: string, widgets: Array<{ key: WidgetKey; wide: boolean }>) =>
    api<Home>(`${org(id)}/home`, "PUT", { widgets }),
  resetHome: (id: string) => api<Home>(`${org(id)}/home`, "DELETE"),
  search: (id: string, q: string) =>
    api<{ items: Hit[] }>(`${org(id)}/search?q=${encodeURIComponent(q)}`),
  spaces: (id: string) => api<SpaceMenu>(`${org(id)}/spaces`),
  addSpace: (id: string, body: Record<string, unknown>) =>
    api<SpaceMenu & { key: string }>(`${org(id)}/spaces`, "POST", body),
  study: () => api<Study>("/study/cards"),
  addCards: (id: string, cards: Array<{ deck: string; front: string; back: string }>) =>
    api<Study>(`${org(id)}/study/cards`, "POST", { cards }),
  review: (id: string, grade: string) => api<Study>(`/study/cards/${id}/review`, "POST", { grade }),
  deleteCard: (id: string) => api<Study>(`/study/cards/${id}`, "DELETE"),
  createEnvironment: (persona: string, name: string) =>
    api<{ organization: { id: string } }>("/me/environments", "POST", { persona, name }),
  modules: () => api<PersonaModules>("/me/modules"),
  saveModules: (body: PersonaModules) =>
    api<PersonaModules>("/platform/persona-modules", "PUT", body),
};
