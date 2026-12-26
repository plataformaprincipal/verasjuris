import type { CommercialSettings } from "@verasjuris/validation";
import { api } from "./integration-hub";

export type StoreLimit = { key: string; type: string; value: number | null };
export type StoreProduct = {
  sku: string;
  name: string;
  description: string;
  type: string;
  target: string | null;
  monthlyCents: number | null;
  yearlyCents: number | null;
  oneTimeCents: number | null;
  credits: number | null;
  proposal: boolean;
  limits: StoreLimit[];
  free: boolean;
  available: boolean;
  canBuy: boolean;
};
export type PublicStore = {
  open: boolean;
  refundPolicy: string;
  withdrawalDays: number;
  maxInstallments: number;
  minInstallmentCents: number;
  boletoEnabled: boolean;
  products: StoreProduct[];
};
export type StoreOrder = {
  id: string;
  title: string;
  status: string;
  totalCents: number;
  paymentMethod: string | null;
  renewal: boolean;
  createdAt: string;
  paidAt: string | null;
  refundedAt: string | null;
  pixCode: string | null;
  pixImage: string | null;
  invoiceUrl: string | null;
  canWithdraw: boolean;
};
export type StoreSubscription = {
  id: string;
  sku: string;
  name: string;
  type: string;
  quantity: number;
  interval: string;
  amountCents: number;
  paymentMethod: string;
  status: string;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};
export type Proposal = {
  id: string;
  sku: string;
  name: string;
  status: string;
  need: string;
  amountCents: number | null;
  interval: string | null;
  limits: Record<string, number>;
  conditions: string | null;
  validUntil: string | null;
  createdAt: string;
};
export type AdminProposal = Proposal & {
  organizationId: string;
  organization: string;
  email: string | null;
};
export const PROPOSAL_STATUS: Record<
  string,
  { tone: "success" | "warning" | "info" | "neutral"; text: string }
> = {
  requested: { tone: "warning", text: "Aguardando proposta" },
  sent: { tone: "info", text: "Proposta enviada" },
  accepted: { tone: "success", text: "Contratada" },
  declined: { tone: "neutral", text: "Encerrada" },
  cancelled: { tone: "neutral", text: "Cancelada" },
  expired: { tone: "neutral", text: "Vencida" },
};
export type MyStore = PublicStore & {
  proposals: Proposal[];
  payer: { name: string; documentLast4: string | null };
  subscriptions: StoreSubscription[];
  usage: Array<{ key: string; label: string; used: number; limit: number | null }>;
  creditBalance: number;
  orders: StoreOrder[];
};

export const ORDER_STATUS: Record<
  string,
  { tone: "success" | "warning" | "error" | "neutral"; text: string }
> = {
  pending_payment: { tone: "warning", text: "Aguardando pagamento" },
  paid: { tone: "success", text: "Pago" },
  refunded: { tone: "neutral", text: "Devolvido" },
  disputed: { tone: "error", text: "Contestado" },
  failed: { tone: "error", text: "Não concluído" },
  cancelled: { tone: "neutral", text: "Cancelado" },
};
export const METHOD_LABEL: Record<string, string> = {
  pix: "Pix",
  credit_card: "Cartão",
  boleto: "Boleto",
};

const gigabytes = (value: number) =>
  value >= 1024 ? `${(value / 1024).toLocaleString("pt-BR")} TB` : `${value} GB`;

/** Benefícios em frases curtas, tirados dos limites que o sistema aplica de verdade. */
export function limitText({ key, value }: StoreLimit): string | null {
  if (value === null) return null;
  const n = value.toLocaleString("pt-BR");
  switch (key) {
    case "seats":
      return value === 1 ? "1 usuário" : `${n} usuários`;
    case "clients.active":
      return `${n} clientes ativos`;
    case "matters.active":
      return `${n} casos`;
    case "processes.active":
      return `${n} processos`;
    case "processes.monitored":
      return `${n} monitoramentos`;
    case "storage.gb":
      return `${gigabytes(value)} de documentos`;
    case "ai.credits_monthly":
    case "ai.light_ops_monthly":
      return `${n} créditos de IA por mês`;
    case "api.calls_monthly":
      return `${n} consultas por mês`;
    case "api.rate_minute":
      return `Até ${n} consultas por minuto`;
    case "api.webhooks":
      return "Avisos automáticos para o seu sistema";
    case "support.response_minutes":
      return `Primeira resposta em urgência em até ${n} minutos`;
    case "service.sessions":
      return value === 1 ? "1 encontro on-line" : `${n} encontros on-line`;
    case "insights.areas":
      return "Você escolhe a área";
    case "insights.all":
      return "Entendimentos de todas as áreas";
    case "study.all":
      return "Trilhas à venda, sem pagar de novo";
    case "notices.auctions":
      return "Leilões do país inteiro, com alerta por e-mail";
    case "notices.tenders":
      return "Licitações abertas, com alerta por e-mail";
    case "auctioneer.publish":
      return "Seus lotes no Shopping de leilões";
    case "gestao.juris":
      return "Radar de jurisprudência e fluxogramas";
    case "module.AI_PECAS":
      return "Mais de 570 peças, com roteiro que você muda";
    case "listen.minutes":
      return `${n} minutos por mês`;
    case "listen.once":
      return "Um encontro de até 3 horas";
    case "strategic.monthly":
      return `${n} análises por mês em qualquer ferramenta`;
    case "strategic.twin":
      return `${n} processos acompanhados`;
    case "judge.petition":
      return "Uma petição em PDF e Word";
    case "judge.report":
      return "Um relatório em PDF e Word";
    case "module.AI_ESTUDOS":
      return "Tutor com simulados";
    default:
      return key.startsWith("strategic.") ? "Uma análise em PDF, Word, Excel e CSV" : null;
  }
}

const base = (orgId: string, path = "") => `/organizations/${orgId}/store${path}`;
export const store = {
  catalog: () => api<PublicStore>("/store"),
  mine: (orgId: string) => api<MyStore>(base(orgId)),
  buy: (orgId: string, body: unknown) => api<StoreOrder>(base(orgId, "/orders"), "POST", body),
  order: (orgId: string, id: string) => api<StoreOrder>(base(orgId, `/orders/${id}`)),
  requestProposal: (orgId: string, sku: string, need: string) =>
    api<{ items: Proposal[] }>(base(orgId, "/proposals"), "POST", { sku, need }),
  cancelProposal: (orgId: string, id: string) =>
    api<{ items: Proposal[] }>(base(orgId, `/proposals/${id}/cancel`), "POST", {}),
  withdraw: (orgId: string, id: string) =>
    api<MyStore>(base(orgId, `/orders/${id}/withdraw`), "POST", {}),
  cancel: (orgId: string, id: string) =>
    api<MyStore>(base(orgId, `/subscriptions/${id}/cancel`), "POST", {}),
};

export type FinanceOverview = {
  sales: {
    configured: boolean;
    ready: boolean;
    approved: boolean;
    open: boolean;
    webhookUrl: string;
    diagnostic: {
      checkedAt: string;
      environment: string;
      ok: boolean;
      checks: Array<{ key: string; label: string; ok: boolean; detail: string }>;
    } | null;
  };
  settings: CommercialSettings;
  month: {
    grossCents: number;
    feesCents: number;
    refundedCents: number;
    netCents: number;
    payments: number;
  };
  recurringCents: number;
  activeSubscriptions: number;
  pendingOrders: number;
  openDisputes: number;
  failedEvents: number;
};
export type AdminOrder = {
  id: string;
  createdAt: string;
  paidAt: string | null;
  organization: string;
  email: string;
  title: string;
  status: string;
  method: string | null;
  totalCents: number;
  netCents: number | null;
  refundedCents: number;
  externalId: string | null;
  receiptUrl: string | null;
  renewal: boolean;
};
export type AdminProduct = {
  sku: string;
  name: string;
  type: string;
  description: string;
  active: boolean;
  status: string | null;
  proposal: boolean;
  monthlyCents: number | null;
  yearlyCents: number | null;
  oneTimeCents: number | null;
  creditsGranted: number | null;
  limits: Record<string, number>;
  pixNetCents: number | null;
  cardNetCents: number | null;
};

const admin = "/platform/finance";
export const financeAdmin = {
  overview: () => api<FinanceOverview>(admin),
  check: (connectWebhook: boolean) =>
    api<FinanceOverview>(`${admin}/check`, "POST", { connectWebhook }),
  sales: (open: boolean) => api<FinanceOverview>(`${admin}/sales`, "POST", { open, confirm: true }),
  settings: (body: CommercialSettings) => api<FinanceOverview>(`${admin}/settings`, "PUT", body),
  reconcile: () =>
    api<{ recovered: number; overview: FinanceOverview }>(`${admin}/reconcile`, "POST", {}),
  orders: (status: string) =>
    api<{ items: AdminOrder[] }>(`${admin}/orders${status ? `?status=${status}` : ""}`),
  refund: (id: string, body: { amountCents?: number; reason: string }) =>
    api<{ items: AdminOrder[] }>(`${admin}/orders/${id}/refund`, "POST", {
      ...body,
      confirm: true,
    }),
  proposals: () => api<{ items: AdminProposal[] }>(`${admin}/proposals`),
  sendProposal: (id: string, body: unknown) =>
    api<{ items: AdminProposal[] }>(`${admin}/proposals/${id}/send`, "POST", body),
  declineProposal: (id: string) =>
    api<{ items: AdminProposal[] }>(`${admin}/proposals/${id}/decline`, "POST", {}),
  products: () => api<{ items: AdminProduct[] }>(`${admin}/products`),
  saveProduct: (sku: string, body: unknown) =>
    api<{ items: AdminProduct[] }>(`${admin}/products/${sku}`, "PUT", body),
};
