import {
  lawyerProfiles,
  organizationCommercialGrants,
  type AppDatabase,
} from "@verasjuris/database";
import type { MemoryEmailProvider } from "@verasjuris/email";
import { CSRF_HEADER, SESSION_COOKIE } from "@verasjuris/security";
import type { FastifyInstance } from "fastify";
import { expect } from "vitest";
import { writeSetting } from "./modules/platform-admin/settings.js";

/** Atende política BOA/EXCELENTE (≥8, maiúscula, minúscula, número e especial). */
export const testPassword = "Veras@Local12";

export async function call(
  app: FastifyInstance,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  body?: Record<string, unknown>,
  cookie?: string,
) {
  return app.inject({
    method,
    url,
    ...(body ? { payload: body } : {}),
    headers: {
      [CSRF_HEADER]: "1",
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {}),
    },
  });
}

export function sessionFrom(headers: { [key: string]: unknown }): string {
  const raw = headers["set-cookie"];
  const value = Array.isArray(raw) ? raw.join(";") : typeof raw === "string" ? raw : "";
  const match = value.match(/vj_session=([^;]+)/);
  if (!match?.[1]) throw new Error("Cookie de sessão ausente.");
  return match[1];
}

/** Cria conta ativa com sessão imediata (sem depender de e-mail). */
export async function registerVerified(
  app: FastifyInstance,
  _email: MemoryEmailProvider,
  input: { displayName: string; email: string; password?: string },
): Promise<string> {
  const password = input.password ?? testPassword;
  const registered = await call(app, "POST", "/v1/auth/register", {
    displayName: input.displayName,
    email: input.email,
    password,
  });
  expect(registered.statusCode).toBe(201);
  return sessionFrom(registered.headers);
}

/** Vagas de equipe para testar convites: o plano gratuito tem só uma. */
export async function allowSeats(db: AppDatabase, ...organizationIds: string[]): Promise<void> {
  await db.insert(organizationCommercialGrants).values(
    organizationIds.map((organizationId) => ({
      organizationId,
      skuCode: "TESTE_EQUIPE",
      featureKey: "seats",
      limitType: "count",
      limitValue: 50,
    })),
  );
}

/** Aprovação que a administração faz depois de conferir a OAB. */
export async function approveSellers(db: AppDatabase): Promise<void> {
  await db
    .update(lawyerProfiles)
    .set({ oabVerificationStatus: "verified", marketplaceStatus: "active" });
}

/** Regras do marketplace no teste. Fora daqui o padrão é centralizado e sem advogado. */
export const setMarketplace = (
  db: AppDatabase,
  value: { mode?: "central" | "catalog"; legal?: boolean },
) =>
  writeSetting(
    db,
    "marketplace_routing",
    { ...value, ...(value.legal ? { legalReviewer: "Dra. Teste, OAB/PB 1" } : {}) },
    null,
  );
