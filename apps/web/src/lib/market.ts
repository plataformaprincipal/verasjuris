import type { OrderActionInput } from "@verasjuris/validation";
import { api } from "./integration-hub";
import type { Media } from "./media";

export type Quote = {
  id: string;
  protocol: string;
  /** Área do direito, quando o pedido vai a um advogado. */
  area: string | null;
  /** Situação do encaminhamento interno. */
  routing: string | null;
  title: string;
  description: string;
  city: string | null;
  state: string | null;
  budgetCents: number | null;
  status: string;
  direct: boolean;
  createdAt: string;
};
export type MyQuote = Quote & {
  proposals: Array<{
    id: string;
    professionalUserId: string;
    professional: string;
    registration: string | null;
    amountCents: number;
    message: string | null;
    deliverBy: string | null;
    status: string;
  }>;
};
export type Opportunity = Quote & {
  category: string;
  mine: { amountCents: number; message: string | null; status: string } | null;
};
export type OrderRow = {
  id: string;
  title: string;
  role: "client" | "partner";
  with: string;
  status: string;
  financialStatus: string | null;
  amountCents: number;
  createdAt: string;
};
export type Order = {
  /** Já foi pago (mesmo que depois devolvido). */
  paid: boolean;
  id: string;
  role: "client" | "partner";
  title: string;
  description: string;
  status: string;
  financialStatus: string;
  amountCents: number;
  message: string | null;
  deliverBy: string | null;
  client: string;
  partner: string;
  partnerUserId: string;
  createdAt: string;
  payment: {
    status: string;
    method: string;
    pixCode: string | null;
    pixImage: string | null;
    invoiceUrl: string | null;
  } | null;
  deliveries: Array<{
    id: string;
    description: string;
    attachments: Media[];
    status: string;
    revisionNotes: string | null;
    deliveredAt: string;
  }>;
  disputes: Array<{
    id: string;
    description: string;
    status: string;
    resolution: string | null;
    mine: boolean;
    createdAt: string;
  }>;
  events: Array<{
    id: string;
    label: string;
    reason: string | null;
    amountCents: number | null;
    createdAt: string;
  }>;
  review: { rating: number; comment: string | null } | null;
  earning: {
    grossCents: number;
    feeCents: number;
    commissionCents: number;
    netCents: number;
    status: string;
  } | null;
  can: Record<"pay" | "deliver" | "accept" | "revise" | "cancel" | "dispute" | "review", boolean>;
  policy: string;
};
export type PartnerMoney = {
  heldCents: number;
  availableCents: number;
  disputedCents: number;
  paidCents: number;
  items: Array<{
    id: string;
    engagementId: string;
    title: string;
    grossCents: number;
    feeCents: number;
    commissionCents: number;
    refundedCents: number;
    netCents: number;
    status: string;
    createdAt: string;
  }>;
  payouts: Array<{
    id: string;
    amountCents: number;
    reference: string | null;
    receiptMediaId: string | null;
    paidAt: string;
  }>;
  account: { holderName: string; pixKeyType: string; lastDigits: string } | null;
};
export type Category = {
  id: string;
  name: string;
  description: string | null;
  parentId?: string | null;
  regulated: boolean;
  questions: string[];
};
export type DeskPartner = {
  kind: "legal" | "service";
  name: string;
  profession: string;
  registration: string | null;
  presentation: string;
  categoryIds: string[];
  /** Áreas do direito em que o advogado atua. */
  areaKeys: string[];
  states: string[];
  remote: boolean;
  available: boolean;
  capacity: number;
  status: "pending" | "approved" | "rejected" | "suspended";
  reviewNotes: string | null;
};
export type Desk = {
  partner: DeskPartner | null;
  lawyerApproved: boolean;
  legalOpen: boolean;
  offers: Array<{
    id: string;
    title: string;
    category: string;
    area: string | null;
    description: string;
    city: string | null;
    state: string | null;
    expiresAt: string;
  }>;
  record: { received: number; accepted: number; late: number };
};

const root = "/marketplace";
export const market = {
  categories: () => api<{ items: Category[]; legalOpen: boolean }>(`${root}/public/categories`),
  desk: () => api<Desk>(`${root}/desk`),
  saveDesk: (body: Record<string, unknown>) => api<Desk>(`${root}/desk`, "PUT", body),
  answerOffer: (id: string, accept: boolean, reason = "") =>
    api<Desk>(
      `${root}/desk/offers/${id}/${accept ? "accept" : "decline"}`,
      "POST",
      accept ? {} : { reason },
    ),
  quotes: () => api<{ items: MyQuote[] }>(`${root}/quotes`),
  requestQuote: (org: string, body: Record<string, unknown>) =>
    api<{ items: MyQuote[] }>(`${root}/quotes?organizationId=${org}`, "POST", body),
  cancelQuote: (id: string) => api<{ items: MyQuote[] }>(`${root}/quotes/${id}/cancel`, "POST", {}),
  opportunities: () => api<{ items: Opportunity[] }>(`${root}/opportunities`),
  sendQuote: (id: string, body: Record<string, unknown>) =>
    api<{ items: Opportunity[] }>(`${root}/quotes/${id}/proposals`, "POST", body),
  accept: (proposalId: string) => api<Order>(`${root}/proposals/${proposalId}/accept`, "POST", {}),
  orders: () => api<{ items: OrderRow[] }>(`${root}/orders`),
  order: (id: string) => api<Order>(`${root}/orders/${id}`),
  pay: (id: string, body: Record<string, unknown>) =>
    api<Order>(`${root}/orders/${id}/pay`, "POST", body),
  act: (id: string, body: OrderActionInput) =>
    api<Order>(`${root}/orders/${id}/actions`, "POST", body),
  money: () => api<PartnerMoney>("/partner/money"),
  saveAccount: (body: Record<string, unknown>) =>
    api<PartnerMoney>("/partner/money/account", "PUT", body),
};

export const STATES =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
