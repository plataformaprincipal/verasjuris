/** Auditoria, sessões da equipe e políticas do site. */
import { createHash } from "node:crypto";
import { backupNow, downloadBackup, getBackups } from "../backup/service.js";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  auditEvents,
  loginChallenges,
  platformStaff,
  profiles,
  sessions,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  parseInput,
  POLICIES,
  policySlugSchema,
  savePolicySchema,
  uuidSchema,
  type PolicySlug,
} from "@verasjuris/validation";
import { and, desc, eq, gt, ilike, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { requirePlatformPermission } from "./authorize.js";
import { readSetting, writeSetting } from "./settings.js";

type Version = { body: string; version: number; at: string };
type Saved = { draft?: string; published?: Version; history?: Version[] };
const key = (slug: PolicySlug) => `policy:${slug}`;
const read = async (db: AppDatabase, slug: PolicySlug) =>
  ((await readSetting(db, key(slug)))?.value ?? {}) as Saved;

export async function publicPolicy(db: AppDatabase, slug: PolicySlug) {
  const { published } = await read(db, slug);
  return {
    title: POLICIES[slug].title,
    published: published ? { version: published.version, at: published.at } : null,
    body: published?.body ?? ("body" in POLICIES[slug] ? POLICIES[slug].body : null),
  };
}

/** Situação para qualquer pessoa ver: só funciona ou não, sem detalhe técnico. */
export async function publicStatus(db: AppDatabase) {
  const [ai, payments] = await Promise.all([
    readSetting(db, "ai_diagnostic"),
    readSetting(db, "asaas_diagnostic"),
  ]);
  const good = (saved: typeof ai, field: string) => {
    if (!saved) return "unknown";
    return (saved.value as Record<string, unknown>)[field] === true ? "operational" : "unavailable";
  };
  const components = [
    { name: "Plataforma e dados", status: "operational" },
    { name: "Inteligência artificial", status: good(ai, "ok") },
    { name: "Pagamentos", status: good(payments, "ok") },
  ];
  return {
    overall: components.some((item) => item.status === "unavailable") ? "degraded" : "operational",
    components,
    updatedAt: new Date().toISOString(),
  };
}

export async function listPolicies(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.dashboard.read");
  const slugs = Object.keys(POLICIES) as PolicySlug[];
  return {
    items: await Promise.all(
      slugs.map(async (slug) => {
        const saved = await read(db, slug);
        const policy = POLICIES[slug];
        return {
          slug,
          title: policy.title,
          href: policy.href,
          body: saved.draft ?? saved.published?.body ?? ("body" in policy ? policy.body : ""),
          hasDraft: saved.draft !== undefined,
          published: saved.published
            ? { version: saved.published.version, at: saved.published.at }
            : null,
          /** A página já tem um documento próprio, que vale até você publicar outro. */
          builtIn: !("body" in policy),
        };
      }),
    ),
  };
}

export async function savePolicy(
  db: AppDatabase,
  account: SessionAccount,
  slug: PolicySlug,
  input: z.infer<typeof savePolicySchema>,
  request: RequestMeta,
) {
  requirePlatformPermission(account, "platform.security.admin");
  const saved = await read(db, slug);
  const next: Saved = input.publish
    ? {
        published: {
          body: input.body,
          version: (saved.published?.version ?? 0) + 1,
          at: new Date().toISOString(),
        },
        // As versões antigas ficam guardadas: valem para quem contratou naquela época.
        history: [...(saved.history ?? []), ...(saved.published ? [saved.published] : [])],
      }
    : { ...saved, draft: input.body };
  await writeSetting(db, key(slug), next, account.user.id);
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: input.publish ? "platform.policy_published" : "platform.policy_saved",
    resourceType: "policy",
    resourceId: slug,
    source: "api",
    requestId: request.requestId,
    ip: request.ip,
    after: { version: next.published?.version ?? null },
  });
  return listPolicies(db, account);
}

/** Texto padrão antigo, publicado sem mudança pelo Admin e que já não descreve o serviço. */
const REPLACED_POLICIES: Partial<Record<PolicySlug, string>> = {
  marketplace: "1a9b7e039bcd504d4c76a65b6b3caefc",
};
/** Rascunho que a própria plataforma deixou e que ninguém mudou. */
const OLD_DRAFTS = new Set([
  "ebe2298a4a2863106d338b8704f5767a",
  "c86f4a9d5d7a7b4c6c3024e5121870cd",
]);
const md5 = (text: string) => createHash("md5").update(text).digest("hex");

/** Deixa o texto novo como rascunho. Quem publica é o Admin, depois de confirmar a revisão. */
export async function draftReplacedPolicies(
  db: AppDatabase,
  replaced = REPLACED_POLICIES,
): Promise<number> {
  let drafted = 0;
  for (const [name, digest] of Object.entries(replaced)) {
    const slug = name as PolicySlug;
    const policy = POLICIES[slug];
    const saved = await read(db, slug);
    if (!saved.published || !("body" in policy)) continue;
    if (saved.draft !== undefined && !OLD_DRAFTS.has(md5(saved.draft))) continue;
    if (md5(saved.published.body) !== digest) continue;
    await writeSetting(db, key(slug), { ...saved, draft: policy.body }, null);
    drafted += 1;
  }
  return drafted;
}

const auditQuery = z.object({
  q: z.string().trim().max(100).optional(),
  area: z.enum(["platform", "auth", "money", "ai", "social"]).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
});
const AREAS: Record<string, string[]> = {
  platform: ["platform.%"],
  auth: ["auth.%", "password.%", "session.%", "mfa.%", "email.%", "user.%"],
  money: ["finance.%", "store.%", "commerce.%", "payment.%", "monetization.%", "marketplace.%"],
  ai: ["ai.%", "assistant.%", "legal_analysis.%"],
  social: ["social.%"],
};
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

export async function platformAudit(
  db: AppDatabase,
  account: SessionAccount,
  query: z.infer<typeof auditQuery>,
) {
  requirePlatformPermission(account, "platform.audit.read");
  const text = query.q ? `%${escapeLike(query.q)}%` : null;
  const rows = await db
    .select({
      id: auditEvents.id,
      at: auditEvents.occurredAt,
      action: auditEvents.action,
      resource: auditEvents.resourceType,
      ip: auditEvents.ip,
      person: profiles.displayName,
      email: users.email,
    })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.actorUserId))
    .leftJoin(profiles, eq(profiles.userId, auditEvents.actorUserId))
    .where(
      and(
        query.before ? lt(auditEvents.occurredAt, new Date(query.before)) : undefined,
        query.area
          ? or(...AREAS[query.area]!.map((prefix) => ilike(auditEvents.action, prefix)))
          : undefined,
        text
          ? or(
              ilike(users.email, text),
              ilike(profiles.displayName, text),
              ilike(auditEvents.action, text),
              ilike(auditEvents.resourceType, text),
            )
          : undefined,
      ),
    )
    .orderBy(desc(auditEvents.occurredAt))
    .limit(100);
  return { items: rows.map((row) => ({ ...row, at: row.at.toISOString() })) };
}

/** Quem da equipe está com sessão aberta e como andam os códigos de acesso. */
export async function platformSecurity(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.security.admin");
  const now = new Date();
  const week = new Date(now.getTime() - 7 * 86_400_000);
  const staff = await db
    .selectDistinct({ id: platformStaff.userId, email: users.email })
    .from(platformStaff)
    .innerJoin(users, eq(users.id, platformStaff.userId))
    .where(eq(platformStaff.status, "active"));
  const ids = staff.map((row) => row.id);
  const open = ids.length
    ? await db
        .select()
        .from(sessions)
        .where(
          and(
            inArray(sessions.userId, ids),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        )
        .orderBy(desc(sessions.createdAt))
    : [];
  const [codes] = await db
    .select({
      sent: sql<number>`count(*)::int`,
      used: sql<number>`count(*) filter (where ${loginChallenges.usedAt} is not null)::int`,
    })
    .from(loginChallenges)
    .where(gt(loginChallenges.createdAt, week));
  const emails = new Map(staff.map((row) => [row.id, row.email]));
  return {
    staff: staff.length,
    codes: codes ?? { sent: 0, used: 0 },
    sessions: open.map((row) => ({
      id: row.id,
      email: emails.get(row.userId) ?? "",
      ip: row.ipMasked ?? row.ip,
      device: row.userAgent,
      verified: Boolean(row.mfaVerifiedAt),
      startedAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    })),
  };
}

export async function endStaffSession(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  request: RequestMeta,
) {
  requirePlatformPermission(account, "platform.security.admin");
  const staff = db.select({ id: platformStaff.userId }).from(platformStaff);
  const [row] = await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokeReason: "admin" })
    .where(and(eq(sessions.id, id), isNull(sessions.revokedAt), inArray(sessions.userId, staff)))
    .returning({ userId: sessions.userId });
  if (!row) throw new AppError("NOT_FOUND", "Esta sessão já foi encerrada.");
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "platform.session_ended",
    resourceType: "session",
    resourceId: id,
    source: "api",
    requestId: request.requestId,
    ip: request.ip,
    after: { userId: row.userId },
  });
  return platformSecurity(db, account);
}

export async function registerOversightRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { db } = deps;
  const who = (request: FastifyRequest) => requireAccount(deps, request);
  const slug = (request: FastifyRequest) =>
    parseInput(policySlugSchema, (request.params as { slug: string }).slug);
  app.get("/public/status", async (_request, reply) => {
    void reply.header("cache-control", "public, max-age=60");
    return publicStatus(db);
  });
  app.get("/public/policies/:slug", async (request, reply) => {
    void reply.header("cache-control", "public, max-age=60");
    return publicPolicy(db, slug(request));
  });
  app.get("/platform/policies", async (request) => listPolicies(db, await who(request)));
  app.put("/platform/policies/:slug", async (request) =>
    savePolicy(
      db,
      await who(request),
      slug(request),
      parseInput(savePolicySchema, request.body),
      meta(request),
    ),
  );
  app.get("/platform/audit", async (request) =>
    platformAudit(db, await who(request), parseInput(auditQuery, request.query)),
  );
  app.get("/platform/backups", async (request) => getBackups(db, await who(request)));
  app.post(
    "/platform/backups",
    { config: { rateLimit: { max: 2, timeWindow: "10 minutes" } } },
    async (request) => backupNow(deps, await who(request)),
  );
  app.get("/platform/backups/:id", async (request, reply) => {
    const file = await downloadBackup(
      deps,
      await who(request),
      parseInput(uuidSchema, (request.params as { id: string }).id),
      meta(request),
    );
    return reply
      .header("content-type", "application/octet-stream")
      .header("content-disposition", `attachment; filename="${file.filename}"`)
      .header("cache-control", "no-store")
      .send(file.body);
  });
  app.get("/platform/security", async (request) => platformSecurity(db, await who(request)));
  app.delete("/platform/security/sessions/:id", async (request) =>
    endStaffSession(
      db,
      await who(request),
      parseInput(uuidSchema, (request.params as { id: string }).id),
      meta(request),
    ),
  );
}
