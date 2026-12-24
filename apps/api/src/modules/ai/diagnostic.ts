/** Confere a chave da OpenAI, os modelos liberados para a conta e uma resposta real mínima. */
import type { AIGateway } from "@verasjuris/ai";
import type { AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

const KEY = "ai_diagnostic";
/** O portão da IA só aceita identificadores no formato UUID; este é o da própria plataforma. */
const PLATFORM_ID = "00000000-0000-4000-8000-000000000000";
export type AiDiagnostic = {
  checkedAt: string;
  ok: boolean;
  detail: string;
  model: string | null;
  models: string[];
};

export async function lastAiDiagnostic(db: AppDatabase): Promise<AiDiagnostic | null> {
  return ((await readSetting(db, KEY))?.value as AiDiagnostic | undefined) ?? null;
}

export async function runAiDiagnostic(
  deps: {
    db: AppDatabase;
    gateway: AIGateway;
    apiKey: string | undefined;
    fetchImpl?: typeof fetch;
  },
  userId: string | null = null,
): Promise<AiDiagnostic> {
  const result: AiDiagnostic = {
    checkedAt: new Date().toISOString(),
    ok: false,
    detail: "",
    model: null,
    models: [],
  };
  if (!deps.apiKey || deps.gateway.describe().status === "not_configured") {
    result.detail =
      "A IA está desligada. Confira na Vercel: FEATURE_AI=1, AI_PROVIDER=openai e OPENAI_API_KEY.";
  } else {
    try {
      const response = await (deps.fetchImpl ?? fetch)("https://api.openai.com/v1/models", {
        headers: { authorization: `Bearer ${deps.apiKey}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) {
        const body = (await response.json()) as { data?: Array<{ id: string }> };
        result.models = (body.data ?? []).map((item) => item.id).sort();
        const answer = await deps.gateway.generateText({
          userId: PLATFORM_ID,
          organizationId: PLATFORM_ID,
          feature: "foundation-check",
          promptVersion: "diagnostic-v1",
          instructions: "Responda somente: ok",
          input: "teste",
          maxOutputTokens: 16,
          retrySafe: true,
        });
        result.ok = true;
        result.model = answer.model;
        result.detail = "A IA respondeu.";
      } else if (response.status === 401) {
        result.detail = "A OpenAI recusou a chave. Gere outra e troque OPENAI_API_KEY na Vercel.";
      } else {
        result.detail = `A OpenAI respondeu ${response.status}.`;
      }
    } catch (error) {
      result.detail = error instanceof AppError ? error.message : "A OpenAI não respondeu.";
    }
  }
  await writeSetting(deps.db, KEY, result, userId);
  return result;
}
