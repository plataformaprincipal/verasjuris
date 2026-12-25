import { createHash, createHmac } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import {
  INTEGRATION_CATALOG,
  NotConfiguredKeyManagementProvider,
  secureHubTransport,
  SHARED_PLATFORM_CREDENTIAL,
  type HubTransport,
} from "@verasjuris/ai";
import { hubConnections, hubConnectors, type AppDatabase } from "@verasjuris/database";
import type { SessionAccount } from "@verasjuris/auth";
import { createSecretReferenceCodec, type SecretReferenceCodec } from "@verasjuris/security";
import {
  AppError,
  CALLABLE_ACCESS_MODES,
  type IntegrationConnectorStatus,
} from "@verasjuris/types";
import { and, eq, isNull, ne } from "drizzle-orm";
import type { ApiDeps } from "../auth/routes.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";

export type HubConnector = typeof hubConnectors.$inferSelect;

/** Pessoa logada ou a rotina diária do próprio sistema. */
export type HubActor = SessionAccount | "system";
export const actorId = (actor: HubActor) => (actor === "system" ? null : actor.user.id);
export function requireHubManager(actor: HubActor): void {
  if (actor !== "system") requirePlatformPermission(actor, "platform.integrations.manage");
}

export type HubContext = {
  db: AppDatabase;
  deps: ApiDeps;
  transport: HubTransport;
  /** FEATURE_EXTERNAL_INTEGRATIONS: desligada, nenhuma chamada externa sai. */
  liveCalls: boolean;
  /** Consulta real de prova dos módulos próprios; devolve o que foi comprovado. */
  nativeProbes: Record<string, () => Promise<string>>;
  /** Registros TXT do DNS, para provar de quem é um domínio. */
  resolveTxt: (name: string) => Promise<string[][]>;
  secrets: SecretReferenceCodec;
  hash: (value: string) => string;
};

export type HubOptions = {
  transport?: HubTransport;
  liveCalls?: boolean;
  resolveTxt?: HubContext["resolveTxt"];
  nativeProbes?: Record<string, () => Promise<string>>;
};

export function createHubContext(deps: ApiDeps, options: HubOptions = {}): HubContext {
  const flag = process.env.FEATURE_EXTERNAL_INTEGRATIONS?.trim().toLowerCase();
  const key = deps.appEncryptionKey?.trim();
  return {
    db: deps.db,
    deps,
    transport: options.transport ?? secureHubTransport,
    liveCalls: options.liveCalls ?? (flag === "1" || flag === "true"),
    resolveTxt: options.resolveTxt ?? resolveTxt,
    nativeProbes: options.nativeProbes ?? {},
    secrets: createSecretReferenceCodec({
      kms: deps.keyManagementProvider ?? new NotConfiguredKeyManagementProvider(),
      appEncryptionKey: deps.appEncryptionKey,
    }),
    hash: (value) =>
      key
        ? createHmac("sha256", key).update(value).digest("hex")
        : createHash("sha256").update(value).digest("hex"),
  };
}

/** Cifra ou recusa: sem chave configurada nada sensível é gravado. */
export async function sealSecret(ctx: HubContext, value: unknown): Promise<string> {
  try {
    return await ctx.secrets.encryptToReference(JSON.stringify(value));
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_CONFIGURED") {
      throw new AppError(
        "NOT_CONFIGURED",
        "A chave de criptografia da plataforma ainda não foi configurada. Nada foi salvo nem enviado.",
      );
    }
    throw error;
  }
}

export async function openSecret<T>(ctx: HubContext, reference: string): Promise<T> {
  return JSON.parse(await ctx.secrets.decryptFromReference(reference)) as T;
}

const seeded = new WeakMap<AppDatabase, Promise<void>>();

async function syncCatalog(db: AppDatabase): Promise<void> {
  await db
    .insert(hubConnectors)
    .values(INTEGRATION_CATALOG.map((item) => ({ ...item, source: "catalog" as const })))
    .onConflictDoNothing({ target: hubConnectors.key });
  // Módulo próprio não tem definição editável: quem fornece a credencial vem sempre do catálogo.
  for (const { key, auth, credentialScope, docsUrl, nativePath } of INTEGRATION_CATALOG) {
    if (!nativePath) continue;
    await db
      .update(hubConnectors)
      .set({ auth, credentialScope, docsUrl })
      .where(and(eq(hubConnectors.key, key), ne(hubConnectors.credentialScope, credentialScope)));
  }
  // Uma versão nova do catálogo só alcança o que ninguém editou, testou ou ativou.
  const untouched = await db.query.hubConnectors.findMany({
    where: and(
      eq(hubConnectors.source, "catalog"),
      eq(hubConnectors.status, "structured"),
      eq(hubConnectors.updatedAt, hubConnectors.createdAt),
    ),
  });
  const stored = new Map(untouched.map((row) => [row.key, row]));
  for (const item of INTEGRATION_CATALOG) {
    const row = stored.get(item.key);
    if (!row || Object.keys(row.operationTests).length > 0) continue;
    const fields = Object.keys(item) as Array<keyof typeof item>;
    if (fields.every((field) => sameJson(item[field], row[field]))) continue;
    await db.update(hubConnectors).set(item).where(eq(hubConnectors.id, row.id));
  }
}

/** O jsonb não preserva a ordem das chaves: compara o conteúdo. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, node: unknown) =>
    node && typeof node === "object" && !Array.isArray(node)
      ? Object.fromEntries(Object.entries(node).sort(([a], [b]) => (a < b ? -1 : 1)))
      : node,
  );
}

export const sameJson = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);

export function ensureHubCatalog(db: AppDatabase): Promise<void> {
  let task = seeded.get(db);
  if (!task) {
    task = syncCatalog(db);
    seeded.set(db, task);
    task.catch(() => seeded.delete(db));
  }
  return task;
}

export function isCallable(connector: Pick<HubConnector, "accessMode">): boolean {
  return CALLABLE_ACCESS_MODES.includes(connector.accessMode);
}

/** A própria pessoa conecta a conta dela, sem esperar o Admin. "Indisponível" pausa tudo. */
export function isSelfService(connector: HubConnector): boolean {
  return (
    isCallable(connector) &&
    !connector.nativePath &&
    connector.status !== "unavailable" &&
    ["organization", "either"].includes(connector.credentialScope) &&
    connector.baseUrl !== null &&
    connector.operations.length > 0 &&
    connector.auth.fields.length > 0
  );
}

/** Homologada pelo Admin para todos ou ativada pela conexão da própria organização. */
export function isOperationAvailable(
  connector: HubConnector,
  operationKey: string,
  connection: { status: string } | null | undefined,
): boolean {
  if (connector.status === "operational" && connector.operationTests[operationKey]) return true;
  return connection?.status === "active" && isSelfService(connector);
}

/** O que falta para o conector sair de "estruturado". Vazio = configurado. */
export function missingConfiguration(
  connector: HubConnector,
  hasPlatformCredential: boolean,
): string[] {
  if (connector.nativePath) return [];
  if (!isCallable(connector)) return connector.officialUrl ? [] : ["Endereço oficial"];
  const missing: string[] = [];
  if (!connector.baseUrl) missing.push("Endereço base da API");
  if (connector.operations.length === 0) missing.push("Ao menos uma operação");
  if (connector.credentialScope === "platform" && !hasPlatformCredential) {
    missing.push("Credencial da plataforma");
  }
  if (connector.credentialScope === "none" && connector.auth.type !== "none") {
    missing.push("Definição de quem fornece a credencial");
  }
  return missing;
}

export async function findConnection(
  db: AppDatabase,
  connectorId: string,
  organizationId: string | null,
) {
  return db.query.hubConnections.findFirst({
    where: and(
      eq(hubConnections.connectorId, connectorId),
      organizationId
        ? eq(hubConnections.organizationId, organizationId)
        : isNull(hubConnections.organizationId),
    ),
  });
}

/** Credencial da plataforma, própria ou de um conector que usa a mesma API e a mesma chave. */
export async function findPlatformConnection(db: AppDatabase, connector: HubConnector) {
  const own = await findConnection(db, connector.id, null);
  const sharedKey = SHARED_PLATFORM_CREDENTIAL[connector.key];
  if (own || !sharedKey) return own;
  const source = await db.query.hubConnectors.findFirst({
    where: eq(hubConnectors.key, sharedKey),
  });
  // Só vale enquanto endereço e autenticação forem os mesmos.
  if (!source || source.baseUrl !== connector.baseUrl || !sameJson(source.auth, connector.auth)) {
    return undefined;
  }
  return findConnection(db, source.id, null);
}

/** Estado que o conector merece depois de uma mudança técnica: volta a exigir teste. */
export async function baselineStatus(
  db: AppDatabase,
  connector: HubConnector,
): Promise<IntegrationConnectorStatus> {
  // Módulo próprio só sai de "estruturado" com a prova real.
  if (connector.nativePath) return "structured";
  const platform = await findPlatformConnection(db, connector);
  return missingConfiguration(connector, Boolean(platform)).length === 0
    ? "configured"
    : "structured";
}

/** Chave guardada no Admin para um módulo próprio; null = nenhuma. */
export async function nativePlatformToken(ctx: HubContext, key: string): Promise<string | null> {
  const row = await loadConnector(ctx.db, key);
  const connection = await findConnection(ctx.db, row.id, null);
  if (!connection) return null;
  const { token } = await openSecret<{ token?: string }>(ctx, connection.secretReference);
  return token?.trim() || null;
}

export async function loadConnector(db: AppDatabase, key: string): Promise<HubConnector> {
  await ensureHubCatalog(db);
  const row = await db.query.hubConnectors.findFirst({ where: eq(hubConnectors.key, key) });
  if (!row) throw new AppError("NOT_FOUND", "Integração não encontrada.");
  return row;
}

/** Conector privado de outra organização responde como inexistente. */
export async function loadConnectorForOrganization(
  db: AppDatabase,
  key: string,
  organizationId: string,
): Promise<HubConnector> {
  const row = await loadConnector(db, key);
  if (row.ownerOrganizationId && row.ownerOrganizationId !== organizationId) {
    throw new AppError("NOT_FOUND", "Integração não encontrada.");
  }
  return row;
}

export function checkCredentials(
  connector: HubConnector,
  input: Record<string, string>,
  providedElsewhere: readonly string[] = [],
): Record<string, string> {
  const fields = connector.auth.fields;
  const known = new Set(fields.map((f) => f.key));
  const unknown = Object.keys(input).find((key) => !known.has(key));
  if (unknown)
    throw new AppError("VALIDATION_ERROR", `Campo de credencial desconhecido: ${unknown}.`);
  const out: Record<string, string> = {};
  for (const field of fields) {
    const value = input[field.key]?.trim() ?? "";
    if (value) out[field.key] = value;
    else if (field.required && !providedElsewhere.includes(field.key)) {
      throw new AppError("VALIDATION_ERROR", `Informe ${field.label}.`);
    }
  }
  if (Object.keys(out).length === 0) {
    throw new AppError("VALIDATION_ERROR", "Esta integração não usa credenciais.");
  }
  return out;
}
