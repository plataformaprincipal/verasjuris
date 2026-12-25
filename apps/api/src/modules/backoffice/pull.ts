/** Traz registros de outros sistemas e do próprio VerasJuris. */
import {
  commerceOrderItems,
  commerceOrders,
  commerceProposals,
  organizations,
  profiles,
  refunds,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { HubContext } from "../integration-hub/context.js";
import { parseCsv } from "../imports/parse.js";
import { send, sendJson, type Json } from "./http.js";
import type { Settings } from "./ads.js";
import { plain } from "./values.js";

export type Item = { externalId: string; source: Record<string, unknown> };
const MAX_ITEMS = 2_000;

export const at = (value: Json, path: string): unknown =>
  path
    .split(".")
    .filter(Boolean)
    .reduce(
      (node: Json, key) => (node === null || node === undefined ? undefined : node[key]),
      value,
    );

const items = (list: unknown, idPath: string): Item[] => {
  if (!Array.isArray(list)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A resposta não traz uma lista nesse lugar. Confira onde fica a lista.",
    );
  }
  const out = list.slice(0, MAX_ITEMS).flatMap((source: Json) => {
    const id = at(source, idPath);
    return id === undefined || id === null || id === ""
      ? []
      : [{ externalId: String(id).slice(0, 200), source: source as Record<string, unknown> }];
  });
  if (list.length > 0 && out.length === 0) {
    throw new AppError("VALIDATION_ERROR", `Nenhum item tem o campo ${idPath}.`);
  }
  return out;
};

async function csv(ctx: HubContext, s: Settings): Promise<Item[]> {
  const response = await send(ctx, "A planilha", s.url!, {}, [s.url!]);
  if (/^\s*</.test(response.body)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O link abriu uma página, não um CSV. Publique a planilha no formato CSV.",
    );
  }
  const [header = [], ...rows] = parseCsv(response.body).filter((row) =>
    row.some((cell) => cell.trim()),
  );
  const column = header.find((name) => plain(name) === plain(s.idPath ?? ""));
  if (!column) {
    throw new AppError("VALIDATION_ERROR", `A planilha não tem a coluna ${s.idPath}.`);
  }
  return items(
    rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ""]))),
    column,
  );
}

async function hubspot(ctx: HubContext, s: Settings): Promise<Item[]> {
  const all: Json[] = [];
  let after = "";
  while (all.length < MAX_ITEMS) {
    const body = await sendJson(
      ctx,
      "HubSpot",
      `https://api.hubapi.com/crm/v3/objects/contacts?limit=100&properties=firstname,lastname,email,phone,company,lifecyclestage,createdate${after ? `&after=${encodeURIComponent(after)}` : ""}`,
      { headers: { authorization: `Bearer ${s.token}` } },
      [s.token!],
    );
    for (const { id, properties: p } of (body.results ?? []) as Json[]) {
      all.push({
        id,
        nome: [p.firstname, p.lastname].filter(Boolean).join(" ") || p.email,
        email: p.email,
        telefone: p.phone,
        empresa: p.company,
        etapa: p.lifecyclestage,
        data: p.createdate,
        origem: "HubSpot",
      });
    }
    after = String(body.paging?.next?.after ?? "");
    if (!after) break;
  }
  return items(all, "id");
}

async function pipedrive(ctx: HubContext, s: Settings): Promise<Item[]> {
  const all: Json[] = [];
  let start = 0;
  while (all.length < MAX_ITEMS) {
    const body = await sendJson(
      ctx,
      "Pipedrive",
      `https://api.pipedrive.com/v1/deals?limit=500&start=${start}`,
      { headers: { "x-api-token": s.token! } },
      [s.token!],
    );
    for (const deal of (body.data ?? []) as Json[]) {
      all.push({
        id: deal.id,
        nome: deal.title,
        contato: deal.person_name,
        empresa: deal.org_name,
        valor: deal.value,
        etapa: deal.status === "won" ? "Ganho" : deal.status === "lost" ? "Perdido" : "Aberto",
        previsao: deal.expected_close_date,
        data: deal.add_time,
      });
    }
    if (!body.additional_data?.pagination?.more_items_in_collection) break;
    start = Number(body.additional_data.pagination.next_start);
  }
  return items(all, "id");
}

async function github(ctx: HubContext, s: Settings): Promise<Item[]> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(s.accountId ?? "")) {
    throw new AppError("VALIDATION_ERROR", "Escreva o repositório como dono/repositorio.");
  }
  const all: Json[] = [];
  for (let page = 1; all.length < MAX_ITEMS; page += 1) {
    const body: Json[] = await sendJson(
      ctx,
      "GitHub",
      `https://api.github.com/repos/${s.accountId}/issues?state=all&per_page=100&page=${page}`,
      { headers: { authorization: `Bearer ${s.token}`, accept: "application/vnd.github+json" } },
      [s.token!],
    );
    for (const issue of body) {
      if (issue.pull_request) continue;
      all.push({
        id: issue.number,
        nome: issue.title,
        detalhes: issue.body,
        etapa: issue.state === "closed" ? "Concluído" : "Aberto",
        link: issue.html_url,
        quem: issue.user?.login,
        data: issue.created_at,
      });
    }
    if (body.length < 100) break;
  }
  return items(all, "id");
}

async function trello(ctx: HubContext, s: Settings): Promise<Item[]> {
  if (!/^\w{6,40}$/.test(s.accountId ?? "")) {
    throw new AppError("VALIDATION_ERROR", "O código do quadro está em um formato inválido.");
  }
  const get = (path: string) =>
    sendJson(
      ctx,
      "Trello",
      `https://api.trello.com/1/boards/${s.accountId}/${path}`,
      {
        headers: {
          authorization: `OAuth oauth_consumer_key="${s.apiKey}", oauth_token="${s.token}"`,
        },
      },
      [s.apiKey!, s.token!],
    );
  const columns = new Map(
    ((await get("lists?fields=name")) as Json[]).map((column) => [column.id, column.name]),
  );
  return items(
    ((await get("cards?fields=name,desc,due,idList,shortUrl")) as Json[]).map((card) => ({
      id: card.id,
      nome: card.name,
      detalhes: card.desc,
      etapa: columns.get(card.idList),
      prazo: card.due,
      link: card.shortUrl,
    })),
    "id",
  );
}

async function generic(ctx: HubContext, s: Settings): Promise<Item[]> {
  const body = await sendJson(
    ctx,
    "O sistema",
    s.url!,
    { headers: s.token ? { [(s.header || "Authorization").toLowerCase()]: s.token } : {} },
    [s.token ?? ""],
  );
  return items(s.itemsPath ? at(body, s.itemsPath) : body, s.idPath || "id");
}

const day = (date: Date | null) =>
  date?.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) ?? null;

/** Fatos do próprio sistema. Sem documento, telefone ou conteúdo de cliente. */
async function own(db: AppDatabase, source: string): Promise<Item[]> {
  if (source === "accounts") {
    const rows = await db
      .select({ id: users.id, name: profiles.displayName, createdAt: users.createdAt })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .orderBy(desc(users.createdAt))
      .limit(500);
    return rows.map((row) => ({
      externalId: row.id,
      source: {
        nome: row.name ?? "Sem nome",
        data: day(row.createdAt),
        origem: "Cadastro no site",
        etapa: "Novo",
        link: "https://www.verasjuris.com/admin/usuarios",
      },
    }));
  }
  if (source === "proposals") {
    const rows = await db
      .select({ row: commerceProposals, organization: organizations.name })
      .from(commerceProposals)
      .innerJoin(organizations, eq(organizations.id, commerceProposals.organizationId))
      .orderBy(desc(commerceProposals.createdAt))
      .limit(500);
    const stage: Record<string, string> = {
      requested: "Novo",
      sent: "Proposta",
      accepted: "Ganho",
    };
    return rows.map(({ row, organization }) => ({
      externalId: row.id,
      source: {
        nome: `${organization}: ${row.skuCode}`,
        cliente: organization,
        contato: organization,
        valor: row.amountCents === null ? null : row.amountCents / 100,
        etapa: stage[row.status] ?? "Perdido",
        detalhes: row.need,
        data: day(row.createdAt),
        link: "https://www.verasjuris.com/admin/propostas",
      },
    }));
  }
  if (source === "refunds") {
    const rows = await db
      .select({ row: refunds, organization: organizations.name })
      .from(refunds)
      .leftJoin(organizations, eq(organizations.id, refunds.organizationId))
      .where(inArray(refunds.status, ["confirmed", "processing"]))
      .orderBy(desc(refunds.createdAt))
      .limit(500);
    return rows.map(({ row, organization }) => ({
      externalId: row.id,
      source: {
        nome: `Reembolso: ${organization ?? "conta encerrada"}`,
        cliente: organization,
        valor: row.amountCents / 100,
        tipo: "Despesa",
        categoria: "Reembolsos",
        data: day(row.createdAt),
      },
    }));
  }
  const orders = await db
    .select({ order: commerceOrders, organization: organizations.name })
    .from(commerceOrders)
    .innerJoin(organizations, eq(organizations.id, commerceOrders.organizationId))
    .where(isNotNull(commerceOrders.fulfilledAt))
    .orderBy(desc(commerceOrders.fulfilledAt))
    .limit(500);
  const lines = orders.length
    ? await db
        .select()
        .from(commerceOrderItems)
        .where(
          and(
            inArray(
              commerceOrderItems.orderId,
              orders.map(({ order }) => order.id),
            ),
          ),
        )
    : [];
  return orders.map(({ order, organization }) => ({
    externalId: order.id,
    source: {
      nome: `${lines
        .filter((line) => line.orderId === order.id)
        .map((line) => String(line.metadataJson.name ?? line.skuCode))
        .join(", ")}: ${organization}`,
      cliente: organization,
      valor: order.totalCents / 100,
      tipo: "Receita",
      categoria: "Vendas",
      etapa: "Recebida",
      data: day(order.fulfilledAt),
      vencimento: day(order.fulfilledAt),
    },
  }));
}

export function pull(ctx: HubContext, provider: string, s: Settings): Promise<Item[]> {
  switch (provider) {
    case "sistema":
      return own(ctx.db, s.source ?? "orders");
    case "csv":
      return csv(ctx, s);
    case "hubspot":
      return hubspot(ctx, s);
    case "pipedrive":
      return pipedrive(ctx, s);
    case "github":
      return github(ctx, s);
    case "trello":
      return trello(ctx, s);
    default:
      return generic(ctx, s);
  }
}
