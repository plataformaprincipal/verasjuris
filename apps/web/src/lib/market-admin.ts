import { api } from "./integration-hub";

export type MarketAdmin = {
  sellers: { active: number; pending: number };
  orders: Array<{
    id: string;
    client: string;
    partner: string;
    amountCents: number;
    status: string;
    financialStatus: string;
    reason: string | null;
    createdAt: string;
  }>;
  disputes: Array<{
    id: string;
    engagementId: string;
    openedBy: string;
    description: string;
    status: string;
    resolution: string | null;
    createdAt: string;
  }>;
  services: Array<{
    id: string;
    title: string;
    description: string | null;
    kind: string;
    category: string;
    partner: string;
    active: boolean;
    hiddenReason: string | null;
  }>;
  categories: Array<{
    id: string;
    name: string;
    description: string | null;
    parentId: string | null;
    regulated: boolean;
    active: boolean;
  }>;
};
export type AdminMoney = {
  totals: Record<
    | "grossCents"
    | "feeCents"
    | "commissionCents"
    | "refundedCents"
    | "heldCents"
    | "availableCents"
    | "disputedCents"
    | "paidCents",
    number
  >;
  partners: Array<{
    partnerUserId: string;
    name: string;
    heldCents: number;
    availableCents: number;
    disputedCents: number;
    paidCents: number;
    account: { holderName: string; pixKeyType: string; lastDigits: string } | null;
  }>;
  items: Array<{
    id: string;
    partnerUserId: string;
    engagementId: string;
    title: string;
    netCents: number;
    status: string;
  }>;
  payouts: Array<{
    id: string;
    partner: string;
    amountCents: number;
    reference: string | null;
    receiptMediaId: string | null;
    paidAt: string;
  }>;
};
export type Coupon = {
  id: string;
  code: string;
  percent: number | null;
  amountCents: number | null;
  minCents: number;
  maxUses: number | null;
  usedCount: number;
  validUntil: string | null;
  active: boolean;
};

const root = "/platform/marketplace";
export const marketAdmin = {
  all: () => api<MarketAdmin>(root),
  hide: (id: string, reason: string | null) =>
    api<MarketAdmin>(`${root}/services/${id}/visibility`, "POST", { reason }),
  category: (id: string | null, body: Record<string, unknown>) =>
    api<MarketAdmin>(`${root}/categories${id ? `/${id}` : ""}`, id ? "PUT" : "POST", body),
  decide: (id: string, body: Record<string, unknown>) =>
    api<MarketAdmin>(`${root}/disputes/${id}/decide`, "POST", body),
  refund: (id: string, body: Record<string, unknown>) =>
    api<MarketAdmin>(`${root}/orders/${id}/refund`, "POST", body),
  coupons: () => api<{ items: Coupon[] }>(`${root}/coupons`),
  addCoupon: (body: Record<string, unknown>) =>
    api<{ items: Coupon[] }>(`${root}/coupons`, "POST", body),
  toggleCoupon: (id: string, active: boolean) =>
    api<{ items: Coupon[] }>(`${root}/coupons/${id}`, "PATCH", { active }),
  money: () => api<AdminMoney>(`${root}/money`),
  reveal: (id: string) =>
    api<{ holderName: string; pixKeyType: string; pixKey: string }>(
      `${root}/money/accounts/${id}/reveal`,
      "POST",
      {},
    ),
  payout: (body: Record<string, unknown>) => api<AdminMoney>(`${root}/money/payouts`, "POST", body),
};
