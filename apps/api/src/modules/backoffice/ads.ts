/** Números por campanha e por dia, no mesmo formato para todas as plataformas. */
import type { backofficeMetrics } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import type { HubContext } from "../integration-hub/context.js";
import { googleToken, sendJson, type Json } from "./http.js";

export type MetricRow = Omit<typeof backofficeMetrics.$inferInsert, "connectionId">;
export type Settings = Record<string, string>;
type Fetcher = (ctx: HubContext, s: Settings, from: string, to: string) => Promise<MetricRow[]>;

const PAGES = 40;
const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100) || 0;
const whole = (value: unknown) => Math.round(Number(value ?? 0)) || 0;
const digits = (value: string | undefined, name: string) => {
  const id = (value ?? "").replace(/^act_/, "").replace(/[\s-]/g, "");
  if (!/^\d{3,20}$/.test(id)) {
    throw new AppError("VALIDATION_ERROR", `O número da conta do ${name} deve ter só números.`);
  }
  return id;
};
const versionOf = (s: Settings, pattern: RegExp) => {
  if (!pattern.test(s.version ?? "")) {
    throw new AppError("VALIDATION_ERROR", "A versão da API está em um formato inválido.");
  }
  return s.version!;
};

/** Resultados que o Meta já soma sozinho; os detalhados repetiriam os mesmos eventos. */
const META_RESULTS = new Set(["lead", "complete_registration", "purchase"]);
const metaBase = (s: Settings) => `https://graph.facebook.com/${versionOf(s, /^v\d{2}\.\d$/)}`;

const meta: Fetcher = async (ctx, s, from, to) => {
  const headers = { authorization: `Bearer ${s.token}` };
  const query = new URLSearchParams({
    level: "campaign",
    time_increment: "1",
    time_range: JSON.stringify({ since: from, until: to }),
    fields:
      "campaign_id,campaign_name,account_currency,spend,impressions,clicks,actions,action_values",
    limit: "500",
  });
  const rows: MetricRow[] = [];
  let after = "";
  for (let page = 0; page < PAGES; page += 1) {
    const url = `${metaBase(s)}/act_${digits(s.accountId, "Meta")}/insights?${query}${after ? `&after=${encodeURIComponent(after)}` : ""}`;
    const body = await sendJson(ctx, "Meta", url, { headers }, [s.token!]);
    for (const item of body.data ?? []) {
      const actions = ((item.actions ?? []) as Json[]).filter((a) =>
        META_RESULTS.has(a.action_type),
      );
      rows.push({
        day: item.date_start,
        campaignId: String(item.campaign_id),
        campaignName: String(item.campaign_name),
        currency: item.account_currency ?? "BRL",
        spendCents: cents(item.spend),
        impressions: whole(item.impressions),
        clicks: whole(item.clicks),
        conversions: actions.reduce((sum, a) => sum + Number(a.value ?? 0), 0),
        valueCents: cents(
          ((item.action_values ?? []) as Json[]).find((a) => a.action_type === "purchase")?.value,
        ),
      });
    }
    after = body.paging?.next ? String(body.paging.cursors?.after ?? "") : "";
    if (!after) break;
  }
  return rows;
};

const google: Fetcher = async (ctx, s, from, to) => {
  const token = await googleToken(
    ctx,
    s.serviceAccount!,
    "https://www.googleapis.com/auth/adwords",
  );
  const batches: Json[] = await sendJson(
    ctx,
    "Google Ads",
    `https://googleads.googleapis.com/${versionOf(s, /^v\d{2}$/)}/customers/${digits(s.accountId, "Google Ads")}/googleAds:searchStream`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(s.managerId ? { "login-customer-id": digits(s.managerId, "Google Ads") } : {}),
        ...(s.developerToken ? { "developer-token": s.developerToken } : {}),
      },
      body: JSON.stringify({
        query: `SELECT campaign.id, campaign.name, customer.currency_code, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}'`,
      }),
      timeoutMs: 60_000,
    },
    [token, s.developerToken ?? ""],
  );
  return (Array.isArray(batches) ? batches : [batches])
    .flatMap((batch) => (batch.results ?? []) as Json[])
    .map((item) => ({
      day: item.segments.date,
      campaignId: String(item.campaign.id),
      campaignName: String(item.campaign.name),
      currency: item.customer?.currencyCode ?? "BRL",
      spendCents: Math.round(Number(item.metrics?.costMicros ?? 0) / 10_000),
      impressions: whole(item.metrics?.impressions),
      clicks: whole(item.metrics?.clicks),
      conversions: Number(item.metrics?.conversions ?? 0),
      valueCents: cents(item.metrics?.conversionsValue),
    }));
};

const tiktok: Fetcher = async (ctx, s, from, to) => {
  const rows: MetricRow[] = [];
  for (let page = 1; page <= PAGES; page += 1) {
    const query = new URLSearchParams({
      advertiser_id: digits(s.accountId, "TikTok"),
      report_type: "BASIC",
      data_level: "AUCTION_CAMPAIGN",
      dimensions: JSON.stringify(["campaign_id", "stat_time_day"]),
      metrics: JSON.stringify([
        "campaign_name",
        "currency",
        "spend",
        "impressions",
        "clicks",
        "conversion",
      ]),
      start_date: from,
      end_date: to,
      page: String(page),
      page_size: "1000",
    });
    const body = await sendJson(
      ctx,
      "TikTok",
      `https://business-api.tiktok.com/open_api/${versionOf(s, /^v\d\.\d$/)}/report/integrated/get/?${query}`,
      { headers: { "access-token": s.token! } },
      [s.token!],
    );
    // O TikTok responde 200 também quando recusa.
    if (body.code !== 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        `TikTok recusou a consulta. Resposta: ${String(body.message ?? body.code)
          .replaceAll(s.token!, "***")
          .slice(0, 200)}`,
      );
    }
    for (const { dimensions, metrics } of (body.data?.list ?? []) as Json[]) {
      rows.push({
        day: String(dimensions.stat_time_day).slice(0, 10),
        campaignId: String(dimensions.campaign_id),
        campaignName: String(metrics.campaign_name ?? dimensions.campaign_id),
        currency: metrics.currency ?? "BRL",
        spendCents: cents(metrics.spend),
        impressions: whole(metrics.impressions),
        clicks: whole(metrics.clicks),
        conversions: Number(metrics.conversion ?? 0),
      });
    }
    if (page >= Number(body.data?.page_info?.total_page ?? 1)) break;
  }
  return rows;
};

const linkedin: Fetcher = async (ctx, s, from, to) => {
  const id = digits(s.accountId, "LinkedIn");
  const call = {
    headers: {
      authorization: `Bearer ${s.token}`,
      "linkedin-version": versionOf(s, /^20\d{4}$/),
      "x-restli-protocol-version": "2.0.0",
    },
  };
  const get = (path: string) =>
    sendJson(ctx, "LinkedIn", `https://api.linkedin.com/rest/${path}`, call, [s.token!]);
  const account = await get(`adAccounts/${id}`);
  const names = new Map<string, string>();
  let token = "";
  for (let page = 0; page < PAGES; page += 1) {
    const body = await get(
      `adAccounts/${id}/adCampaigns?q=search&pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`,
    );
    for (const item of body.elements ?? []) names.set(String(item.id), String(item.name));
    token = String(body.metadata?.nextPageToken ?? "");
    if (!token) break;
  }
  const at = (day: string) => {
    const [year, month, date] = day.split("-").map(Number);
    return `(year:${year},month:${month},day:${date})`;
  };
  const report = await get(
    `adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY&dateRange=(start:${at(from)},end:${at(to)})&accounts=List(urn%3Ali%3AsponsoredAccount%3A${id})&fields=dateRange,pivotValues,impressions,clicks,costInLocalCurrency,externalWebsiteConversions,conversionValueInLocalCurrency`,
  );
  return ((report.elements ?? []) as Json[]).map((item) => {
    const campaign = String(item.pivotValues?.[0] ?? "")
      .split(":")
      .at(-1)!;
    const { year, month, day } = item.dateRange.start;
    return {
      day: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      campaignId: campaign,
      campaignName: names.get(campaign) ?? campaign,
      currency: account.currency ?? "BRL",
      spendCents: cents(item.costInLocalCurrency),
      impressions: whole(item.impressions),
      clicks: whole(item.clicks),
      conversions: Number(item.externalWebsiteConversions ?? 0),
      valueCents: cents(item.conversionValueInLocalCurrency),
    };
  });
};

const analytics: Fetcher = async (ctx, s, from, to) => {
  const token = await googleToken(
    ctx,
    s.serviceAccount!,
    "https://www.googleapis.com/auth/analytics.readonly",
  );
  const rows: MetricRow[] = [];
  for (let page = 0; page < PAGES; page += 1) {
    const body = await sendJson(
      ctx,
      "Google Analytics",
      `https://analyticsdata.googleapis.com/v1beta/properties/${digits(s.accountId, "Google Analytics")}:runReport`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          dateRanges: [{ startDate: from, endDate: to }],
          dimensions: [{ name: "date" }, { name: "sessionCampaignName" }],
          metrics: [{ name: "sessions" }, { name: "keyEvents" }, { name: "totalRevenue" }],
          limit: "10000",
          offset: String(page * 10_000),
        }),
      },
      [token],
    );
    for (const item of (body.rows ?? []) as Json[]) {
      const [day, campaign] = item.dimensionValues.map((v: Json) => String(v.value));
      const [sessions, events, revenue] = item.metricValues.map((v: Json) => v.value);
      rows.push({
        day: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
        campaignId: campaign.slice(0, 200),
        campaignName:
          campaign === "(direct)"
            ? "Acesso direto"
            : campaign === "(organic)"
              ? "Busca orgânica"
              : campaign === "(not set)"
                ? "Sem campanha"
                : campaign,
        currency: body.metadata?.currencyCode ?? "BRL",
        sessions: whole(sessions),
        conversions: Number(events ?? 0),
        valueCents: cents(revenue),
      });
    }
    if ((page + 1) * 10_000 >= Number(body.rowCount ?? 0)) break;
  }
  return rows;
};

export const ADS: Record<string, Fetcher> = {
  meta_ads: meta,
  google_ads: google,
  tiktok_ads: tiktok,
  linkedin_ads: linkedin,
  ga4: analytics,
};

/** Situação de agora de cada campanha, para saber se dá para pausar ou reativar. */
export async function metaCampaigns(ctx: HubContext, s: Settings) {
  const body = await sendJson(
    ctx,
    "Meta",
    `${metaBase(s)}/act_${digits(s.accountId, "Meta")}/campaigns?fields=id,name,status&limit=500`,
    { headers: { authorization: `Bearer ${s.token}` } },
    [s.token!],
  );
  return ((body.data ?? []) as Json[]).map((item) => ({
    id: String(item.id),
    name: String(item.name),
    active: item.status === "ACTIVE",
  }));
}

export async function switchMetaCampaign(
  ctx: HubContext,
  s: Settings,
  campaignId: string,
  active: boolean,
): Promise<void> {
  // Só campanha desta conta: o token pode alcançar outras.
  if (!(await metaCampaigns(ctx, s)).some((item) => item.id === campaignId)) {
    throw new AppError("NOT_FOUND", "Campanha não encontrada nesta conta.");
  }
  await sendJson(
    ctx,
    "Meta",
    `${metaBase(s)}/${campaignId}`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${s.token}` },
      body: JSON.stringify({ status: active ? "ACTIVE" : "PAUSED" }),
    },
    [s.token!],
  );
}
