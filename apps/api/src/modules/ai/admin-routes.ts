import { recordAudit } from "@verasjuris/audit";
import { aiSettingsSchema, parseInput } from "@verasjuris/validation";
import type { FastifyInstance } from "fastify";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { lastAiDiagnostic, runAiDiagnostic } from "./diagnostic.js";
import { lastAiProof, runAiProof } from "./proof.js";
import { aiReport, saveAiSettings } from "./governor.js";

export async function registerAiAdminRoutes(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const root = "/platform/ai";
  const view = async () => {
    const [report, diagnostic, proof] = await Promise.all([
      aiReport(deps.db),
      lastAiDiagnostic(deps.db),
      lastAiProof(deps.db),
    ]);
    return { report, diagnostic, proof, configured: Boolean(deps.studio) };
  };

  app.post(
    `${root}/proof`,
    { config: { rateLimit: { max: 2, timeWindow: "10 minutes" } } },
    async (request) => {
      const account = await requireAccount(deps, request);
      requirePlatformPermission(account, "platform.ai.admin");
      await runAiProof({ db: deps.db, studio: deps.studio ?? null }, account.user.id);
      return view();
    },
  );

  app.get(root, async (request) => {
    requirePlatformPermission(await requireAccount(deps, request), "platform.ai.admin");
    return view();
  });

  app.put(root, async (request) => {
    const account = await requireAccount(deps, request);
    requirePlatformPermission(account, "platform.ai.admin");
    const settings = parseInput(aiSettingsSchema, request.body);
    const { report: before } = await view();
    await saveAiSettings(deps.db, settings, account.user.id);
    await recordAudit(deps.db, {
      actorUserId: account.user.id,
      action: "platform.ai_settings_updated",
      resourceType: "platform_settings",
      requestId: meta(request).requestId,
      ip: meta(request).ip,
      source: "api",
      before: before.settings as unknown as Record<string, unknown>,
      after: settings as unknown as Record<string, unknown>,
    });
    return view();
  });

  app.post(
    `${root}/check`,
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (request) => {
      const account = await requireAccount(deps, request);
      requirePlatformPermission(account, "platform.ai.admin");
      await runAiDiagnostic(
        { db: deps.db, gateway: deps.aiGateway!, apiKey: process.env.OPENAI_API_KEY?.trim() },
        account.user.id,
      );
      return view();
    },
  );
}
