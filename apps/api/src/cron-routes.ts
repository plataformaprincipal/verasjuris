import { recheckActive } from "./modules/integration-hub/recheck.js";
import { createHash, timingSafeEqual } from "node:crypto";
import type { DjenProvider, InpiRpiProvider } from "@verasjuris/ai";
import type { AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { notifyAssistedDeadlines } from "./modules/assisted/service.js";
import { captureAllActiveMonitors } from "./modules/court-communications/capture.js";
import { processRpiEdition } from "./modules/inpi/capture.js";
import { notifyExpiringCertificates } from "./modules/integration-hub/certificate-service.js";
import type { HubContext } from "./modules/integration-hub/context.js";
import { homologateNativeConnectors } from "./modules/integration-hub/native-homologation.js";
import { homologatePublicConnectors } from "./modules/integration-hub/public-homologation.js";

const digest = (value: string) => createHash("sha256").update(value).digest();
const BUDGET_MS = 240_000;

/**
 * Rotinas agendadas. Rodam na função de São Paulo e só aceitam o segredo do agendador.
 * Sem monitor cadastrado, a captura não faz nenhuma chamada externa.
 */
export function registerCronRoutes(
  app: FastifyInstance,
  deps: {
    db: AppDatabase;
    secret: string | undefined;
    djen: DjenProvider;
    inpi: InpiRpiProvider;
    hub: HubContext;
    pulse: () => Promise<Record<string, unknown>>;
    platformCheck: () => Promise<Record<string, unknown>>;
  },
): void {
  const authorize = (request: FastifyRequest) => {
    const provided = request.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
    if (!deps.secret || !timingSafeEqual(digest(provided), digest(deps.secret))) {
      throw new AppError("AUTHENTICATION_ERROR", "Rotina não autorizada.");
    }
  };

  app.get("/cron/court-communications", async (request) => {
    authorize(request);
    const { results, skipped } = await captureAllActiveMonitors(deps.db, deps.djen, {
      deadlineAt: Date.now() + BUDGET_MS,
    });
    const failed = results.filter((item) => item.status === "error");
    for (const item of failed) {
      request.log.error({ monitorId: item.monitorId, message: item.message }, "Captura falhou");
    }
    return {
      monitors: results.length,
      created: results.reduce((sum, item) => sum + item.created, 0),
      failed: failed.length,
      skipped,
    };
  });

  app.get("/cron/inpi-rpi", async (request) => {
    authorize(request);
    const result = await processRpiEdition(deps.db, deps.inpi);
    if (result.status === "error") request.log.error({ message: result.message }, "RPI falhou");
    return result;
  });

  /** A cada cinco minutos: urgências, avisos da API, ambientes e domínios de clientes. */
  app.get("/cron/pulse", async (request) => {
    authorize(request);
    const result = await deps.pulse();
    request.log.info(result, "Rotina de cinco minutos");
    return result;
  });

  /** Asaas, pagamentos sem aviso e IA. Só leitura, exceto liberar pagamento já feito. */
  app.get("/cron/platform-check", async (request) => {
    authorize(request);
    const result = await deps.platformCheck();
    request.log.info(result, "Conferência da plataforma");
    return result;
  });

  /** Tenta ligar o que ainda não está no ar e confere, uma vez por dia, o que já está. */
  app.get("/cron/hub-retest", async (request) => {
    authorize(request);
    const meta = { requestId: String(request.id), ip: null, userAgent: null };
    // Avisos primeiro: uma fonte lenta não pode atrasar um prazo.
    const notified = {
      certificatesNotified: await notifyExpiringCertificates(deps.db),
      deadlinesNotified: await notifyAssistedDeadlines(deps.db),
    };
    const native = await homologateNativeConnectors(deps.hub, "system", meta, true);
    const open = await homologatePublicConnectors(deps.hub, "system", meta);
    const items = [...native.items, ...open.items].filter(
      (item) => item.result !== "already_active",
    );
    for (const { key, result, detail } of items)
      request.log.info({ key, result, detail }, "Reteste");
    const watch = await recheckActive(deps.hub, meta);
    request.log.info(watch, "Vigia das integrações");
    return {
      items,
      watch,
      ...notified,
    };
  });
}
