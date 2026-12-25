import type {
  AIGateway,
  AsaasCommerce,
  OpenAIStudio,
  AuctionBidProvider,
  DatajudProvider,
  AuctionProvider,
  CitationEngine,
  CNISProvider,
  ESocialProvider,
  FederalTaxProvider,
  FGTSProvider,
  LaborCourtProvider,
  MunicipalTaxProvider,
  StateTaxProvider,
  TaxDebtProvider,
  TaxFilingProvider,
  ConflictCheckProvider,
  ContractManagementProvider,
  ElectoralDataProvider,
  EnvironmentalDataProvider,
  OABVerificationProvider,
  CPFVerificationProvider,
  DocumentVerificationProvider,
  BiometricVerificationProvider,
  FeeTableProvider,
  FiscalDocumentProvider,
  BillingProvider,
  PaymentProvider,
  PayoutProvider,
  BankingProvider,
  TaxWithholdingProvider,
  CustomDomainProvider,
  DebtCollectionProvider,
  LicenseProvider,
  PaymentDisputeProvider,
  ReconciliationProvider,
  RegistryProvider,
  SignatureProvider,
  VideoConferenceProvider,
  OCRProvider,
  PublicOpportunityProvider,
  ResearchGateway,
  SocialSecurityProvider,
  TimeTrackingImportProvider,
  EmailProvider as CommunicationEmailProvider,
  PushProvider,
  SmsProvider,
  WhatsAppProvider,
  BIProvider,
  AnalyticsWarehouseProvider,
  IssueTrackerProvider,
  DeploymentProvider,
  WorkflowWebhookProvider,
  ProviderRegistry,
  CourtIntegrationProvider,
  KeyManagementProvider,
  ObservabilityProvider,
  StatusPageProvider,
  BackupProvider,
  TranslationProvider,
  SSOProvider,
  SCIMProvider,
} from "@verasjuris/ai";
import { isCustomerOrigin } from "../corporate/brand-lookup.js";
import {
  authorizeAccess,
  findSession,
  toPublicSession,
  type SessionAccount,
} from "@verasjuris/auth";
import type { AppDatabase } from "@verasjuris/database";
import type { EmailProvider } from "@verasjuris/email";
import type { InProcessEventBus, JobQueue } from "@verasjuris/events";
import { type MemoryRateLimiter, SESSION_COOKIE, SESSION_TTL_MS } from "@verasjuris/security";
import type { HolidayCalendarProvider, NotificationProvider } from "@verasjuris/notifications";
import type { MalwareScannerProvider, StorageProvider } from "@verasjuris/storage";
import { AppError, type PermissionKey } from "@verasjuris/types";
import {
  changePasswordSchema,
  confirmTokenSchema,
  emailOnlySchema,
  loginSchema,
  onboardingRegisterSchema,
  parseInput,
  passwordResetConfirmSchema,
  registerSchema,
  updateProfileSchema,
  uuidSchema,
  verifyLoginCodeSchema,
} from "@verasjuris/validation";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  changePassword,
  confirmEmailVerification,
  confirmPasswordReset,
  getAccountProfile,
  listSessions,
  loginAccount,
  logoutAccount,
  registerAccount,
  requestEmailVerification,
  requestPasswordReset,
  revokeOtherOwnSessions,
  revokeOwnSession,
  updateProfile,
  verifyLoginCode,
  type AuthEmailContext,
  type RequestMeta,
} from "./service.js";

export type ApiDeps = {
  db: AppDatabase;
  events: InProcessEventBus;
  rateLimiter: MemoryRateLimiter;
  secureCookies: boolean;
  email: EmailProvider;
  /** Segredo Svix Resend; ausente desabilita webhook de entrega. */
  resendWebhookSecret?: string;
  webOrigin: string;
  storage?: StorageProvider;
  malwareScanner?: MalwareScannerProvider;
  documentMaxUploadBytes?: number;
  notifications?: NotificationProvider;
  holidays?: HolidayCalendarProvider;
  /** Consulta processual do CNJ, com a chave atual do Admin. */
  datajud?: () => Promise<DatajudProvider | null>;
  /** Toda IA passa pelo gateway; ausente = NOT_CONFIGURED. */
  aiGateway?: AIGateway;
  /** OCR é opcional; ausente = NOT_CONFIGURED (nunca simulado). */
  ocrProvider?: OCRProvider;
  /** Fonte externa de oportunidades públicas; ausente = NOT_CONFIGURED (cadastro manual segue ativo). */
  publicOpportunityProvider?: PublicOpportunityProvider;
  /** Pesquisa jurídica via fontes verificáveis; ausente = NOT_CONFIGURED (catálogo local vazio ok). */
  researchGateway?: ResearchGateway;
  /** Motor de citação; ausente = CitationEngine padrão (nunca marca verified sozinho). */
  citationEngine?: CitationEngine;
  /** Fonte externa de leilões; ausente = NOT_CONFIGURED (cadastro manual segue ativo). */
  auctionProvider?: AuctionProvider;
  /** Lance eletrônico; ausente = NOT_CONFIGURED (API nunca afirma que o usuário está dando lance). */
  auctionBidProvider?: AuctionBidProvider;
  /** eSocial; ausente = NOT_CONFIGURED. */
  eSocialProvider?: ESocialProvider;
  /** FGTS; ausente = NOT_CONFIGURED (nunca saldo oficial). */
  fgtsProvider?: FGTSProvider;
  /** Tribunal trabalhista; ausente = NOT_CONFIGURED (sem scraping). */
  laborCourtProvider?: LaborCourtProvider;
  /** Importação de ponto; ausente = NOT_CONFIGURED (cadastro manual ativo). */
  timeTrackingImportProvider?: TimeTrackingImportProvider;
  /** Dados oficiais previdenciários; ausente = NOT_CONFIGURED (cadastro/import manual segue ativo). */
  socialSecurityProvider?: SocialSecurityProvider;
  /** CNIS externo; ausente = NOT_CONFIGURED (importação manual estruturada segue ativa). */
  cnisProvider?: CNISProvider;
  /** Dados tributários federais; ausente = NOT_CONFIGURED (cadastro manual segue ativo). */
  federalTaxProvider?: FederalTaxProvider;
  /** Dados tributários estaduais; ausente = NOT_CONFIGURED. */
  stateTaxProvider?: StateTaxProvider;
  /** Dados tributários municipais; ausente = NOT_CONFIGURED. */
  municipalTaxProvider?: MunicipalTaxProvider;
  /** Certidões/dívida ativa; ausente = NOT_CONFIGURED. */
  taxDebtProvider?: TaxDebtProvider;
  /** Declarações/obrigações acessórias; ausente = NOT_CONFIGURED. */
  taxFilingProvider?: TaxFilingProvider;
  /** Assinatura eletrônica; ausente = NOT_CONFIGURED (registro manual ativo). */
  signatureProvider?: SignatureProvider;
  /** CLM externo; ausente = NOT_CONFIGURED. */
  contractManagementProvider?: ContractManagementProvider;
  electoralDataProvider?: ElectoralDataProvider;
  environmentalDataProvider?: EnvironmentalDataProvider;
  registryProvider?: RegistryProvider;
  paymentProvider?: PaymentProvider;
  /** NFS-e/NF-e; ausente = NOT_CONFIGURED (nunca inventa autorização). */
  fiscalDocumentProvider?: FiscalDocumentProvider;
  /** Assinaturas externas (Asaas etc.); ausente = NOT_CONFIGURED. */
  billingProvider?: BillingProvider;
  /** Cobranças da plataforma no Asaas; nulo enquanto faltar configuração. */
  asaas?: AsaasCommerce | null;
  /** OpenAI com ferramentas, imagem e voz; nulo com a IA desligada. */
  studio?: OpenAIStudio | null;
  /** Repasses externos; ausente = NOT_CONFIGURED (nunca marca PAID). */
  payoutProvider?: PayoutProvider;
  /** Contas/extratos bancários; ausente = NOT_CONFIGURED. */
  bankingProvider?: BankingProvider;
  /** Retenção tributária oficial; ausente = NOT_CONFIGURED. */
  taxWithholdingProvider?: TaxWithholdingProvider;
  /** Domínio white-label; ausente = NOT_CONFIGURED. */
  customDomainProvider?: CustomDomainProvider;
  /** Cobrança externa; ausente = NOT_CONFIGURED. */
  debtCollectionProvider?: DebtCollectionProvider;
  /** License server externo; ausente = NOT_CONFIGURED. */
  licenseProvider?: LicenseProvider;
  /** Chargeback/disputa PSP; ausente = NOT_CONFIGURED (nunca finge won/lost). */
  paymentDisputeProvider?: PaymentDisputeProvider;
  /** Conciliação / import de extrato; ausente = NOT_CONFIGURED. */
  reconciliationProvider?: ReconciliationProvider;
  oabVerificationProvider?: OABVerificationProvider;
  cpfVerificationProvider?: CPFVerificationProvider;
  documentVerificationProvider?: DocumentVerificationProvider;
  biometricVerificationProvider?: BiometricVerificationProvider;
  feeTableProvider?: FeeTableProvider;
  conflictCheckProvider?: ConflictCheckProvider;
  videoConferenceProvider?: VideoConferenceProvider;
  communicationEmailProvider?: CommunicationEmailProvider;
  communicationSmsProvider?: SmsProvider;
  communicationWhatsappProvider?: WhatsAppProvider;
  communicationPushProvider?: PushProvider;
  /** BI externo; ausente = NOT_CONFIGURED. */
  biProvider?: BIProvider;
  /** Warehouse analítico; ausente = NOT_CONFIGURED. */
  warehouseProvider?: AnalyticsWarehouseProvider;
  /** Issue tracker (Jira/GitHub/Linear); ausente = NOT_CONFIGURED. */
  issueTrackerProvider?: IssueTrackerProvider;
  /** Deployment/CI; ausente = NOT_CONFIGURED. */
  deploymentProvider?: DeploymentProvider;
  /** Webhook externo de workflow; ausente = NOT_CONFIGURED. */
  workflowWebhookProvider?: WorkflowWebhookProvider;
  providerRegistry?: ProviderRegistry;
  courtIntegrationProvider?: CourtIntegrationProvider;
  keyManagementProvider?: KeyManagementProvider;
  observabilityProvider?: ObservabilityProvider;
  statusPageProvider?: StatusPageProvider;
  backupProvider?: BackupProvider;
  translationProvider?: TranslationProvider;
  ssoProvider?: SSOProvider;
  scimProvider?: SCIMProvider;
  jobQueue?: JobQueue;
  /** Fallback local para criptografia de campo (MFA) quando KMS NOT_CONFIGURED. */
  appEncryptionKey?: string | null;
};

function meta(request: FastifyRequest): RequestMeta {
  const forwarded = request.ip?.replace(/[\r\n]/g, "").slice(0, 64);
  const userAgentHeader = request.headers["user-agent"];
  const userAgent = Array.isArray(userAgentHeader) ? userAgentHeader[0] : userAgentHeader;
  return {
    requestId: request.id,
    ip: forwarded || null,
    userAgent: userAgent?.replace(/[\r\n]/g, "").slice(0, 200) ?? null,
  };
}

/** De onde a pessoa está usando o sistema: o endereço oficial ou o da empresa dela, já provado. */
export async function requestOrigin(deps: ApiDeps, request: FastifyRequest): Promise<string> {
  const origin = request.headers.origin;
  return origin && (await isCustomerOrigin(deps.db, origin)) ? origin : deps.webOrigin;
}

async function emailContext(deps: ApiDeps, request: FastifyRequest): Promise<AuthEmailContext> {
  return { provider: deps.email, webOrigin: await requestOrigin(deps, request) };
}

function cookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  };
}

export async function readAccount(
  deps: ApiDeps,
  request: FastifyRequest,
): Promise<SessionAccount | null> {
  const token = request.cookies[SESSION_COOKIE];
  if (!token) return null;
  return findSession(deps.db, token);
}

export async function requireAccount(
  deps: ApiDeps,
  request: FastifyRequest,
): Promise<SessionAccount> {
  const account = await readAccount(deps, request);
  if (!account) {
    throw new AppError(
      "AUTHENTICATION_ERROR",
      "Entre para continuar. Nenhuma alteração foi feita.",
    );
  }
  return account;
}

export function requireOrganizationPermission(
  account: SessionAccount,
  organizationId: string,
  permission: PermissionKey,
): SessionAccount["memberships"][number] {
  const membership =
    account.memberships.find((item) => item.organizationId === organizationId) ?? null;
  const decision = authorizeAccess({
    membership: membership
      ? {
          status: membership.membershipStatus,
          organizationStatus: membership.organizationStatus,
          permissions: membership.permissions,
          roles: membership.roles,
        }
      : null,
    required: permission,
  });
  if (!decision.ok) {
    throw new AppError(decision.code, decision.message);
  }
  if (!membership) {
    throw new AppError("NOT_FOUND", "Não encontramos este recurso no seu acesso.");
  }
  return membership;
}

export function setSessionCookie(reply: FastifyReply, token: string, secure: boolean): void {
  reply.setCookie(SESSION_COOKIE, token, cookieOptions(secure));
}

export async function registerAuthRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  app.post("/auth/register", async (request, reply) => {
    const limit = deps.rateLimiter.consume(
      `register:${meta(request).ip ?? "unknown"}`,
      10,
      15 * 60 * 1000,
    );
    if (!limit.allowed) {
      reply.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(
        "RATE_LIMIT",
        "Houve tentativas demais em pouco tempo. Aguarde alguns minutos. Nenhuma conta foi criada.",
      );
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const registerInput =
      typeof body.persona === "string"
        ? { mode: "onboarding" as const, ...parseInput(onboardingRegisterSchema, body) }
        : { mode: "legacy" as const, ...parseInput(registerSchema, body) };
    const result = await registerAccount(
      deps.db,
      registerInput,
      meta(request),
      deps.events,
      await emailContext(deps, request),
    );
    setSessionCookie(reply, result.token, deps.secureCookies);
    return reply.status(201).send({
      status: result.status,
      account: result.account,
      redirectTo: result.redirectTo,
      emailVerified: result.emailVerified,
      emailDelivery: result.emailDelivery,
      message: result.message,
    });
  });

  app.post("/auth/login", async (request, reply) => {
    const body = parseInput(loginSchema, request.body ?? {});
    const limit = deps.rateLimiter.consume(`login:${body.email}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      reply.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(
        "RATE_LIMIT",
        "Houve tentativas demais em pouco tempo. Aguarde alguns minutos. Nenhuma sessão foi aberta.",
      );
    }
    const result = await loginAccount(
      deps.db,
      body,
      meta(request),
      deps.events,
      await emailContext(deps, request),
    );
    if (result.status === "code_required") {
      const { challenge, sentTo, expiresInMinutes } = result;
      return reply.send({ codeRequired: { challenge, sentTo, expiresInMinutes } });
    }
    setSessionCookie(reply, result.token, deps.secureCookies);
    return reply.send({ account: result.account });
  });

  app.post("/auth/login/verify", async (request, reply) => {
    const body = parseInput(verifyLoginCodeSchema, request.body ?? {});
    const result = await verifyLoginCode(deps.db, body, meta(request), deps.events);
    setSessionCookie(reply, result.token, deps.secureCookies);
    return reply.send({ account: result.account });
  });

  app.post("/auth/logout", async (request, reply) => {
    const account = await readAccount(deps, request);
    await logoutAccount(deps.db, account, meta(request));
    reply.clearCookie(SESSION_COOKIE, cookieOptions(deps.secureCookies));
    return reply.status(204).send();
  });

  app.get("/auth/session", async (request, reply) => {
    const account = await readAccount(deps, request);
    if (!account) {
      throw new AppError("AUTHENTICATION_ERROR", "Não há uma sessão ativa.");
    }
    return reply.send({ account: toPublicSession(account) });
  });

  app.post("/auth/email-verification/request", async (request, reply) => {
    const body = parseInput(emailOnlySchema, request.body ?? {});
    const limit = deps.rateLimiter.consume(`email-verify:${body.email}`, 5, 15 * 60 * 1000);
    if (!limit.allowed) {
      reply.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(
        "RATE_LIMIT",
        "Houve tentativas demais em pouco tempo. Aguarde alguns minutos. Nenhuma solicitação foi registrada.",
      );
    }
    const result = await requestEmailVerification(
      deps.db,
      body.email,
      meta(request),
      await emailContext(deps, request),
    );
    return reply.send(result);
  });

  app.post("/auth/email-verification/confirm", async (request, reply) => {
    const body = parseInput(confirmTokenSchema, request.body ?? {});
    const result = await confirmEmailVerification(deps.db, body.token, meta(request));
    return reply.send(result);
  });

  app.post("/auth/password-reset/request", async (request, reply) => {
    const body = parseInput(emailOnlySchema, request.body ?? {});
    const limit = deps.rateLimiter.consume(`password-reset:${body.email}`, 5, 15 * 60 * 1000);
    if (!limit.allowed) {
      reply.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(
        "RATE_LIMIT",
        "Houve tentativas demais em pouco tempo. Aguarde alguns minutos. Nenhuma solicitação foi registrada.",
      );
    }
    const result = await requestPasswordReset(
      deps.db,
      body.email,
      meta(request),
      await emailContext(deps, request),
    );
    return reply.send(result);
  });

  app.post("/auth/password-reset/confirm", async (request, reply) => {
    const body = parseInput(passwordResetConfirmSchema, request.body ?? {});
    const result = await confirmPasswordReset(
      deps.db,
      body,
      meta(request),
      await emailContext(deps, request),
    );
    return reply.send(result);
  });

  app.post("/auth/password/change", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const body = parseInput(changePasswordSchema, request.body ?? {});
    const result = await changePassword(
      deps.db,
      account,
      body,
      meta(request),
      await emailContext(deps, request),
    );
    return reply.send(result);
  });

  app.patch("/account/profile", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const body = parseInput(updateProfileSchema, request.body ?? {});
    const result = await updateProfile(deps.db, account, body, meta(request));
    return reply.send(result);
  });

  app.get("/account/profile", async (request, reply) => {
    const account = await requireAccount(deps, request);
    return reply.send(await getAccountProfile(deps.db, account));
  });

  app.get("/sessions", async (request, reply) => {
    const account = await requireAccount(deps, request);
    return reply.send({ sessions: await listSessions(deps.db, account) });
  });

  app.delete("/sessions/:sessionId", async (request, reply) => {
    const account = await requireAccount(deps, request);
    const params = request.params as { sessionId?: string };
    const sessionId = parseInput(uuidSchema, params.sessionId);
    await revokeOwnSession(deps.db, account, sessionId, meta(request));
    if (sessionId === account.sessionId) {
      reply.clearCookie(SESSION_COOKIE, cookieOptions(deps.secureCookies));
    }
    return reply.status(204).send();
  });

  app.post("/sessions/revoke-others", async (request, reply) => {
    const account = await requireAccount(deps, request);
    await revokeOtherOwnSessions(deps.db, account, meta(request));
    return reply.send({ revoked: true });
  });
}

export { meta };
