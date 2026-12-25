import { AppError } from "@verasjuris/types";
import {
  AsaasClient,
  asaasValueToCents,
  centsToAsaasValue,
  type AsaasClientOptions,
  type AsaasEnvironment,
  type AsaasPayment,
} from "./asaas-client.js";

export type StorePaymentMethod = "pix" | "credit_card" | "boleto";

export type StoreCharge = {
  paymentId: string;
  installmentId: string | null;
  invoiceUrl: string | null;
  status: string;
  pixCode: string | null;
  pixImage: string | null;
};

export type AsaasDiagnosticCheck = {
  key: string;
  label: string;
  ok: boolean;
  /** O que fazer quando falha, em linguagem simples. */
  detail: string;
};

export type AsaasDiagnostic = {
  checkedAt: string;
  environment: AsaasEnvironment;
  ok: boolean;
  checks: AsaasDiagnosticCheck[];
};

const BILLING_TYPE = { pix: "PIX", credit_card: "CREDIT_CARD", boleto: "BOLETO" } as const;

export const ASAAS_WEBHOOK_EVENTS = [
  "PAYMENT_CREATED",
  "PAYMENT_UPDATED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "PAYMENT_OVERDUE",
  "PAYMENT_DELETED",
  "PAYMENT_REFUNDED",
  "PAYMENT_PARTIALLY_REFUNDED",
  "PAYMENT_REFUND_DENIED",
  "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
  "PAYMENT_REPROVED_BY_RISK_ANALYSIS",
  "PAYMENT_CHARGEBACK_REQUESTED",
  "PAYMENT_CHARGEBACK_DISPUTE",
  "PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
] as const;

type AsaasList<T> = { data?: T[]; totalCount?: number };
type AsaasWebhook = {
  id: string;
  url?: string;
  enabled?: boolean;
  interrupted?: boolean;
  events?: string[];
};

/** Chave de produção começa com $aact_prod_ e a de teste com $aact_hmlg_. */
export function asaasKeyEnvironment(apiKey: string): AsaasEnvironment | null {
  if (apiKey.startsWith("$aact_prod_")) return "production";
  if (apiKey.startsWith("$aact_hmlg_")) return "sandbox";
  return null;
}

/**
 * Cobranças da própria plataforma: planos, créditos e serviços do marketplace.
 * O cartão é digitado só na página do Asaas; aqui nunca passam número nem código.
 */
export class AsaasCommerce {
  readonly environment: AsaasEnvironment;
  private readonly client: AsaasClient;
  private readonly keyEnvironment: AsaasEnvironment | null;
  private readonly wait: (ms: number) => Promise<void>;

  constructor(options: AsaasClientOptions & { wait?: (ms: number) => Promise<void> }) {
    this.client = new AsaasClient(options);
    this.environment = this.client.environment;
    this.keyEnvironment = asaasKeyEnvironment(options.apiKey.trim());
    this.wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** O documento identifica o cliente: e-mail pode ser compartilhado e levaria à pessoa errada. */
  async ensureCustomer(input: {
    name: string;
    email: string;
    cpfCnpj: string;
    reference: string;
  }): Promise<string> {
    const found = await this.client.listCustomers({ cpfCnpj: input.cpfCnpj, limit: 1 });
    const existing = found.data?.[0]?.id;
    if (existing) return existing;
    const created = await this.client.createCustomer({
      name: input.name,
      email: input.email,
      cpfCnpj: input.cpfCnpj,
      externalReference: input.reference,
    });
    return created.id;
  }

  async charge(input: {
    customerId: string;
    method: StorePaymentMethod;
    amountCents: number;
    installments: number;
    dueDate: string;
    description: string;
    reference: string;
  }): Promise<StoreCharge> {
    const parcelled = input.method === "credit_card" && input.installments > 1;
    const payment = await this.client.createPayment({
      customer: input.customerId,
      billingType: BILLING_TYPE[input.method],
      ...(parcelled
        ? {
            installmentCount: input.installments,
            totalValue: centsToAsaasValue(input.amountCents),
          }
        : { value: centsToAsaasValue(input.amountCents) }),
      dueDate: input.dueDate,
      description: input.description.slice(0, 500),
      externalReference: input.reference,
    });
    return this.view(payment, input.method);
  }

  /** Cria a assinatura e devolve a primeira cobrança, que é a que libera o acesso. */
  async subscribe(input: {
    customerId: string;
    method: StorePaymentMethod;
    amountCents: number;
    interval: "monthly" | "quarterly" | "yearly";
    nextDueDate: string;
    description: string;
    reference: string;
  }): Promise<{ subscriptionId: string; charge: StoreCharge | null }> {
    const subscription = await this.client.createSubscription({
      customer: input.customerId,
      billingType: BILLING_TYPE[input.method],
      value: centsToAsaasValue(input.amountCents),
      nextDueDate: input.nextDueDate,
      cycle: ({ monthly: "MONTHLY", quarterly: "QUARTERLY", yearly: "YEARLY" } as const)[
        input.interval
      ],
      description: input.description.slice(0, 500),
      externalReference: input.reference,
    });
    return {
      subscriptionId: subscription.id,
      charge: await this.firstCharge(subscription.id, input.method),
    };
  }

  /** O Asaas gera a cobrança logo depois de criar a assinatura; às vezes leva alguns segundos. */
  async firstCharge(
    subscriptionId: string,
    method: StorePaymentMethod,
  ): Promise<StoreCharge | null> {
    for (const pause of [0, 700, 1_500]) {
      if (pause) await this.wait(pause);
      const { data } = await this.client.request<AsaasList<AsaasPayment>>(
        "GET",
        `/subscriptions/${encodeURIComponent(subscriptionId)}/payments`,
      );
      const oldest = [...(data ?? [])].sort((a, b) =>
        (a.dueDate ?? "").localeCompare(b.dueDate ?? ""),
      )[0];
      if (oldest) return this.view(oldest, method);
    }
    return null;
  }

  async moveNextDueDate(subscriptionId: string, nextDueDate: string): Promise<void> {
    await this.client.updateSubscription(subscriptionId, {
      nextDueDate,
      updatePendingPayments: true,
    });
  }

  /** Encerra a recorrência e remove cobranças em aberto. Já encerrada conta como sucesso. */
  async cancelSubscription(subscriptionId: string): Promise<void> {
    try {
      await this.client.deleteSubscription(subscriptionId);
    } catch (error) {
      const current = await this.client.getSubscription(subscriptionId).catch(() => null);
      const gone = !current || (current as { deleted?: boolean }).deleted === true;
      if (!gone) throw error;
    }
  }

  async cancelCharge(paymentId: string): Promise<void> {
    await this.client.deletePayment(paymentId);
  }

  async refund(input: {
    paymentId: string;
    installmentId: string | null;
    amountCents?: number;
  }): Promise<{ done: boolean }> {
    if (input.installmentId) {
      await this.client.request(
        "POST",
        `/installments/${encodeURIComponent(input.installmentId)}/refund`,
        {},
      );
      return { done: false };
    }
    const payment = await this.client.refundPayment(input.paymentId, {
      ...(input.amountCents ? { value: centsToAsaasValue(input.amountCents) } : {}),
      description: "Reembolso VerasJuris",
    });
    return { done: payment.status === "REFUNDED" };
  }

  async payment(paymentId: string) {
    const payment = await this.client.getPayment(paymentId);
    return {
      status: payment.status ?? "",
      amountCents: asaasValueToCents(payment.value),
      netCents: asaasValueToCents(payment.netValue),
    };
  }

  /** Só leitura: confere chave, ambiente, cadastro, Pix e avisos. Não cria cobrança. */
  async diagnose(webhookUrl: string): Promise<AsaasDiagnostic> {
    const checks: AsaasDiagnosticCheck[] = [];
    const add = (key: string, label: string, ok: boolean, detail: string) =>
      checks.push({ key, label, ok, detail });
    const read = async <T>(path: string) => {
      try {
        return { data: await this.client.request<T>("GET", path), error: null };
      } catch (error) {
        return {
          data: null,
          error: error instanceof AppError ? error.message : "O Asaas não respondeu.",
        };
      }
    };

    add(
      "environment",
      "Ambiente",
      this.keyEnvironment === null || this.keyEnvironment === this.environment,
      this.keyEnvironment && this.keyEnvironment !== this.environment
        ? `A chave é de ${this.keyEnvironment === "production" ? "produção" : "teste"}, mas o sistema está em ${this.environment === "production" ? "produção" : "teste"}. Troque ASAAS_API_KEY ou ASAAS_ENVIRONMENT na Vercel.`
        : this.environment === "production"
          ? "Produção: cobranças reais."
          : "Teste: nenhuma cobrança é real.",
    );

    const status = await read<Record<string, string>>("/myAccount/status");
    add(
      "credentials",
      "Chave de acesso",
      status.data !== null,
      status.error
        ? `${status.error} Gere uma nova chave no Asaas, em Integrações, e troque ASAAS_API_KEY na Vercel.`
        : "O Asaas aceitou a chave.",
    );
    if (status.data) {
      const approved = status.data.general === "APPROVED";
      add(
        "account",
        "Conta aprovada",
        approved,
        approved
          ? "Cadastro aprovado para receber."
          : `Cadastro em ${status.data.general ?? "análise"}. Conclua dados e documentos no Asaas.`,
      );
      const bank = status.data.bankAccountInfo;
      add(
        "bank",
        "Conta bancária",
        // Com o cadastro geral aprovado, o dinheiro das vendas cai no saldo do Asaas. Outro banco só
        // é preciso para sacar.
        bank !== "REJECTED" && (approved || bank !== "PENDING"),
        bank === "REJECTED"
          ? "O Asaas recusou a conta bancária. Corrija os dados no painel dele."
          : bank === "PENDING"
            ? approved
              ? "As vendas caem no saldo do Asaas. Cadastre outro banco lá só se quiser sacar para ele."
              : "Falta informar a conta bancária no Asaas."
            : "Conta bancária informada.",
      );
      const pix = await read<AsaasList<unknown>>("/pix/addressKeys?status=ACTIVE&limit=1");
      const hasPix = (pix.data?.totalCount ?? pix.data?.data?.length ?? 0) > 0;
      add(
        "pix",
        "Chave Pix",
        hasPix,
        hasPix
          ? "Chave Pix ativa."
          : (pix.error ?? "Crie uma chave Pix no Asaas. Sem ela, o QR Code não é gerado."),
      );
      const hooks = await read<AsaasList<AsaasWebhook>>("/webhooks?limit=10");
      const hook = hooks.data?.data?.find((item) => item.url === webhookUrl);
      const ready = Boolean(hook?.enabled && !hook.interrupted);
      add(
        "webhook",
        "Aviso automático de pagamento",
        ready,
        ready
          ? "O Asaas avisa o VerasJuris a cada pagamento."
          : hook
            ? "O aviso existe, mas está parado. Toque em Ligar avisos."
            : (hooks.error ?? "O aviso ainda não foi criado. Toque em Ligar avisos."),
      );
    }
    return {
      checkedAt: new Date().toISOString(),
      environment: this.environment,
      ok: checks.every((item) => item.ok),
      checks,
    };
  }

  /** Cria ou religa o aviso automático desta plataforma. Não mexe nos avisos de outros sistemas. */
  async ensureWebhook(input: { url: string; email: string }): Promise<void> {
    if (!this.client.webhookToken) {
      throw new AppError("CONFLICT", "Falta ASAAS_WEBHOOK_TOKEN na Vercel, com 32 letras ou mais.");
    }
    const body = {
      name: "VerasJuris",
      url: input.url,
      email: input.email,
      enabled: true,
      interrupted: false,
      apiVersion: 3,
      authToken: this.client.webhookToken,
      sendType: "SEQUENTIALLY",
      events: [...ASAAS_WEBHOOK_EVENTS],
    };
    const { data } = await this.client.request<AsaasList<AsaasWebhook>>(
      "GET",
      "/webhooks?limit=10",
    );
    const current = data?.find((item) => item.url === input.url);
    if (current) {
      await this.client.request("PUT", `/webhooks/${encodeURIComponent(current.id)}`, body);
    } else {
      await this.client.request("POST", "/webhooks", body);
    }
  }

  private async view(payment: AsaasPayment, method: StorePaymentMethod): Promise<StoreCharge> {
    const qr =
      method === "pix" ? await this.client.getPixQrCode(payment.id).catch(() => null) : null;
    return {
      paymentId: payment.id,
      installmentId: (payment as { installment?: string | null }).installment ?? null,
      invoiceUrl: payment.invoiceUrl ?? null,
      status: payment.status ?? "PENDING",
      pixCode: qr?.payload ?? null,
      pixImage: qr?.encodedImage ?? null,
    };
  }
}
