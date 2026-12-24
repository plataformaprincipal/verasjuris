import { AIGateway, OpenAIProvider } from "@verasjuris/ai";
import { createTestDatabase } from "@verasjuris/database/testing";
import { expect, it } from "vitest";
import { runAiDiagnostic } from "./modules/ai/diagnostic.js";

it("confere a IA pelo portão real e chega até o fornecedor", async () => {
  const database = await createTestDatabase();
  const paths: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    const path = new URL(String(url)).pathname;
    paths.push(path);
    return path === "/v1/models"
      ? Response.json({ data: [{ id: "gpt-4o-mini" }] })
      : Response.json({ model: "gpt-4o-mini", choices: [{ message: { content: "ok" } }] });
  }) as typeof fetch;
  const result = await runAiDiagnostic({
    db: database.db,
    apiKey: "chave",
    fetchImpl,
    gateway: new AIGateway(
      { ai: true },
      { provider: new OpenAIProvider({ apiKey: "chave", fetchImpl }) },
    ),
  });
  await database.close();
  expect(result).toMatchObject({ ok: true, model: "gpt-4o-mini" });
  expect(paths).toContain("/v1/chat/completions");
});
