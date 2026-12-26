import type { StudyFormat } from "@verasjuris/validation";
import { api } from "./integration-hub";

export type StudyItem = {
  id: string;
  slug: string;
  title: string;
  text: string;
  format: StudyFormat | null;
  priceCents: number;
  sku: string;
};
export type Shelf = {
  formats: Array<{
    key: StudyFormat;
    name: string;
    text: string;
    priceCents: number;
    items: StudyItem[];
  }>;
  insights: Array<{ key: string; name: string; total: number; newest: string | null }>;
};
export type Insight = {
  id: string;
  areaKey: string;
  title: string;
  summary: string;
  thesis: string | null;
  court: string;
  rapporteur: string | null;
  decidedOn: string;
  url: string;
};
export type InsightPage = {
  access: { all: boolean; limit: number; chosen: string[] };
  items: Insight[];
  more: boolean;
};
export type MyStudy = {
  owned: string[];
  campus: boolean;
  discountBps: number;
  discountSkus: string[];
};
export type AdminStudyItem = StudyItem & {
  status: string;
  organization: string | null;
  onSale: boolean;
  reviewer: string | null;
};

const org = (id: string, path: string) => `/organizations/${id}${path}`;
export const study = {
  shelf: () => api<Shelf>("/study/shelf"),
  mine: (id: string) => api<MyStudy>(org(id, "/study")),
  join: (id: string, courseId: string) =>
    api<MyStudy>(org(id, `/study/courses/${courseId}/join`), "POST", {}),
  insights: (id: string, query: { area?: string; q?: string; page: number }) => {
    const search = new URLSearchParams({ page: String(query.page) });
    if (query.area) search.set("area", query.area);
    if (query.q) search.set("q", query.q);
    return api<InsightPage>(org(id, `/insights?${search}`));
  },
  chooseAreas: (id: string, areaKeys: string[]) =>
    api<InsightPage["access"]>(org(id, "/insights/areas"), "PUT", { areaKeys }),
  admin: () => api<{ items: AdminStudyItem[] }>("/platform/study"),
  saveSale: (courseId: string, body: Record<string, unknown>) =>
    api<{ items: AdminStudyItem[] }>(`/platform/study/courses/${courseId}`, "PUT", body),
};
