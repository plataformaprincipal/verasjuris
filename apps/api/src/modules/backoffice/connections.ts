/** Integrações que a equipe liga pela tela: conferidas com uma chamada real antes de salvar. */
import { randomBytes } from "node:crypto";
import type { SessionAccount } from "@verasjuris/auth";
import {
  backofficeConnections,
  backofficeLists,
  backofficeMetrics,
  backofficeRecords,
  type AppDatabase,
  type BackofficeFieldRow,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  providerDef,
  type connectionInputSchema,
  type connectionPatchSchema,
  type ProviderDef,
} from "@verasjuris/validation";
import { and, asc, eq, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { RequestMeta } from "../auth/service.js";
import { alertTeam } from "../corporate/team.js";
import { openSecret, sealSecret, type HubContext } from "../integration-hub/context.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { openArea, teamNames, type List } from "./access.js";
import { ADS, metaCampaigns, switchMetaCampaign, type MetricRow, type Settings } from "./ads.js";
import { announce, deliver } from "./outbox.js";
import { at, pull, type Item } from "./pull.js";
import { audit, getArea, growOptions, optionCollector } from "./service.js";
import { plain, readValues } from "./values.js";

type Connection = typeof backofficeConnections.$inferSelect;
const HOUR = 3_600_000;
/** Intervalo entre buscas: plataforma de anúncio atualiza devagar e limita consultas. */
const EVERY: Partial<Record<ProviderDef["kind"], number>> = {
  ads: 6 * HOUR,
  pull: HOUR,
  system: 4 * 60_000,
};
const KINDS_WITH_LIST: ReadonlyArray<ProviderDef["kind"]> = ["pull", "in", "system"];

export const connectionView = (row: Connection) => ({
  id: row.id,
  provider: row.provider,
  name: row.name,
  listId: row.listId,
  config: row.config,
  mapping: row.mapping,
  status: row.status as "active" | "error" | "paused",
  lastOkAt: row.lastOkAt?.toISOString() ?? null,
  lastError: row.lastError,
});

const dayOf = (date: Date) => date.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/** Separa o que é segredo e confere se nada obrigatório ficou vazio. */
function splitFields(def: ProviderDef, input: Settings, before: Settings) {
  const config: Settings = {};
  const secret: Settings = {};
  for (const field of def.fields) {
    const value = input[field.key]?.trim() || before[field.key] || "";
    if (!value) {
      if (field.optional) continue;
      throw new AppError("VALIDATION_ERROR", `Preencha ${field.label}.`);
    }
    if (field.options && !(value in field.options)) {
      throw new AppError("VALIDATION_ERROR", `Escolha uma opção em ${field.label}.`);
    }
    (field.secret ? secret : config)[field.key] = value;
  }
  return { config, secret };
}

async function settingsOf(ctx: HubContext, row: Connection): Promise<Settings> {
  return {
    ...row.config,
    ...(row.secretReference ? await openSecret<Settings>(ctx, row.secretReference) : {}),
  };
}

/** Nomes que querem dizer o mesmo: liga sozinho o que dá para ligar. */
const SYNONYMS: Record<string, string[]> = {
  nome: ["nome", "name", "titulo", "title", "assunto", "descricao", "cliente"],
  email: ["email", "e mail", "mail"],
  telefone: ["telefone", "phone", "celular", "whatsapp"],
  valor: ["valor", "value", "amount", "preco", "total"],
  data: ["data", "date", "created at", "criado em"],
  etapa: ["etapa", "status", "situacao", "stage", "state"],
  detalhes: ["detalhes", "observacoes", "description", "body", "briefing", "como acontece"],
  prazo: ["prazo", "vencimento", "due", "previsao", "previsao de fechamento"],
  link: ["link", "url", "endereco"],
};
function valueFor(field: BackofficeFieldRow, source: Record<string, unknown>, first: boolean) {
  const flat = new Map(Object.entries(source).map(([key, value]) => [plain(key), value]));
  const own = [plain(field.key), plain(field.label)];
  const group = Object.values(SYNONYMS).find((words) => own.some((word) => words.includes(word)));
  for (const word of [...own, ...(first ? SYNONYMS.nome! : (group ?? []))]) {
    if (flat.has(word)) return flat.get(word);
  }
  return undefined;
}

/** Cria o que é novo e atualiza só o que mudou na origem: a edição da equipe não é desfeita. */
export async function applyItems(
  ctx: HubContext,
  connection: Connection,
  list: List,
  incoming: Item[],
): Promise<{ created: number; updated: number; rejected: number }> {
  const people = await teamNames(ctx.db);
  const { extra, onOption } = optionCollector();
  // Quem veio repetido fica com a última versão.
  const unique = new Map(
    incoming.map((item) => [`${connection.id}:${item.externalId}`, item] as const),
  );
  const existing = new Map<string, typeof backofficeRecords.$inferSelect>();
  const ids = [...unique.keys()];
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await ctx.db.query.backofficeRecords.findMany({
      where: and(
        eq(backofficeRecords.listId, list.id),
        inArray(backofficeRecords.externalId, ids.slice(i, i + 500)),
      ),
    });
    for (const row of rows) existing.set(row.externalId!, row);
  }
  // Campo obrigatório vale para quem digita; dado de fora incompleto ainda é útil.
  const fields = list.fields.map((field) => ({ ...field, required: false }));
  let rejected = 0;
  const fresh: Array<typeof backofficeRecords.$inferInsert> = [];
  const changed: Array<{
    id: string;
    values: Record<string, unknown>;
    sourceValues: Record<string, unknown>;
  }> = [];
  for (const [externalId, item] of unique) {
    const input: Record<string, unknown> = {};
    fields.forEach((field, i) => {
      const path = connection.mapping[field.key];
      const value = path
        ? (at(item.source, path) ?? item.source[path])
        : valueFor(field, item.source, i === 0);
      if (value !== undefined && value !== null) input[field.key] = value;
    });
    const values: Record<string, unknown> = {};
    let usable = false;
    for (const field of fields) {
      if (!(field.key in input)) continue;
      try {
        Object.assign(
          values,
          readValues(
            [field],
            { [field.key]: input[field.key] },
            {},
            { people, loose: true, onOption },
          ),
        );
        usable ||= field.key in values;
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
      }
    }
    if (!usable) {
      rejected += 1;
      continue;
    }
    const row = existing.get(externalId);
    if (!row) {
      fresh.push({ listId: list.id, externalId, values, sourceValues: values });
      continue;
    }
    const news = Object.fromEntries(
      Object.entries(values).filter(([key, value]) => row.sourceValues?.[key] !== value),
    );
    if (Object.keys(news).length) {
      changed.push({
        id: row.id,
        values: { ...row.values, ...news },
        sourceValues: { ...row.sourceValues, ...news },
      });
    }
  }
  await growOptions(ctx.db, list, extra);
  let created = 0;
  for (let i = 0; i < fresh.length; i += 500) {
    const rows = await ctx.db
      .insert(backofficeRecords)
      .values(fresh.slice(i, i + 500))
      .onConflictDoNothing()
      .returning();
    created += rows.length;
    // Na primeira carga entraria tudo de uma vez no canal da equipe.
    if (connection.lastOkAt && rows.length <= 20) {
      for (const row of rows) await announce(ctx, list, "created", row);
    }
  }
  for (const { id, values, sourceValues } of changed) {
    await ctx.db
      .update(backofficeRecords)
      .set({ values, sourceValues, updatedAt: new Date() })
      .where(eq(backofficeRecords.id, id));
  }
  return { created, updated: changed.length, rejected };
}

async function targetList(db: AppDatabase, connection: Connection): Promise<List> {
  const list = connection.listId
    ? await db.query.backofficeLists.findFirst({ where: eq(backofficeLists.id, connection.listId) })
    : null;
  if (!list || list.archivedAt) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A lista desta integração foi arquivada. Escolha outra.",
    );
  }
  return list;
}

async function saveMetrics(
  db: AppDatabase,
  connectionId: string,
  from: string,
  to: string,
  rows: MetricRow[],
): Promise<void> {
  const unique = new Map(rows.map((row) => [`${row.day}|${row.campaignId}`, row]));
  await db.transaction(async (tx) => {
    // O período inteiro é trocado: a plataforma corrige números de dias passados.
    await tx
      .delete(backofficeMetrics)
      .where(
        and(
          eq(backofficeMetrics.connectionId, connectionId),
          gte(backofficeMetrics.day, from),
          lte(backofficeMetrics.day, to),
        ),
      );
    const all = [...unique.values()].filter((row) => row.day >= from && row.day <= to);
    for (let i = 0; i < all.length; i += 500) {
      await tx
        .insert(backofficeMetrics)
        .values(all.slice(i, i + 500).map((row) => ({ ...row, connectionId })));
    }
  });
}

async function run(ctx: HubContext, connection: Connection): Promise<string> {
  const def = providerDef(connection.provider)!;
  const settings = await settingsOf(ctx, connection);
  if (def.kind === "ads") {
    const to = dayOf(new Date());
    // Uma semana para trás corrige números recentes; depois de uma pausa, cobre o buraco.
    const gap = connection.lastOkAt
      ? (Date.now() - connection.lastOkAt.getTime()) / (24 * HOUR)
      : 29;
    const from = dayOf(new Date(Date.now() - Math.min(29, Math.ceil(gap) + 7) * 24 * HOUR));
    const rows = await ADS[connection.provider]!(ctx, settings, from, to);
    await saveMetrics(ctx.db, connection.id, from, to, rows);
    return rows.length
      ? `Números de ${new Set(rows.map((row) => row.campaignId)).size} campanhas atualizados.`
      : "Conta conectada. Ainda não há números no período.";
  }
  if (def.kind === "pull" || def.kind === "system") {
    const list = await targetList(ctx.db, connection);
    const done = await applyItems(
      ctx,
      connection,
      list,
      await pull(ctx, connection.provider, settings),
    );
    return `${done.created} novos, ${done.updated} atualizados${done.rejected ? `, ${done.rejected} sem dados que caibam na lista` : ""}.`;
  }
  if (def.kind === "in") return "Pronto para receber.";
  await deliver(ctx, connection, {
    event: "test",
    list: connection.listId ? (await targetList(ctx.db, connection)).name : "toda a área",
    record: { id: "", title: "Teste", fields: {} },
    at: new Date().toISOString(),
  });
  return "Aviso de teste entregue.";
}

/** Busca agora e guarda o resultado, bom ou ruim. */
async function runAndRecord(ctx: HubContext, connection: Connection) {
  try {
    const message = await run(ctx, connection);
    await ctx.db
      .update(backofficeConnections)
      .set({ status: "active", lastOkAt: new Date(), lastSyncAt: new Date(), lastError: null })
      .where(eq(backofficeConnections.id, connection.id));
    return { ok: true, message };
  } catch (error) {
    const message =
      error instanceof AppError
        ? error.message
        : "A busca falhou por um erro nosso. Tente de novo.";
    await ctx.db
      .update(backofficeConnections)
      .set({ status: "error", lastSyncAt: new Date(), lastError: message.slice(0, 400) })
      .where(eq(backofficeConnections.id, connection.id));
    if (!(error instanceof AppError)) throw error;
    return { ok: false, message };
  }
}

export async function syncConnections(ctx: HubContext, deadlineAt: number) {
  const now = Date.now();
  const rows = await ctx.db.query.backofficeConnections.findMany({
    where: ne(backofficeConnections.status, "paused"),
    orderBy: [sql`${backofficeConnections.lastSyncAt} asc nulls first`],
  });
  let ok = 0;
  let failed = 0;
  for (const row of rows) {
    if (Date.now() > deadlineAt) break;
    const every = EVERY[providerDef(row.provider)?.kind ?? "in"];
    if (!every || (row.lastSyncAt && row.lastSyncAt.getTime() > now - every)) continue;
    const [claimed] = await ctx.db
      .update(backofficeConnections)
      .set({ lastSyncAt: new Date() })
      .where(
        and(
          eq(backofficeConnections.id, row.id),
          or(
            isNull(backofficeConnections.lastSyncAt),
            lt(backofficeConnections.lastSyncAt, new Date(now - every)),
          ),
        ),
      )
      .returning();
    if (!claimed) continue;
    const result = await runAndRecord(ctx, claimed).catch(() => ({
      ok: false,
      message: "Erro interno.",
    }));
    if (result.ok) ok += 1;
    else {
      failed += 1;
      // Avisa quando para de funcionar, não a cada tentativa.
      if (row.status === "active") {
        await alertTeam(ctx.deps, {
          title: `${row.name} parou de atualizar`,
          message: result.message,
          path: `/admin/areas/${row.areaKey}`,
          key: `backoffice:${row.id}:${dayOf(new Date())}`,
        });
      }
    }
  }
  return { ok, failed };
}

/* —— Tela —— */

async function assertList(db: AppDatabase, areaKey: string, listId: string | null, kind: string) {
  if (!listId) {
    if (KINDS_WITH_LIST.includes(kind as never)) {
      throw new AppError("VALIDATION_ERROR", "Escolha a lista que vai receber os dados.");
    }
    return;
  }
  const list = await db.query.backofficeLists.findFirst({
    where: and(eq(backofficeLists.id, listId), eq(backofficeLists.areaKey, areaKey)),
  });
  if (!list) throw new AppError("NOT_FOUND", "Lista não encontrada.");
}

async function openConnection(ctx: HubContext, account: SessionAccount, id: string) {
  requirePlatformPermission(account, "platform.backoffice.manage");
  const row = await ctx.db.query.backofficeConnections.findFirst({
    where: eq(backofficeConnections.id, id),
  });
  if (!row) throw new AppError("NOT_FOUND", "Integração não encontrada.");
  await openArea(ctx.db, account, row.areaKey, "manage");
  return row;
}

const incomingUrl = (ctx: HubContext, token: string) =>
  `${ctx.deps.webOrigin}/api/v1/webhooks/empresa/${token}`;

export async function createConnection(
  ctx: HubContext,
  account: SessionAccount,
  areaKey: string,
  input: z.infer<typeof connectionInputSchema>,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.backoffice.manage");
  const owner = await openArea(ctx.db, account, areaKey, "manage");
  if (owner.organizationId) throw new AppError("NOT_FOUND", "Área não encontrada.");
  const def = providerDef(input.provider)!;
  await assertList(ctx.db, areaKey, input.listId, def.kind);
  const { config, secret } = splitFields(def, input.fields, {});
  const token = def.kind === "in" ? randomBytes(32).toString("base64url") : null;
  if (def.kind === "out") secret.signing = `vjs_${randomBytes(24).toString("base64url")}`;
  const [row] = await ctx.db
    .insert(backofficeConnections)
    .values({
      areaKey,
      listId: input.listId,
      provider: input.provider,
      name: input.name,
      config,
      mapping: input.mapping,
      secretReference: Object.keys(secret).length ? await sealSecret(ctx, secret) : null,
      tokenHash: token ? ctx.hash(token) : null,
      createdByUserId: account.user.id,
    })
    .returning();
  const result = await runAndRecord(ctx, row!).catch(async (error: unknown) => {
    await ctx.db.delete(backofficeConnections).where(eq(backofficeConnections.id, row!.id));
    throw error;
  });
  if (!result.ok) {
    // Chave que não passou na prova não fica guardada.
    await ctx.db.delete(backofficeConnections).where(eq(backofficeConnections.id, row!.id));
    throw new AppError("VALIDATION_ERROR", result.message);
  }
  await audit(ctx.db, account, meta, "connection_created", row!.id, null, {
    provider: input.provider,
    name: input.name,
    areaKey,
  });
  return {
    message: result.message,
    /** Mostrado uma única vez. */
    reveal: token
      ? { label: "Endereço para enviar", value: incomingUrl(ctx, token) }
      : secret.signing
        ? { label: "Chave que assina os envios", value: secret.signing }
        : null,
    page: await getArea(ctx.db, account, areaKey),
  };
}

export async function updateConnection(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  input: z.infer<typeof connectionPatchSchema>,
  meta: RequestMeta,
) {
  const row = await openConnection(ctx, account, id);
  const def = providerDef(row.provider)!;
  const listId = input.listId === undefined ? row.listId : input.listId;
  await assertList(ctx.db, row.areaKey, listId, def.kind);
  const old = await settingsOf(ctx, row);
  const typed = Object.values(input.fields ?? {}).some((value) => value.trim());
  const { config, secret } = splitFields(def, input.fields ?? {}, old);
  if (old.signing) secret.signing = old.signing;
  const next: Connection = {
    ...row,
    name: input.name ?? row.name,
    listId,
    config,
    mapping: input.mapping ?? row.mapping,
    secretReference:
      typed && Object.keys(secret).length ? await sealSecret(ctx, secret) : row.secretReference,
    status: input.paused === undefined ? row.status : input.paused ? "paused" : "active",
  };
  // Dados novos só substituem os antigos se funcionarem.
  let message = "Alterações salvas.";
  if (
    next.status !== "paused" &&
    (typed || input.mapping || input.listId !== undefined || input.paused === false)
  ) {
    try {
      message = await run(ctx, next);
      Object.assign(next, { status: "active", lastError: null, lastOkAt: new Date() });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      throw new AppError("VALIDATION_ERROR", `Nada foi alterado. ${error.message}`);
    }
  }
  const { name, mapping, secretReference, status, lastError, lastOkAt } = next;
  await ctx.db
    .update(backofficeConnections)
    .set({
      name,
      listId,
      config,
      mapping,
      secretReference,
      status,
      lastError,
      lastOkAt,
      updatedAt: new Date(),
    })
    .where(eq(backofficeConnections.id, id));
  await audit(
    ctx.db,
    account,
    meta,
    "connection_updated",
    id,
    { name: row.name, status: row.status },
    { name, status, credentials: typed },
  );
  return { message, reveal: null, page: await getArea(ctx.db, account, row.areaKey) };
}

export async function syncNow(ctx: HubContext, account: SessionAccount, id: string) {
  const row = await openConnection(ctx, account, id);
  const { ok, message } = await runAndRecord(ctx, row);
  if (!ok) throw new AppError("VALIDATION_ERROR", message);
  return { message, reveal: null, page: await getArea(ctx.db, account, row.areaKey) };
}

export async function renewIncoming(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  const row = await openConnection(ctx, account, id);
  if (!row.tokenHash) throw new AppError("VALIDATION_ERROR", "Esta integração não recebe dados.");
  const token = randomBytes(32).toString("base64url");
  await ctx.db
    .update(backofficeConnections)
    .set({ tokenHash: ctx.hash(token), updatedAt: new Date() })
    .where(eq(backofficeConnections.id, id));
  await audit(ctx.db, account, meta, "connection_address_renewed", id, null, null);
  return {
    message: "Endereço novo criado. O antigo parou de funcionar.",
    reveal: { label: "Endereço para enviar", value: incomingUrl(ctx, token) },
    page: await getArea(ctx.db, account, row.areaKey),
  };
}

export async function deleteConnection(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  const row = await openConnection(ctx, account, id);
  await ctx.db.delete(backofficeConnections).where(eq(backofficeConnections.id, id));
  await audit(
    ctx.db,
    account,
    meta,
    "connection_deleted",
    id,
    { provider: row.provider, name: row.name },
    null,
  );
  return getArea(ctx.db, account, row.areaKey);
}

/** Entrada pública: quem tem o endereço secreto só consegue escrever naquela lista. */
export async function receive(ctx: HubContext, token: string, body: unknown) {
  const connection =
    token.length >= 40 && token.length <= 60
      ? await ctx.db.query.backofficeConnections.findFirst({
          where: eq(backofficeConnections.tokenHash, ctx.hash(token)),
        })
      : undefined;
  if (!connection || connection.status === "paused") {
    throw new AppError("NOT_FOUND", "Endereço não encontrado.");
  }
  const rows = (Array.isArray(body) ? body : [body]).filter(
    (item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null && !Array.isArray(item),
  );
  if (rows.length === 0 || rows.length > 100) {
    throw new AppError("VALIDATION_ERROR", "Envie de 1 a 100 registros em JSON.");
  }
  const list = await targetList(ctx.db, connection);
  const done = await applyItems(
    ctx,
    connection,
    list,
    rows.map((source) => ({
      externalId: String(source.id ?? randomBytes(12).toString("hex")).slice(0, 200),
      source,
    })),
  );
  await ctx.db
    .update(backofficeConnections)
    .set({ lastOkAt: new Date(), status: "active", lastError: null })
    .where(eq(backofficeConnections.id, connection.id));
  if (done.created + done.updated === 0 && done.rejected > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Nenhum campo reconhecido. Use: ${list.fields.map((field) => field.label).join(", ")}.`,
    );
  }
  return done;
}

/* —— Anúncios —— */

export async function getAds(
  ctx: HubContext,
  account: SessionAccount,
  areaKey: string,
  days: number,
) {
  const area = await openArea(ctx.db, account, areaKey, "read");
  const connections = (
    await ctx.db.query.backofficeConnections.findMany({
      where: eq(backofficeConnections.areaKey, area.key),
      orderBy: [asc(backofficeConnections.createdAt)],
    })
  ).filter((row) => providerDef(row.provider)?.kind === "ads");
  const from = dayOf(new Date(Date.now() - (days - 1) * 24 * HOUR));
  const m = backofficeMetrics;
  const rows = connections.length
    ? await ctx.db
        .select({
          connectionId: m.connectionId,
          campaignId: m.campaignId,
          name: sql<string>`(array_agg(${m.campaignName} order by ${m.day} desc))[1]`,
          currency: sql<string>`max(${m.currency})`,
          spendCents: sql<string>`sum(${m.spendCents})::text`,
          impressions: sql<string>`sum(${m.impressions})::text`,
          clicks: sql<string>`sum(${m.clicks})::text`,
          sessions: sql<string>`sum(${m.sessions})::text`,
          conversions: sql<string>`sum(${m.conversions})::text`,
          valueCents: sql<string>`sum(${m.valueCents})::text`,
        })
        .from(m)
        .where(
          and(
            inArray(
              m.connectionId,
              connections.map((row) => row.id),
            ),
            gte(m.day, from),
          ),
        )
        .groupBy(m.connectionId, m.campaignId)
    : [];
  return {
    days,
    connections: connections.map((row) => ({
      id: row.id,
      name: row.name,
      provider: row.provider,
      status: row.status,
      lastOkAt: row.lastOkAt?.toISOString() ?? null,
      campaigns: rows
        .filter((item) => item.connectionId === row.id)
        .map((item) => ({
          id: item.campaignId,
          name: item.name,
          currency: item.currency,
          spendCents: Number(item.spendCents),
          impressions: Number(item.impressions),
          clicks: Number(item.clicks),
          sessions: Number(item.sessions),
          conversions: Number(item.conversions),
          valueCents: Number(item.valueCents),
        }))
        .sort((a, b) => b.spendCents - a.spendCents || b.sessions - a.sessions),
    })),
  };
}

async function openMeta(ctx: HubContext, account: SessionAccount, id: string) {
  const row = await openConnection(ctx, account, id);
  if (row.provider !== "meta_ads") {
    throw new AppError("VALIDATION_ERROR", "Só campanhas do Meta podem ser controladas daqui.");
  }
  return settingsOf(ctx, row);
}

export const listCampaigns = async (ctx: HubContext, account: SessionAccount, id: string) => ({
  items: await metaCampaigns(ctx, await openMeta(ctx, account, id)),
});

export async function switchCampaign(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  campaignId: string,
  active: boolean,
  meta: RequestMeta,
) {
  const settings = await openMeta(ctx, account, id);
  if (!/^\d{5,25}$/.test(campaignId)) throw new AppError("NOT_FOUND", "Campanha não encontrada.");
  await switchMetaCampaign(ctx, settings, campaignId, active);
  await audit(ctx.db, account, meta, "campaign_switched", campaignId, null, {
    connectionId: id,
    active,
  });
  return { items: await metaCampaigns(ctx, settings) };
}
