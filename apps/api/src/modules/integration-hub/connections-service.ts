import { signXmlEnveloped } from "@verasjuris/security";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  connectionTest,
  isLoginOnlyTest,
  verifyHubAccess,
  COURT_PRESETS,
  executeHubCall,
  findCourt,
  needsProcessNumber,
  OAUTH_PROVIDERS,
  validateHubParams,
  type HubOutcome,
} from "@verasjuris/ai";
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import { hubConnections, hubConnectors, hubExecutions } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";
import type { RequestMeta } from "../auth/service.js";
import { addCourt } from "./admin-service.js";
import { assertMembers, listCertificates } from "./certificate-service.js";
import {
  checkCredentials,
  ensureHubCatalog,
  findConnection,
  isCallable,
  isSelfService,
  loadConnectorForOrganization,
  openSecret,
  requireHubManager,
  sealSecret,
  stableJson,
  type HubConnector,
  type HubContext,
} from "./context.js";
import { completeCredentials, findOperation } from "./execution.js";

/**
 * "Minhas conexões": a pessoa conecta a própria conta, o sistema prova o acesso com uma
 * leitura real e a conexão fica ativa só para a organização dela. Nada é gravado ou
 * enviado no sistema externo durante o teste.
 */
type Connection = typeof hubConnections.$inferSelect;
type ConnectInput = {
  credentials: Record<string, string>;
  certificateId?: string;
  processNumber?: string;
};

const CREDENTIAL = "integration.credential.manage" as const;

/** Tribunal do diretório vira conector na primeira conexão, sem esperar o Admin. */
async function loadOrCreate(
  ctx: HubContext,
  key: string,
  organizationId: string,
  meta: RequestMeta,
): Promise<HubConnector> {
  try {
    return await loadConnectorForOrganization(ctx.db, key, organizationId);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "NOT_FOUND" || !findCourt(key)) throw error;
  }
  await addCourt(ctx, "system", key, meta).catch((error: unknown) => {
    // Outra pessoa conectou o mesmo tribunal ao mesmo tempo.
    if (!(error instanceof AppError) || error.code !== "CONFLICT") throw error;
  });
  return loadConnectorForOrganization(ctx.db, key, organizationId);
}

function assertConnectable(connector: HubConnector): void {
  if (!isSelfService(connector)) {
    throw new AppError("CONFLICT", "Esta integração ainda não aceita conexão.");
  }
}

function labelOf(credentials: Record<string, string>): string | null {
  const login = credentials.login ?? credentials.username;
  if (login) {
    const digits = login.replace(/\D/g, "");
    if (digits.length === 11) return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
    return `${login.slice(0, 3)}•••`;
  }
  if (credentials.oauth_app) return "Login autorizado";
  const token = credentials.token ?? credentials.client_id;
  return token && token.length > 8 ? `Chave final ${token.slice(-4)}` : null;
}

async function runTest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  connector: HubConnector,
  stored: Record<string, string>,
  processNumber: string | undefined,
): Promise<{ ok: boolean; message: string }> {
  if (!ctx.liveCalls) {
    throw new AppError("NOT_CONFIGURED", "As chamadas externas estão desligadas na plataforma.");
  }
  const test = connectionTest(connector.key, connector.operations);
  if (!test) {
    throw new AppError("CONFLICT", "Esta integração ainda não tem um teste seguro de conexão.");
  }
  const operation = findOperation(connector, test.operation);
  const loginOnly = isLoginOnlyTest(connector.key);
  const params = loginOnly
    ? {}
    : validateHubParams(operation, {
        ...test.params(),
        ...(processNumber ? { numero: processNumber } : {}),
      });
  const startedAt = new Date();
  const access = {
    auth: connector.auth,
    credentials: await completeCredentials(ctx, connector, organizationId, account.user.id, stored),
    timeoutMs: connector.timeoutMs,
  };
  const outcome: HubOutcome = loginOnly
    ? await verifyHubAccess(access, ctx.transport)
    : await executeHubCall(
        { ...access, baseUrl: connector.baseUrl!, operation, params, signXml: signXmlEnveloped },
        ctx.transport,
      );
  const finishedAt = new Date();
  await ctx.db.insert(hubExecutions).values({
    connectorId: connector.id,
    organizationId,
    userId: account.user.id,
    operationKey: operation.key,
    mode: "test",
    status: outcome.status,
    requestHash: ctx.hash(stableJson(params)),
    httpStatus: outcome.httpStatus,
    latencyMs: finishedAt.getTime() - startedAt.getTime(),
    errorCode: outcome.errorCode,
    message: outcome.message,
    startedAt,
    finishedAt,
  });
  return outcome.status === "succeeded"
    ? {
        ok: true,
        message: loginOnly
          ? "Login confirmado. Conexão ativa."
          : "Leitura real concluída. Conexão ativa.",
      }
    : { ok: false, message: outcome.message ?? "O sistema externo não confirmou o acesso." };
}

async function save(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  connector: HubConnector,
  stored: Record<string, string>,
  result: { ok: boolean; message: string },
): Promise<Connection> {
  const now = new Date();
  const values = {
    secretReference: await sealSecret(ctx, stored),
    filledFields: Object.keys(stored),
    createdByUserId: account.user.id,
    accountLabel: labelOf(stored),
    status: result.ok ? ("active" as const) : ("failed" as const),
    lastTestedAt: now,
    lastTestMessage: result.message.slice(0, 500),
    updatedAt: now,
  };
  const [row] = await ctx.db
    .insert(hubConnections)
    .values({ connectorId: connector.id, organizationId, ...values })
    .onConflictDoUpdate({
      target: [hubConnections.connectorId, hubConnections.organizationId],
      targetWhere: sql`${hubConnections.organizationId} is not null`,
      set: values,
    })
    .returning();
  return row!;
}

function serialize(connector: HubConnector, row: Connection) {
  return {
    connectorKey: connector.key,
    connectorName: connector.name,
    category: connector.category,
    status: row.status,
    accountLabel: row.accountLabel,
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastTestMessage: row.lastTestMessage,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    allowedUserIds: row.allowedUserIds,
    usesCertificate: row.filledFields.includes("certificate_id"),
    needsProcessNumber: needsProcessNumber(connector.operations),
  };
}

/** Tudo o que a tela "Minhas conexões" mostra. */
export async function listConnections(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
) {
  requireOrganizationPermission(account, organizationId, "integration.read");
  await ensureHubCatalog(ctx.db);
  const [connectors, own, platform, certificates] = await Promise.all([
    ctx.db.query.hubConnectors.findMany({
      where: or(
        isNull(hubConnectors.ownerOrganizationId),
        eq(hubConnectors.ownerOrganizationId, organizationId),
      ),
      orderBy: asc(hubConnectors.name),
    }),
    ctx.db.query.hubConnections.findMany({
      where: eq(hubConnections.organizationId, organizationId),
    }),
    ctx.db.query.hubConnections.findMany({
      where: isNull(hubConnections.organizationId),
      columns: { connectorId: true },
    }),
    listCertificates(ctx, account, organizationId),
  ]);
  const byConnector = new Map(own.map((row) => [row.connectorId, row]));
  const apps = new Set(platform.map((row) => row.connectorId));
  const known = new Set(connectors.map((row) => row.key));
  return {
    connections: connectors.flatMap((row) => {
      const connection = byConnector.get(row.id);
      return connection ? [serialize(row, connection)] : [];
    }),
    available: [
      ...connectors
        .filter((row) => isSelfService(row) && !byConnector.has(row.id))
        .map((row) => ({
          key: row.key,
          name: row.name,
          category: row.category as string,
          purpose: row.purpose,
          limitations: row.limitations,
          officialUrl: row.officialUrl,
          fields: row.auth.fields,
          needsProcessNumber: needsProcessNumber(row.operations),
          acceptsCertificate: row.auth.fields.some((field) => field.key === "pfx_base64"),
          /** Login com um toque. `ready` = o Admin já cadastrou o aplicativo do provedor. */
          oauth: OAUTH_PROVIDERS[row.key] ? { ready: apps.has(row.id) } : null,
        })),
      ...COURT_PRESETS.filter((court) => !known.has(court.key)).map((court) => {
        const model = connectors.find((row) => row.key === court.system);
        return {
          key: court.key,
          name: court.name,
          category: "judicial",
          purpose: court.queryOnly ? "Consulta processual." : "Consulta e peticionamento.",
          limitations: court.access,
          officialUrl: court.source,
          fields: model?.auth.fields ?? [],
          needsProcessNumber: true,
          acceptsCertificate: true,
          oauth: null,
        };
      }),
    ],
    certificates: certificates.items,
  };
}

export async function connect(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  key: string,
  input: ConnectInput,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, CREDENTIAL);
  const connector = await loadOrCreate(ctx, key, organizationId, meta);
  assertConnectable(connector);
  if (needsProcessNumber(connector.operations) && !input.processNumber) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um processo em que você atua neste tribunal. Ele só é lido, para provar o acesso.",
    );
  }
  // O certificado guardado em Minhas conexões ocupa o lugar do arquivo e da senha.
  const stored: Record<string, string> = checkCredentials(
    connector,
    input.credentials,
    input.certificateId ? ["pfx_base64", "pfx_password"] : [],
  );
  if (input.certificateId) stored.certificate_id = input.certificateId;
  const result = await runTest(
    ctx,
    account,
    organizationId,
    connector,
    stored,
    input.processNumber,
  );
  const row = await save(ctx, account, organizationId, connector, stored, result);
  await audit(ctx, account, organizationId, connector, "connected", meta, { ok: result.ok });
  return { connection: serialize(connector, row), ...result };
}

export async function retest(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  key: string,
  processNumber: string | undefined,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, CREDENTIAL);
  const connector = await loadConnectorForOrganization(ctx.db, key, organizationId);
  assertConnectable(connector);
  const current = await findConnection(ctx.db, connector.id, organizationId);
  if (!current) throw new AppError("NOT_FOUND", "Conexão não encontrada.");
  if (needsProcessNumber(connector.operations) && !processNumber) {
    throw new AppError("VALIDATION_ERROR", "Informe um processo em que você atua neste tribunal.");
  }
  const stored = await openSecret<Record<string, string>>(ctx, current.secretReference);
  const result = await runTest(ctx, account, organizationId, connector, stored, processNumber);
  const [row] = await ctx.db
    .update(hubConnections)
    .set({
      status: result.ok ? "active" : "failed",
      lastTestedAt: new Date(),
      lastTestMessage: result.message.slice(0, 500),
      updatedAt: new Date(),
    })
    .where(eq(hubConnections.id, current.id))
    .returning();
  await audit(ctx, account, organizationId, connector, "retested", meta, { ok: result.ok });
  return { connection: serialize(connector, row!), ...result };
}

/** Define quem da organização pode usar esta conta. */
export async function setAccess(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  key: string,
  allowedUserIds: string[] | null,
  meta: RequestMeta,
) {
  requireOrganizationPermission(account, organizationId, CREDENTIAL);
  if (allowedUserIds) await assertMembers(ctx.db, organizationId, allowedUserIds);
  const connector = await loadConnectorForOrganization(ctx.db, key, organizationId);
  const [row] = await ctx.db
    .update(hubConnections)
    .set({ allowedUserIds, updatedAt: new Date() })
    .where(
      and(
        eq(hubConnections.connectorId, connector.id),
        eq(hubConnections.organizationId, organizationId),
      ),
    )
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Conexão não encontrada.");
  await audit(ctx, account, organizationId, connector, "access_changed", meta, {
    people: allowedUserIds?.length ?? "all",
  });
  return { connection: serialize(connector, row) };
}

// ------------------------------------------------------------- login autorizado (OAuth)

const STATE_TTL_MS = 10 * 60_000;
type State = { o: string; u: string; k: string; e: number; n: string };

const redirectUri = (ctx: HubContext) =>
  `${ctx.deps.webOrigin.replace(/\/+$/, "")}/app/conexoes/autorizado`;
/** Derivado do estado: não precisa ser guardado e só o servidor sabe calcular. */
const verifierOf = (ctx: HubContext, nonce: string) => ctx.hash(`pkce:${nonce}`);

export async function startOAuth(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  key: string,
) {
  requireOrganizationPermission(account, organizationId, CREDENTIAL);
  const provider = OAUTH_PROVIDERS[key];
  if (!provider) throw new AppError("NOT_FOUND", "Esta integração não usa login autorizado.");
  const connector = await loadConnectorForOrganization(ctx.db, key, organizationId);
  assertConnectable(connector);
  const app = await findConnection(ctx.db, connector.id, null);
  if (!app || !ctx.deps.appEncryptionKey) {
    throw new AppError(
      "NOT_CONFIGURED",
      `O login com ${connector.name} ainda não foi liberado pelo VerasJuris.`,
    );
  }
  const { client_id } = await openSecret<{ client_id: string }>(ctx, app.secretReference);
  const nonce = randomBytes(16).toString("hex");
  const payload = Buffer.from(
    JSON.stringify({
      o: organizationId,
      u: account.user.id,
      k: key,
      e: Date.now() + STATE_TTL_MS,
      n: nonce,
    } satisfies State),
  ).toString("base64url");
  const url = new URL(provider.authorizeUrl);
  for (const [name, value] of Object.entries({
    client_id,
    redirect_uri: redirectUri(ctx),
    response_type: "code",
    scope: provider.scope,
    state: `${payload}.${ctx.hash(`oauth:${payload}`)}`,
    code_challenge: createHash("sha256").update(verifierOf(ctx, nonce)).digest("base64url"),
    code_challenge_method: "S256",
    ...provider.extra,
  })) {
    url.searchParams.set(name, value);
  }
  return { url: url.toString() };
}

function readState(ctx: HubContext, value: string): State {
  const [payload = "", signature = ""] = value.split(".");
  const expected = Buffer.from(ctx.hash(`oauth:${payload}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new AppError("VALIDATION_ERROR", "Autorização inválida. Comece a conexão de novo.");
  }
  const state = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as State;
  if (state.e < Date.now()) {
    throw new AppError("VALIDATION_ERROR", "A autorização expirou. Comece a conexão de novo.");
  }
  return state;
}

export async function completeOAuth(
  ctx: HubContext,
  account: SessionAccount,
  input: { state: string; code: string },
  meta: RequestMeta,
) {
  const state = readState(ctx, input.state);
  // Quem volta do provedor precisa ser quem começou, na mesma sessão.
  if (state.u !== account.user.id) {
    throw new AppError("AUTHORIZATION_ERROR", "Esta autorização é de outro usuário.");
  }
  requireOrganizationPermission(account, state.o, CREDENTIAL);
  const provider = OAUTH_PROVIDERS[state.k];
  const connector = await loadConnectorForOrganization(ctx.db, state.k, state.o);
  assertConnectable(connector);
  const app = await findConnection(ctx.db, connector.id, null);
  if (!provider || !app) throw new AppError("NOT_CONFIGURED", "Login autorizado indisponível.");
  const { client_id, client_secret } = await openSecret<Record<string, string>>(
    ctx,
    app.secretReference,
  );
  const response = await ctx
    .transport({
      method: "POST",
      url: provider.tokenUrl,
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        client_id: client_id ?? "",
        client_secret: client_secret ?? "",
        redirect_uri: redirectUri(ctx),
        code_verifier: verifierOf(ctx, state.n),
      }).toString(),
      timeoutMs: 15_000,
    })
    .catch(() => null);
  let refreshToken = "";
  try {
    const answer = JSON.parse(response?.body ?? "{}") as { refresh_token?: unknown };
    if (response?.status === 200 && typeof answer.refresh_token === "string") {
      refreshToken = answer.refresh_token;
    }
  } catch {
    refreshToken = "";
  }
  if (!refreshToken) {
    throw new AppError(
      "EXTERNAL_SERVICE_ERROR",
      `${connector.name} não concluiu a autorização. Tente conectar de novo.`,
    );
  }
  const stored = { oauth_app: "platform", refresh_token: refreshToken };
  const result = await runTest(ctx, account, state.o, connector, stored, undefined);
  const row = await save(ctx, account, state.o, connector, stored, result);
  await audit(ctx, account, state.o, connector, "connected", meta, { ok: result.ok, oauth: true });
  return { connection: serialize(connector, row), ...result };
}

/** Admin: aplicativo do VerasJuris cadastrado no Google, na Microsoft ou no Dropbox. */
export async function saveOAuthApp(
  ctx: HubContext,
  account: SessionAccount,
  key: string,
  input: { clientId: string; clientSecret: string },
  meta: RequestMeta,
) {
  requireHubManager(account);
  if (!OAUTH_PROVIDERS[key]) {
    throw new AppError("CONFLICT", "Esta integração não usa login autorizado.");
  }
  await ensureHubCatalog(ctx.db);
  const connector = await ctx.db.query.hubConnectors.findFirst({
    where: eq(hubConnectors.key, key),
  });
  if (!connector || !isCallable(connector)) throw new AppError("NOT_FOUND", "Não encontrada.");
  const values = {
    secretReference: await sealSecret(ctx, {
      client_id: input.clientId,
      client_secret: input.clientSecret,
    }),
    filledFields: ["client_id", "client_secret"],
    createdByUserId: account.user.id,
    updatedAt: new Date(),
  };
  await ctx.db
    .insert(hubConnections)
    .values({ connectorId: connector.id, organizationId: null, ...values })
    .onConflictDoUpdate({
      target: [hubConnections.connectorId],
      targetWhere: sql`${hubConnections.organizationId} is null`,
      set: values,
    });
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId: null,
    action: "integration_hub.oauth_app_saved",
    resourceType: "hub_connector",
    resourceId: connector.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { connector: key },
  });
  return { ready: true, redirectUri: redirectUri(ctx) };
}

async function audit(
  ctx: HubContext,
  account: SessionAccount,
  organizationId: string,
  connector: HubConnector,
  action: string,
  meta: RequestMeta,
  after: Record<string, unknown>,
) {
  await recordAudit(ctx.db, {
    actorUserId: account.user.id,
    organizationId,
    action: `integration_hub.${action}`,
    resourceType: "hub_connector",
    resourceId: connector.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { connector: connector.key, ...after },
  });
}
