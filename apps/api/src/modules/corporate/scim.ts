/** SCIM 2.0 (RFC 7644): o provedor da empresa cria e suspende acessos sozinho. */
import { recordAudit } from "@verasjuris/audit";
import { revokeAllUserSessions } from "@verasjuris/auth";
import {
  externalIdentities,
  organizationMembers,
  profiles,
  scimTokens,
  users,
} from "@verasjuris/database";
import { hashOpaqueToken } from "@verasjuris/security";
import { AppError } from "@verasjuris/types";
import { and, asc, count, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta } from "../auth/routes.js";
import type { HubContext } from "../integration-hub/context.js";
import { domainOf, isOwner } from "./login-policy.js";
import { admitMember, linkIdentity, refuseStaff } from "./members.js";
import { hasFeature } from "./shared.js";
import { verifiedDomains } from "./sso.js";

const CORE = "urn:ietf:params:scim:schemas:core:2.0";
const MESSAGE = "urn:ietf:params:scim:api:messages:2.0";
const MEDIA = "application/scim+json; charset=utf-8";

class ScimError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly scimType?: string,
  ) {
    super(message);
  }
}

/** Alguns provedores mandam "True" e "False" como texto. */
const flag = z
  .union([z.boolean(), z.string().transform((value) => value.toLowerCase() === "true")])
  .optional();
const text = z.string().trim().max(255);
const userSchema = z.object({
  userName: text.min(1),
  externalId: text.optional(),
  displayName: text.optional(),
  name: z
    .object({
      formatted: text.optional(),
      givenName: text.optional(),
      familyName: text.optional(),
    })
    .partial()
    .optional(),
  emails: z.array(z.object({ value: text, primary: flag }).partial()).optional(),
  active: flag,
});
type UserInput = z.infer<typeof userSchema>;
const patchSchema = z.object({
  Operations: z
    .array(
      z.object({
        op: z.string().toLowerCase(),
        path: z.string().optional(),
        value: z.unknown().optional(),
      }),
    )
    .min(1)
    .max(100),
});

const parse = <T extends z.ZodType>(schema: T, value: unknown): z.output<T> => {
  const result = schema.safeParse(value);
  if (!result.success) throw new ScimError(400, "Dados inválidos.", "invalidValue");
  return result.data;
};

const emailOf = (input: UserInput): string => {
  const main = input.emails?.find((item) => item.primary) ?? input.emails?.[0];
  const email = [input.userName, main?.value].find((value) => z.email().safeParse(value).success);
  if (!email) throw new ScimError(400, "Informe o e-mail em userName ou emails.", "invalidValue");
  return email.toLowerCase();
};
const nameOf = (input: UserInput, email: string) =>
  input.displayName ||
  input.name?.formatted ||
  [input.name?.givenName, input.name?.familyName].filter(Boolean).join(" ") ||
  email.split("@")[0]!;

export async function registerScimRoutes(app: FastifyInstance, ctx: HubContext): Promise<void> {
  const { db } = ctx;
  app.removeContentTypeParser("application/scim+json");
  app.addContentTypeParser(
    "application/scim+json",
    { parseAs: "string", bodyLimit: 256 * 1024 },
    (_request, body, done) => {
      try {
        done(null, JSON.parse(String(body)));
      } catch {
        done(new ScimError(400, "O conteúdo não é um JSON válido.", "invalidSyntax"));
      }
    },
  );
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("cache-control", "no-store");
    return payload;
  });
  app.setErrorHandler((error, request, reply) => {
    const known =
      error instanceof ScimError || error instanceof AppError
        ? error
        : (error as { statusCode?: number }).statusCode === 400
          ? new ScimError(400, "O conteúdo não pôde ser lido.", "invalidSyntax")
          : null;
    if (!known) request.log.error({ requestId: request.id, err: error }, "SCIM falhou");
    const status = known?.status ?? 500;
    return reply
      .status(status)
      .type(MEDIA)
      .send({
        schemas: [`${MESSAGE}:Error`],
        status: String(status),
        ...(known instanceof ScimError && known.scimType ? { scimType: known.scimType } : {}),
        detail: known?.message ?? "Não foi possível concluir.",
      });
  });

  const enter = async (request: FastifyRequest): Promise<string> => {
    const token = request.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const row = token
      ? await db.query.scimTokens.findFirst({
          where: and(
            eq(scimTokens.tokenHash, hashOpaqueToken(token)),
            isNull(scimTokens.revokedAt),
          ),
        })
      : undefined;
    if (!row) throw new ScimError(401, "Chave de sincronização inválida.");
    if (!ctx.deps.rateLimiter.consume(`scim:${row.organizationId}`, 600, 60_000).allowed) {
      throw new ScimError(429, "Muitas chamadas. Aguarde um minuto.");
    }
    if (!(await hasFeature(db, row.organizationId, "enterprise.sso"))) {
      throw new ScimError(403, "O login corporativo não está contratado.");
    }
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 300_000) {
      await db.update(scimTokens).set({ lastUsedAt: new Date() }).where(eq(scimTokens.id, row.id));
    }
    return row.organizationId;
  };

  /** Só pessoas com e-mail da empresa. Convidados de fora não aparecem nem mudam por aqui. */
  const visible = (organizationId: string, domains: string[], extra?: SQL) =>
    and(
      eq(organizationMembers.organizationId, organizationId),
      inArray(organizationMembers.status, ["active", "suspended"]),
      inArray(sql`split_part(${users.email}, '@', 2)`, domains.length ? domains : ["-"]),
      extra,
    );
  const select = (organizationId: string, where: SQL | undefined) =>
    db
      .select({
        id: users.id,
        email: users.email,
        name: profiles.displayName,
        externalId: externalIdentities.subject,
        status: organizationMembers.status,
        memberId: organizationMembers.id,
        createdAt: organizationMembers.createdAt,
        updatedAt: organizationMembers.updatedAt,
      })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .leftJoin(
        externalIdentities,
        and(
          eq(externalIdentities.organizationId, organizationId),
          eq(externalIdentities.source, "scim"),
          eq(externalIdentities.userId, users.id),
        ),
      )
      .where(where)
      .orderBy(asc(organizationMembers.createdAt), asc(users.id));
  type Row = Awaited<ReturnType<typeof select>>[number];

  const base = `${ctx.deps.webOrigin}/api/v1/scim/v2`;
  const resource = (row: Row) => ({
    schemas: [`${CORE}:User`],
    id: row.id,
    ...(row.externalId ? { externalId: row.externalId } : {}),
    userName: row.email,
    displayName: row.name ?? row.email,
    name: { formatted: row.name ?? row.email },
    emails: [{ value: row.email, primary: true, type: "work" }],
    active: row.status === "active",
    meta: {
      resourceType: "User",
      created: row.createdAt.toISOString(),
      lastModified: row.updatedAt.toISOString(),
      location: `${base}/Users/${row.id}`,
    },
  });
  const findUser = async (organizationId: string, id: string): Promise<Row> => {
    const [row] = z.uuid().safeParse(id).success
      ? await select(
          organizationId,
          visible(organizationId, await verifiedDomains(ctx, organizationId), eq(users.id, id)),
        )
      : [];
    if (!row) throw new ScimError(404, "Pessoa não encontrada.");
    return row;
  };

  const audit = (request: FastifyRequest, organizationId: string, action: string, userId: string) =>
    recordAudit(db, {
      actorUserId: null,
      organizationId,
      action,
      resourceType: "user",
      resourceId: userId,
      source: "api",
      requestId: meta(request).requestId,
      ip: meta(request).ip,
      metadata: { method: "scim" },
    });

  /** Liga, suspende ou remove o acesso à empresa. A conta e o que a pessoa fez continuam. */
  const setAccess = async (
    request: FastifyRequest,
    organizationId: string,
    row: Row,
    status: "active" | "suspended" | "removed",
  ) => {
    if (row.status === status) return;
    await refuseStaff(db, row.id);
    if (status === "active") {
      await admitMember(db, organizationId, { email: row.email, name: row.name ?? row.email });
    } else {
      if (await isOwner(db, organizationId, row.id)) {
        throw new ScimError(409, "O dono da organização só perde o acesso por dentro do sistema.");
      }
      await db.transaction(async (tx) => {
        await tx
          .update(organizationMembers)
          .set({ status, updatedAt: new Date() })
          .where(eq(organizationMembers.id, row.memberId));
        await revokeAllUserSessions(tx, row.id);
      });
    }
    await audit(request, organizationId, `corporate_login.member_${status}`, row.id);
  };
  const setExternalId = async (organizationId: string, userId: string, subject?: string) => {
    if (!subject) return;
    await db
      .delete(externalIdentities)
      .where(
        and(
          eq(externalIdentities.organizationId, organizationId),
          eq(externalIdentities.source, "scim"),
          eq(externalIdentities.userId, userId),
        ),
      );
    await linkIdentity(db, { organizationId, userId, source: "scim", subject });
  };
  const idOf = (request: FastifyRequest) => (request.params as { id: string }).id;

  app.get("/ServiceProviderConfig", async (request, reply) => {
    await enter(request);
    return reply.type(MEDIA).send({
      schemas: [`${CORE}:ServiceProviderConfig`],
      patch: { supported: true },
      bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
      filter: { supported: true, maxResults: 200 },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: false },
      authenticationSchemes: [
        { type: "oauthbearertoken", name: "Chave", description: "Chave de sincronização" },
      ],
    });
  });
  app.get("/ResourceTypes", async (request, reply) => {
    await enter(request);
    return reply.type(MEDIA).send({
      schemas: [`${MESSAGE}:ListResponse`],
      totalResults: 1,
      startIndex: 1,
      itemsPerPage: 1,
      Resources: [
        {
          schemas: [`${CORE}:ResourceType`],
          id: "User",
          name: "User",
          endpoint: "/Users",
          schema: `${CORE}:User`,
        },
      ],
    });
  });
  /** Grupos não mudam papéis no VerasJuris: a lista vem vazia. */
  app.get("/Groups", async (request, reply) => {
    await enter(request);
    return reply.type(MEDIA).send({
      schemas: [`${MESSAGE}:ListResponse`],
      totalResults: 0,
      startIndex: 1,
      itemsPerPage: 0,
      Resources: [],
    });
  });

  app.get("/Users", async (request, reply) => {
    const organizationId = await enter(request);
    const query = parse(
      z.object({
        filter: z.string().max(500).optional(),
        startIndex: z.coerce.number().int().catch(1),
        count: z.coerce.number().int().min(0).catch(100),
      }),
      request.query,
    );
    let extra: SQL | undefined;
    if (query.filter) {
      const match = query.filter.match(
        /^\s*(userName|externalId|emails\.value|emails)\s+eq\s+"([^"]*)"\s*$/i,
      );
      if (!match) throw new ScimError(400, "Filtre por userName ou externalId.", "invalidFilter");
      extra = /^externalId$/i.test(match[1]!)
        ? eq(externalIdentities.subject, match[2]!)
        : eq(users.email, match[2]!.toLowerCase());
    }
    const where = visible(organizationId, await verifiedDomains(ctx, organizationId), extra);
    const start = Math.max(1, query.startIndex);
    const all = await select(organizationId, where)
      .limit(Math.min(200, query.count))
      .offset(start - 1);
    const [total] = await db
      .select({ value: count() })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .leftJoin(
        externalIdentities,
        and(
          eq(externalIdentities.organizationId, organizationId),
          eq(externalIdentities.source, "scim"),
          eq(externalIdentities.userId, users.id),
        ),
      )
      .where(where);
    return reply.type(MEDIA).send({
      schemas: [`${MESSAGE}:ListResponse`],
      totalResults: total?.value ?? 0,
      startIndex: start,
      itemsPerPage: all.length,
      Resources: all.map(resource),
    });
  });
  app.get("/Users/:id", async (request, reply) => {
    const organizationId = await enter(request);
    return reply.type(MEDIA).send(resource(await findUser(organizationId, idOf(request))));
  });

  app.post("/Users", async (request, reply) => {
    const organizationId = await enter(request);
    const input = parse(userSchema, request.body);
    const email = emailOf(input);
    const domains = await verifiedDomains(ctx, organizationId);
    if (!domains.includes(domainOf(email))) {
      throw new ScimError(400, "Este e-mail não é de um domínio confirmado.", "invalidValue");
    }
    const [current] = await select(
      organizationId,
      visible(organizationId, domains, eq(users.email, email)),
    );
    if (current) throw new ScimError(409, "Esta pessoa já tem acesso.", "uniqueness");
    const userId = await admitMember(db, organizationId, { email, name: nameOf(input, email) });
    await setExternalId(organizationId, userId, input.externalId);
    await audit(request, organizationId, "corporate_login.member_added", userId);
    if (input.active === false) {
      await setAccess(request, organizationId, await findUser(organizationId, userId), "suspended");
    }
    return reply
      .status(201)
      .type(MEDIA)
      .header("location", `${base}/Users/${userId}`)
      .send(resource(await findUser(organizationId, userId)));
  });

  const apply = async (
    request: FastifyRequest,
    organizationId: string,
    change: { active?: boolean; userName?: string; externalId?: string },
  ) => {
    const row = await findUser(organizationId, idOf(request));
    if (change.userName && change.userName.toLowerCase() !== row.email) {
      throw new ScimError(400, "O e-mail só pode ser trocado pela própria pessoa.", "mutability");
    }
    if (change.active !== undefined) {
      await setAccess(request, organizationId, row, change.active ? "active" : "suspended");
    }
    await setExternalId(organizationId, row.id, change.externalId);
    return resource(await findUser(organizationId, row.id));
  };
  app.put("/Users/:id", async (request, reply) => {
    const organizationId = await enter(request);
    const input = parse(userSchema, request.body);
    return reply.type(MEDIA).send(
      await apply(request, organizationId, {
        active: input.active,
        userName: emailOf(input),
        externalId: input.externalId,
      }),
    );
  });
  app.patch("/Users/:id", async (request, reply) => {
    const organizationId = await enter(request);
    const { Operations } = parse(patchSchema, request.body);
    const change: Record<string, unknown> = {};
    for (const { op, path, value } of Operations) {
      if (!["add", "replace"].includes(op)) continue;
      // Com caminho, muda um campo; sem caminho, o valor traz vários.
      Object.assign(change, path ? { [path]: value } : (value as Record<string, unknown>));
    }
    // Nome e outros campos ficam com a pessoa: aqui só o acesso e o vínculo mudam.
    return reply.type(MEDIA).send(
      await apply(
        request,
        organizationId,
        parse(
          z.object({
            active: flag,
            userName: text.optional(),
            externalId: text.optional(),
          }),
          change,
        ),
      ),
    );
  });
  app.delete("/Users/:id", async (request, reply) => {
    const organizationId = await enter(request);
    await setAccess(
      request,
      organizationId,
      await findUser(organizationId, idOf(request)),
      "removed",
    );
    return reply.status(204).send();
  });
}
