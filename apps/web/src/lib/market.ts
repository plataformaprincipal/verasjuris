import type { OrderActionInput } from "@verasjuris/validation";
import { api } from "./integration-hub";
import type { Media } from "./media";

export type CatalogItem = {
  id: string;
  title: string;
  description: string | null;
  kind: "service" | "product";
  deliveryMode: string;
  pricingModel: string;
  priceHidden: boolean;
  basePriceCents: number | null;
  minPriceCents: number | null;
  city: string | null;
  state: string | null;
  imageMediaId: string | null;
  sponsored: boolean;
  category: { id: string; name: string };
  professional: {
    professionalName: string | null;
    oabUf: string | null;
    oabVerificationStatus: string | null;
    averageRating: number | null;
    reviewCount: number;
  };
};
export type Offer = {
  id: string;
  title: string;
  description: string | null;
  kind: "service" | "product";
  deliveryMode: string;
  city: string | null;
  state: string | null;
  estimatedDuration: string | null;
  imageMediaId: string | null;
  priceHidden: boolean;
  pricingModel: string;
  priceCents: number | null;
  canBuyNow: boolean;
  category: { id: string; name: string; regulated: boolean };
  professional: {
    userId: string;
    name: string | null;
    headline: string | null;
    description: string | null;
    oab: string | null;
    verified: boolean;
  };
  reviews: Array<{
    id: string;
    rating: number;
    comment: string | null;
    author: string;
    createdAt: string;
  }>;
  averageRating: number | null;
  favorite: boolean;
  policy: string;
};
export type Quote = {
  id: string;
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
export type SellerService = {
  id: string;
  categoryId: string;
  title: string;
  description: string | null;
  kind: string;
  deliveryMode: string;
  pricingModel: string;
  basePriceCents: number | null;
  estimatedDuration: string | null;
  city: string | null;
  state: string | null;
  imageMediaId: string | null;
  hasFile: boolean;
  active: boolean;
  hiddenReason: string | null;
  sponsored: boolean;
};
export type Seller = {
  status: string;
  verified: boolean;
  pro: boolean;
  sponsoredSlots: number;
  headline: string;
  description: string;
  services: SellerService[];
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
export type CartView = {
  cart: { totalCents: number; checkoutReady: boolean };
  items: Array<{
    id: string;
    quantity: number;
    lineTotalCents: number | null;
    service: { id: string; title: string } | null;
  }>;
};
export type Category = { id: string; name: string; parentId?: string | null; regulated?: boolean };

const root = "/marketplace";
export const market = {
  categories: () => api<{ items: Category[] }>(`${root}/public/categories`),
  search: (query: URLSearchParams, signedIn: boolean) =>
    api<{ items: CatalogItem[]; total: number }>(
      `${root}/${signedIn ? "" : "public/"}catalog?${query}`,
    ),
  offer: (id: string) => api<Offer>(`${root}/offers/${id}`),
  favorite: (id: string, on: boolean) =>
    api<{ favorite: boolean }>(`${root}/favorites/${id}`, on ? "PUT" : "DELETE"),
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
  seller: () => api<Seller>(`${root}/seller`),
  sponsor: (id: string, on: boolean) =>
    api<Seller>(`${root}/seller/sponsored/${id}`, "PUT", { on }),
  performance: () =>
    api<{
      days: number;
      items: Array<{ id: string; title: string; views: number; favorites: number; quotes: number }>;
    }>(`${root}/seller/performance`),
  saveSeller: (body: Record<string, unknown>) => api<Seller>(`${root}/seller`, "PUT", body),
  saveService: (org: string, body: Record<string, unknown>, id?: string) =>
    api<{ service: { id: string } }>(
      `/organizations/${org}${root}/services${id ? `/${id}` : ""}`,
      id ? "PATCH" : "POST",
      body,
    ),
  money: () => api<PartnerMoney>("/partner/money"),
  saveAccount: (body: Record<string, unknown>) =>
    api<PartnerMoney>("/partner/money/account", "PUT", body),
  cart: (org: string) => api<CartView>(`/organizations/${org}${root}/cart`),
  addToCart: (org: string, id: string) =>
    api<CartView>(`/organizations/${org}${root}/cart/items`, "POST", {
      professionalServiceId: id,
      quantity: 1,
    }),
  dropFromCart: (org: string, itemId: string) =>
    api(`/organizations/${org}${root}/cart/items/${itemId}`, "DELETE"),
  checkout: (org: string, body: Record<string, unknown>) =>
    api<{ items: Array<{ engagementId: string | null; status: string; errorMessage?: string }> }>(
      `/organizations/${org}${root}/cart/checkout`,
      "POST",
      body,
    ),
};

export const DELIVERY: Record<string, string> = {
  remote: "On-line",
  in_person: "Presencial",
  hybrid: "On-line e presencial",
  other: "A combinar",
};
export const STATES =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
