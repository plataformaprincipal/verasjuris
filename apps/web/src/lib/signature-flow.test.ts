import { describe, expect, it, vi } from "vitest";
import { INTEGRATION_CATALOG } from "../../../../packages/ai/src/integration-hub/catalog";
import { SIGNATURE_FLOWS, sendForSignature } from "./signature-flow";

const input = {
  documentId: "11111111-1111-4111-8111-111111111111",
  title: "Contrato",
  signerName: "Ana Souza",
  signerEmail: "ana@exemplo.com",
  message: "Assine",
};

describe("envio para assinatura", () => {
  it.each(Object.keys(SIGNATURE_FLOWS))("%s: cada etapa preenche o que o serviço exige", (key) => {
    const connector = INTEGRATION_CATALOG.find((item) => item.key === key)!;
    const done: Record<string, unknown> = { cofre: "c1" };
    for (const step of SIGNATURE_FLOWS[key]!) {
      const operation = connector.operations.find((item) => item.key === step.operation);
      expect(operation, step.operation).toBeDefined();
      const params = step.params(input, done);
      for (const param of operation!.params) {
        if (param.required)
          expect(params[param.key], `${step.operation}.${param.key}`).toBeTruthy();
      }
      const known = operation!.params.map((param) => param.key);
      for (const name of Object.keys(params)) expect(known).toContain(name);
      for (const output of Object.keys(operation!.response.map ?? {}))
        done[output] = `id-${output}`;
    }
  });

  it("mostra o custo antes de enviar e só segue com a confirmação", async () => {
    const quote = {
      error: {
        code: "CONFLICT",
        message: "Confirme",
        details: [
          { path: "confirm.credits", message: "1" },
          { path: "confirm.priceCents", message: "0" },
          { path: "confirm.externalEffect", message: "true" },
        ],
      },
    };
    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as Record<string, unknown>;
      calls.push(body);
      return body.confirm
        ? Response.json({
            execution: { status: "succeeded" },
            output: { link_assinatura: "https://x/y" },
          })
        : Response.json(quote, { status: 409 });
    });
    const run = (confirmed: boolean) =>
      sendForSignature("org", "zapsign", input, {}, { confirmed, runKey: "chave", onStep() {} });
    expect(await run(false)).toMatchObject({ status: "confirm", confirmation: { credits: 1 } });
    expect(calls).toHaveLength(1);
    expect(await run(true)).toEqual({ status: "sent", link: "https://x/y" });
    expect(calls.at(-1)).toMatchObject({ idempotencyKey: "chave-criar_documento" });
    vi.unstubAllGlobals();
  });
});
