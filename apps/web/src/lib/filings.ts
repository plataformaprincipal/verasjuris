import type {
  FilingServiceInput,
  FilingStatus,
  FilingTerms,
  NoticeKind,
  ShareStatus,
} from "@verasjuris/validation";
import type { SHARE_BASES } from "@verasjuris/validation";
import { api, money } from "./integration-hub";

export type FilingService = FilingTerms & {
  key: string;
  number: number;
  groupKey: string;
  name: string;
  freeOfficial: boolean;
  dueDays: number;
  documents: string[];
};
export type FilingCatalog = { items: FilingService[]; urgentBps: number; discountBps: number };
export type FilingSummary = {
  id: string;
  title: string;
  status: FilingStatus;
  serviceKey: string | null;
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type FilingShare = {
  id: string;
  baseCents: number;
  shareBps: number;
  amountCents: number;
  explanation: string;
  documentId: string | null;
  status: ShareStatus;
  clientNote: string | null;
  createdAt: string;
};
export type Filing = FilingSummary & {
  description: string;
  files: Array<{ label: string; documentId: string | null }>;
  terms: (FilingTerms & { discountBps?: number }) | null;
  baseCents: number | null;
  priceCents: number | null;
  officialFeesCents: number | null;
  quoteNote: string | null;
  quoteValidUntil: string | null;
  urgent: boolean;
  dueDays: number;
  freeOfficial: boolean;
  signerName: string | null;
  acceptedAt: string | null;
  protocol: string | null;
  office: string | null;
  events: Array<{
    id: string;
    side: "client" | "staff" | "system";
    kind: string;
    note: string | null;
    documentId: string | null;
    dueOn: string | null;
    createdAt: string;
  }>;
  shares: FilingShare[];
};
export type FilingPayment = { proposalId: string; title: string; amountCents: number };
export type Person = { id: string; name: string };
export type Desk = {
  staff: Person[];
  me: string;
  items: Array<
    FilingSummary & {
      urgent: boolean;
      assigneeUserId: string | null;
      assignee: string | null;
      late: boolean;
      share: ShareStatus | null;
    }
  >;
};
export type DeskFiling = Filing & {
  draft: string | null;
  client: string;
  signerDocument: string | null;
};
export type AdminService = FilingService & { active: boolean; responsibleUserId: string | null };
export type AdminCatalog = { items: AdminService[]; staff: Person[] };

export type Notice = {
  id: string;
  kind: NoticeKind;
  source: string;
  title: string;
  description: string;
  agency: string;
  modality: string;
  state: string | null;
  city: string | null;
  valueCents: number | null;
  closesAt: string;
  url: string;
};
export type NoticePage = {
  open: boolean;
  total: number;
  pageSize: number;
  items: Notice[];
  alerts: Array<{ id: string; terms: string | null; state: string | null }>;
};
export type Auctioneer = {
  name: string;
  registration: string;
  state: string;
  website: string;
  status: "pending" | "approved" | "refused";
};
export type AuctioneerPanel = { person: Auctioneer | null; subscribed: boolean; lots: Notice[] };
export type AdminAuctioneers = {
  items: Array<Auctioneer & { userId: string }>;
  sync: { finishedAt: string | null; error?: string } | null;
};

const org = (id: string, path = "") => `/organizations/${id}/filings${path}`;
const desk = (path = "") => `/platform/filings${path}`;

export const filings = {
  catalog: () => api<FilingCatalog>("/filings/catalog"),
  list: (o: string) => api<{ items: FilingSummary[] }>(org(o)),
  get: (o: string, id: string) => api<Filing>(org(o, `/${id}`)),
  create: (o: string, body: unknown) => api<Filing>(org(o), "POST", body),
  accept: (o: string, id: string, body: unknown) =>
    api<Filing>(org(o, `/${id}/accept`), "POST", body),
  cancel: (o: string, id: string) => api<Filing>(org(o, `/${id}/cancel`), "POST", {}),
  pay: (o: string, id: string, shareId?: string) =>
    api<FilingPayment>(
      org(o, shareId ? `/${id}/shares/${shareId}/payment` : `/${id}/payment`),
      "POST",
      {},
    ),
  attach: (o: string, id: string, body: { label: string; documentId: string }) =>
    api<Filing>(org(o, `/${id}/documents`), "POST", body),
  sendDocuments: (o: string, id: string) =>
    api<Filing>(org(o, `/${id}/documents/send`), "POST", {}),
  note: (o: string, id: string, text: string) =>
    api<Filing>(org(o, `/${id}/notes`), "POST", { text }),
  answer: (o: string, id: string, shareId: string, body: unknown) =>
    api<Filing>(org(o, `/${id}/shares/${shareId}/answer`), "POST", body),
  fileUrl: (o: string, id: string, documentId: string) =>
    `/api/v1${org(o, `/${id}/documents/${documentId}`)}`,
  mandateUrl: (o: string, id: string) => `/api/v1${org(o, `/${id}/mandate`)}`,

  notices: (o: string, query: Record<string, string>) =>
    api<NoticePage>(`/organizations/${o}/notices?${new URLSearchParams(query)}`),
  addAlert: (o: string, body: unknown) =>
    api<{ created: true }>(`/organizations/${o}/notices/alerts`, "POST", body),
  removeAlert: (o: string, id: string) =>
    api<{ deleted: true }>(`/organizations/${o}/notices/alerts/${id}`, "DELETE"),
  auctioneer: (o: string) => api<AuctioneerPanel>(`/organizations/${o}/auctioneer`),
  saveAuctioneer: (o: string, body: unknown) =>
    api<AuctioneerPanel>(`/organizations/${o}/auctioneer`, "PUT", body),
  addLot: (o: string, body: unknown) =>
    api<AuctioneerPanel>(`/organizations/${o}/auctioneer/lots`, "POST", body),
  removeLot: (o: string, id: string) =>
    api<AuctioneerPanel>(`/organizations/${o}/auctioneer/lots/${id}`, "DELETE"),
};

export const filingDesk = {
  queue: () => api<Desk>(desk()),
  open: (id: string) => api<DeskFiling>(desk(`/${id}`)),
  /** Toda ação devolve a fila ou o pedido já atualizados. */
  assign: (id: string, userId: string) => api<Desk>(desk(`/${id}/assign`), "POST", { userId }),
  act: (id: string, path: string, body: unknown = {}, method: "POST" | "PUT" = "POST") =>
    api<DeskFiling>(desk(`/${id}/${path}`), method, body),
  upload: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api<{ documentId: string }>(desk(`/${id}/files`), "POST", form);
  },
  fileUrl: (id: string, documentId: string) => `/api/v1${desk(`/${id}/documents/${documentId}`)}`,
  draftUrl: (id: string) => `/api/v1${desk(`/${id}/draft`)}`,
  catalog: () => api<AdminCatalog>(desk("/catalog")),
  save: (key: string | null, body: FilingServiceInput) =>
    api<AdminCatalog>(desk(key ? `/catalog/${key}` : "/catalog"), key ? "PUT" : "POST", body),
  auctioneers: () => api<AdminAuctioneers>("/platform/auctioneers"),
  decide: (userId: string, approve: boolean) =>
    api<AdminAuctioneers>(`/platform/auctioneers/${userId}/decide`, "POST", { approve }),
};

const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR")}%`;

/** Preço em uma frase, igual em todas as telas. */
export function priceText(terms: FilingTerms): string {
  if (terms.shareBase === "property") {
    const limits = [
      terms.minCents ? `mínimo ${money(terms.minCents)}` : "",
      terms.capCents ? `máximo ${money(terms.capCents)}` : "",
    ].filter(Boolean);
    return `${percent(terms.shareBps)} do valor do imóvel${limits.length ? `, ${limits.join(", ")}` : ""}`;
  }
  if (terms.fixedCents === null) return "Sob orçamento";
  const share =
    terms.shareBase === "none" || terms.shareBps === 0
      ? ""
      : `${percent(terms.shareBps)} ${SHARE_PHRASE[terms.shareBase]}`;
  if (terms.fixedCents === 0) return share || "Sem custo inicial";
  return share ? `${money(terms.fixedCents)} + ${share}` : money(terms.fixedCents);
}
const SHARE_PHRASE = {
  gain: "do que você ganhar",
  auction: "do valor arrematado",
  tender: "do que o órgão pagar em 12 meses",
  sale: "do valor da venda",
} as const satisfies Partial<Record<keyof typeof SHARE_BASES, string>>;

export const filingTone = (status: FilingStatus): "success" | "warning" | "neutral" =>
  status === "done"
    ? "success"
    : ["quoted", "awaiting_payment", "documents", "requirement"].includes(status)
      ? "warning"
      : "neutral";
