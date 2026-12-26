/**
 * Única porta para gastar com IA. Antes da chamada confere tetos em dinheiro (plataforma, usuário e
 * plano) e reserva créditos; depois registra o custo real. Falhou? O crédito volta.
 */
import {
  aiCreditTransactions,
  aiCreditWallets,
  aiRequests,
  aiUsage,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { createHash } from "node:crypto";
import { aiSettingsSchema, type AiKind, type AiSettings } from "@verasjuris/validation";
import { and, count, eq, gte, sql, type SQL } from "drizzle-orm";
import { EntitlementService } from "../finance/entitlement-service.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";
import { lockWallet } from "../store/fulfillment.js";

export type AiUsageReport = {
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  images?: number;
  searches?: number;
  audioSeconds?: number;
};
export type AiReservation = {
  transactionId: string;
  credits: number;
  source: "franchise" | "wallet";
  /** Verdadeiro quando a mesma chave já tinha reservado. */
  repeated: boolean;
};

/** Dia e mês contados no horário de Brasília. */
const periodStart = (unit: "day" | "month", now = new Date()) => {
  const local = new Date(now.getTime() - 3 * 3_600_000);
  return new Date(
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      unit === "day" ? local.getUTCDate() : 1,
      3,
    ),
  );
};

export async function aiSettings(db: AppDatabase): Promise<AiSettings> {
  const parsed = aiSettingsSchema.safeParse((await readSetting(db, "ai"))?.value ?? {});
  return parsed.success ? parsed.data : aiSettingsSchema.parse({});
}

export async function saveAiSettings(db: AppDatabase, value: AiSettings, userId: string) {
  await writeSetting(db, "ai", aiSettingsSchema.parse(value), userId);
}

export function costMicros(settings: AiSettings, usage: AiUsageReport): number {
  // "gpt-4o-mini-2026-07-18" usa o preço de "gpt-4o-mini": vale o nome conhecido mais longo.
  const known = Object.keys(settings.prices)
    .filter((name) => usage.model === name || usage.model.startsWith(`${name}-`))
    .sort((a, b) => b.length - a.length)[0];
  const price = settings.prices[known ?? "*"] ?? { input: 5_000_000, output: 20_000_000 };
  return Math.ceil(
    ((usage.inputTokens ?? 0) * price.input + (usage.outputTokens ?? 0) * price.output) /
      1_000_000 +
      (usage.images ?? 0) * settings.imageMicros +
      (usage.searches ?? 0) * settings.searchMicros +
      ((usage.audioSeconds ?? 0) / 60) * settings.audioMinuteMicros,
  );
}

async function spent(db: AppDatabase, since: Date, filter?: SQL): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${aiUsage.estimatedCostMicros}), 0)` })
    .from(aiUsage)
    .where(and(gte(aiUsage.recordedAt, since), filter));
  return Number(row?.total ?? 0);
}

/** Uso já pago por relatório ou por hora. Conta no gasto da casa, não no limite da pessoa. */
export const PREPAID = "paid.";
const everyday = sql`${aiUsage.feature} not like ${`${PREPAID}%`}`;

const budget = (message: string) => new AppError("AI_BUDGET_EXCEEDED", message);

async function assertCaps(
  db: AppDatabase,
  settings: AiSettings,
  who: { organizationId: string; userId: string },
): Promise<void> {
  if (!settings.enabled) throw budget("A IA está pausada pela administração. Tente mais tarde.");
  const { caps } = settings;
  const [day, month] = [periodStart("day"), periodStart("month")];
  const user = and(eq(aiUsage.userId, who.userId), everyday);
  const [platformDay, platformMonth, userDay, userMonth, publicDay, publicMonth] =
    await Promise.all([
      spent(db, day),
      spent(db, month),
      spent(db, day, user),
      spent(db, month, user),
      publicSpend(db, "day"),
      publicSpend(db, "month"),
    ]);
  if (
    platformDay + publicDay >= caps.platformDayMicros ||
    platformMonth + publicMonth >= caps.platformMonthMicros
  ) {
    throw budget("A IA atingiu o limite de uso da plataforma. Tente mais tarde.");
  }
  if (userDay >= caps.userDayMicros) throw budget("Você atingiu o limite de IA de hoje.");
  if (userMonth >= caps.userMonthMicros) throw budget("Você atingiu o limite de IA deste mês.");
  const paid = await new EntitlementService(db).checkFeature({
    organizationId: who.organizationId,
    featureKey: "ai.credits_monthly",
  });
  if (!paid.allowed) {
    const used = await spent(
      db,
      month,
      and(eq(aiUsage.organizationId, who.organizationId), everyday),
    );
    if (used >= caps.freeMonthMicros) {
      throw budget("O uso gratuito de IA deste mês acabou. Veja os planos em Assinatura.");
    }
  }
}

/** Créditos que o plano dá por mês e quanto já foi usado. */
export async function franchise(db: AppDatabase, organizationId: string) {
  const entitlements = new EntitlementService(db);
  const [monthly, light] = await Promise.all(
    ["ai.credits_monthly", "ai.light_ops_monthly"].map((featureKey) =>
      entitlements.checkFeature({ organizationId, featureKey }),
    ),
  );
  const limit = monthly?.limitValue ?? light?.limitValue ?? 0;
  const [row] = await db
    .select({
      used: sql<string>`coalesce(sum(case when ${aiCreditTransactions.type} = 'consumption' then ${aiCreditTransactions.amountCredits} when ${aiCreditTransactions.type} = 'refund' then -${aiCreditTransactions.amountCredits} else 0 end), 0)`,
    })
    .from(aiCreditTransactions)
    .innerJoin(aiCreditWallets, eq(aiCreditWallets.id, aiCreditTransactions.walletId))
    .where(
      and(
        eq(aiCreditWallets.organizationId, organizationId),
        eq(aiCreditTransactions.sourceType, "franchise"),
        gte(aiCreditTransactions.createdAt, periodStart("month")),
      ),
    );
  return { limit, used: Math.max(0, Number(row?.used ?? 0)) };
}

export async function reserveAi(
  db: AppDatabase,
  input: {
    organizationId: string;
    userId: string;
    kind: AiKind;
    feature: string;
    units?: number;
    idempotencyKey: string;
  },
): Promise<AiReservation> {
  const settings = await aiSettings(db);
  await assertCaps(db, settings, input);
  const credits = settings.credits[input.kind] * Math.max(1, Math.ceil(input.units ?? 1));
  const plan = await franchise(db, input.organizationId);
  return db.transaction(async (tx) => {
    // A trava da carteira impede dois pedidos simultâneos de gastarem o mesmo crédito.
    const wallet = await lockWallet(tx, input.organizationId);
    const existing = await tx.query.aiCreditTransactions.findFirst({
      where: and(
        eq(aiCreditTransactions.walletId, wallet.id),
        eq(aiCreditTransactions.idempotencyKey, input.idempotencyKey),
      ),
    });
    if (existing) {
      return {
        transactionId: existing.id,
        credits: existing.amountCredits,
        source: existing.sourceType === "franchise" ? "franchise" : "wallet",
        repeated: true,
      };
    }
    const fresh = await franchise(tx as unknown as AppDatabase, input.organizationId);
    const fromPlan = Math.max(plan.used, fresh.used) + credits <= plan.limit;
    if (!fromPlan && wallet.balanceCredits < credits) {
      throw new AppError(
        "PLAN_LIMIT_REACHED",
        plan.limit > 0
          ? "Seus créditos de IA deste mês acabaram. Compre créditos ou mude de plano em Assinatura."
          : "Você não tem créditos de IA. Veja as opções em Assinatura.",
        [{ path: "credits", message: `Necessário: ${credits}.` }],
      );
    }
    const balance = fromPlan ? wallet.balanceCredits : wallet.balanceCredits - credits;
    const [row] = await tx
      .insert(aiCreditTransactions)
      .values({
        walletId: wallet.id,
        type: "consumption",
        amountCredits: credits,
        balanceAfterCredits: balance,
        reason: input.feature,
        sourceType: fromPlan ? "franchise" : "wallet",
        featureKey: input.feature,
        idempotencyKey: input.idempotencyKey,
      })
      .returning({ id: aiCreditTransactions.id });
    if (!fromPlan) {
      await tx
        .update(aiCreditWallets)
        .set({ balanceCredits: balance, updatedAt: new Date() })
        .where(eq(aiCreditWallets.id, wallet.id));
    }
    return {
      transactionId: row!.id,
      credits,
      source: fromPlan ? "franchise" : "wallet",
      repeated: false,
    };
  });
}

/** A chamada falhou: devolve o crédito para o mesmo lugar de onde saiu. */
export async function refundAi(
  db: AppDatabase,
  organizationId: string,
  reservation: AiReservation,
): Promise<void> {
  if (reservation.credits === 0) return;
  await db.transaction(async (tx) => {
    const wallet = await lockWallet(tx, organizationId);
    const wasWallet = reservation.source === "wallet";
    const balance = wallet.balanceCredits + (wasWallet ? reservation.credits : 0);
    const [row] = await tx
      .insert(aiCreditTransactions)
      .values({
        walletId: wallet.id,
        type: "refund",
        amountCredits: reservation.credits,
        balanceAfterCredits: balance,
        reason: "Operação não concluída",
        sourceType: reservation.source,
        sourceId: reservation.transactionId,
        idempotencyKey: `refund:${reservation.transactionId}`,
      })
      .onConflictDoNothing()
      .returning({ id: aiCreditTransactions.id });
    if (row && wasWallet) {
      await tx
        .update(aiCreditWallets)
        .set({ balanceCredits: balance, updatedAt: new Date() })
        .where(eq(aiCreditWallets.id, wallet.id));
    }
  });
}

/** Registra o custo de uma chamada feita fora do gateway estruturado. */
export async function recordAiUsage(
  db: AppDatabase,
  input: {
    organizationId: string;
    userId: string;
    feature: string;
    usage: AiUsageReport;
    durationMs: number;
    reservation?: AiReservation;
  },
): Promise<number> {
  const cost = costMicros(await aiSettings(db), input.usage);
  await db.transaction(async (tx) => {
    const [request] = await tx
      .insert(aiRequests)
      .values({
        organizationId: input.organizationId,
        userId: input.userId,
        feature: input.feature,
        provider: "openai",
        status: "succeeded",
        outputDisposition: "assistive",
        finishedAt: new Date(),
        durationMs: input.durationMs,
      })
      .returning({ id: aiRequests.id });
    const { inputTokens = 0, outputTokens = 0 } = input.usage;
    await tx.insert(aiUsage).values({
      aiRequestId: request!.id,
      organizationId: input.organizationId,
      userId: input.userId,
      provider: "openai",
      modelExternalId: input.usage.model,
      feature: input.feature,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      estimatedCostMicros: cost,
      currency: "USD",
      durationMs: input.durationMs,
    });
    if (input.reservation) {
      await tx
        .update(aiCreditTransactions)
        .set({ providerTokens: inputTokens + outputTokens, providerCostMicros: cost })
        .where(eq(aiCreditTransactions.id, input.reservation.transactionId));
    }
  });
  return cost;
}

/** Quantas vezes o usuário usou um recurso hoje, para limites por dia. */
export async function usedToday(db: AppDatabase, userId: string, feature: string) {
  const [row] = await db
    .select({ value: count() })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.userId, userId),
        eq(aiUsage.feature, feature),
        gte(aiUsage.recordedAt, periodStart("day")),
      ),
    );
  return row?.value ?? 0;
}

/* Visitantes sem conta: o gasto é somado por dia e tem teto próprio. */

/** postgres-js devolve a lista; o banco de teste devolve um objeto com ela dentro. */
const rowsOf = <T>(result: unknown): T[] =>
  (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[];

const publicKey = (date: Date) =>
  `ai_public:${new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(0, 10)}`;

async function publicSpend(db: AppDatabase, unit: "day" | "month"): Promise<number> {
  const prefix = unit === "day" ? publicKey(new Date()) : publicKey(new Date()).slice(0, -3);
  const rows = rowsOf<{ total: string }>(
    await db.execute(
      sql`select coalesce(sum((value ->> 'micros')::bigint), 0)::text as total from platform_settings where key like ${`${prefix}%`}`,
    ),
  );
  return Number(rows[0]?.total ?? 0);
}

export async function assertPublicAi(db: AppDatabase): Promise<AiSettings> {
  const settings = await aiSettings(db);
  const [day, platformDay, platformMonth, publicMonth] = await Promise.all([
    publicSpend(db, "day"),
    spent(db, periodStart("day")),
    spent(db, periodStart("month")),
    publicSpend(db, "month"),
  ]);
  if (
    !settings.enabled ||
    day >= settings.caps.publicDayMicros ||
    platformDay + day >= settings.caps.platformDayMicros ||
    platformMonth + publicMonth >= settings.caps.platformMonthMicros
  ) {
    throw budget("A demonstração atingiu o limite de hoje. Crie sua conta grátis para continuar.");
  }
  return settings;
}

/** Conta o uso de hoje por endereço. O IP nunca é guardado, só um resumo que muda a cada dia. */
export async function countPublicUse(
  db: AppDatabase,
  feature: string,
  ip: string,
): Promise<number> {
  const day = publicKey(new Date()).slice("ai_public:".length);
  const digest = createHash("sha256").update(`${day}|${feature}|${ip}`).digest("hex").slice(0, 32);
  const rows = rowsOf<{ uses: number }>(
    await db.execute(sql`
      insert into platform_settings (key, value) values (${`public_use:${day}:${digest}`}, '{"uses":1}')
      on conflict (key) do update set value = jsonb_build_object('uses', (platform_settings.value ->> 'uses')::int + 1)
      returning (value ->> 'uses')::int as uses`),
  );
  return Number(rows[0]?.uses ?? 1);
}

/** Contadores de visitantes com mais de dois dias não servem para nada. */
export async function prunePublicUse(db: AppDatabase): Promise<void> {
  await db.execute(
    sql`delete from platform_settings where key like 'public_use:%' and updated_at < now() - interval '2 days'`,
  );
}

export async function recordPublicAi(db: AppDatabase, usage: AiUsageReport): Promise<void> {
  const cost = costMicros(await aiSettings(db), usage);
  await db.execute(sql`
    insert into platform_settings (key, value) values (${publicKey(new Date())}, jsonb_build_object('micros', ${cost}::bigint, 'calls', 1))
    on conflict (key) do update set updated_at = now(), value = jsonb_build_object(
      'micros', (platform_settings.value ->> 'micros')::bigint + ${cost}::bigint,
      'calls', (platform_settings.value ->> 'calls')::bigint + 1)
  `);
}

/** Painel do Admin: gasto real, por recurso e por organização. */
export async function aiReport(db: AppDatabase) {
  const month = periodStart("month");
  const [settings, day, total, publicDay, publicMonth, features, organizations] = await Promise.all(
    [
      aiSettings(db),
      spent(db, periodStart("day")),
      spent(db, month),
      publicSpend(db, "day"),
      publicSpend(db, "month"),
      db
        .select({
          feature: aiUsage.feature,
          model: aiUsage.modelExternalId,
          calls: count(),
          micros: sql<string>`sum(${aiUsage.estimatedCostMicros})`,
        })
        .from(aiUsage)
        .where(gte(aiUsage.recordedAt, month))
        .groupBy(aiUsage.feature, aiUsage.modelExternalId)
        .orderBy(sql`sum(${aiUsage.estimatedCostMicros}) desc`)
        .limit(30),
      db.execute(sql`
        select o.name, count(*)::int as calls, sum(u.estimated_cost_micros)::text as micros
        from ai_usage u join organizations o on o.id = u.organization_id
        where u.recorded_at >= ${month.toISOString()}::timestamptz
        group by o.name order by sum(u.estimated_cost_micros) desc limit 20`),
    ],
  );
  return {
    settings,
    dayMicros: day + publicDay,
    monthMicros: total + publicMonth,
    publicDayMicros: publicDay,
    features: features.map((item) => ({ ...item, micros: Number(item.micros) })),
    organizations: rowsOf<{ name: string; calls: number; micros: string }>(organizations).map(
      (item) => ({ ...item, micros: Number(item.micros) }),
    ),
  };
}
