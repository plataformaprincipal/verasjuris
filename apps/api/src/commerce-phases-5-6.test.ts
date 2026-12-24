import {
  aiCreditTransactions,
  aiCreditWallets,
  organizationCommercialGrants,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import {
  AI_MODULE_SKUS,
  resolveAiModuleForFeature,
  splitServiceMilestoneCents,
} from "@verasjuris/validation";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { bootstrapEtapa6, type Etapa6Setup } from "./etapa6.fixtures.js";
import { syncCommercialCatalog } from "./modules/commerce/catalog-sync.js";
import { call } from "./test-helpers.js";

describe("Commerce phases 5–6", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let app: FastifyInstance;
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let s: Etapa6Setup;
  let ownerUserId: string;

  const root = () => `/v1/organizations/${s.orgA}`;

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
    });
    s = await bootstrapEtapa6(app, email, "commerce56");
    ownerUserId = (await call(app, "GET", "/v1/auth/session", undefined, s.ownerA)).json<{
      account: { user: { id: string } };
    }>().account.user.id;
    await syncCommercialCatalog(database.db);
  });

  afterAll(async () => {
    await app?.close();
    await database?.close();
  });

  it("mapeia 24 módulos IA e features do gateway", () => {
    expect(AI_MODULE_SKUS).toHaveLength(24);
    expect(resolveAiModuleForFeature("legal_draft.petition")?.sku).toBe("AI_PECAS");
    expect(resolveAiModuleForFeature("juris_one.chat")?.sku).toBe("AI_ASSISTENTE");
    expect(resolveAiModuleForFeature("contract.review")?.sku).toBe("AI_CONTRATOS");
  });

  it("cria proposta SRV com marcos 30/70 e aceita", async () => {
    expect(splitServiceMilestoneCents(10_000)).toEqual({
      depositCents: 3000,
      deliveryCents: 7000,
    });

    const created = await call(
      app,
      "POST",
      `${root()}/commerce/services/proposals`,
      { sku: "SRV_IMPL_ESSENCIAL", notes: "Kickoff fase 6" },
      s.ownerA,
    );
    expect(created.statusCode).toBe(200);
    const body = created.json<{
      project: { id: string; status: string; totalCents: number; sku: string };
      milestones: Array<{ kind: string; amountCents: number; status: string }>;
      purchaseReady: boolean;
    }>();
    expect(body.purchaseReady).toBe(false);
    expect(body.project.sku).toBe("SRV_IMPL_ESSENCIAL");
    expect(body.project.totalCents).toBe(49000);
    expect(body.milestones).toHaveLength(2);
    expect(body.milestones.find((m) => m.kind === "deposit_30")?.amountCents).toBe(14700);
    expect(body.milestones.find((m) => m.kind === "delivery_70")?.amountCents).toBe(34300);

    const accepted = await call(
      app,
      "POST",
      `${root()}/commerce/services/${body.project.id}/accept`,
      { accept: true },
      s.ownerA,
    );
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json<{ project: { status: string } }>().project.status).toBe("accepted");
  });

  it("exige proposedAmountCents para SRV sob proposta", async () => {
    const res = await call(
      app,
      "POST",
      `${root()}/commerce/services/proposals`,
      { sku: "SRV_MIG_GRANDE" },
      s.ownerA,
    );
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });
});
