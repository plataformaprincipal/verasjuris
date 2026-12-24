import { describe, expect, it } from "vitest";
import { createUiTranslator, sameSlots } from "./ui-translate.js";

describe("tradução da interface", () => {
  const run = createUiTranslator([
    ["Salvar", "Save"],
    ["Aguardando pagamento", "Waiting for payment"],
    ["Restam {0} hoje.", "{0} left today."],
    ["{0} de {1}", "{0} of {1}"],
    ["Situação: {0}", "Status: {0}"],
  ]);
  it("traduz texto exato e mantém os espaços das pontas", () => {
    expect(run(" Salvar ")).toBe(" Save ");
  });
  it("preenche as lacunas e traduz o que for da interface", () => {
    expect(run("Restam 4 hoje.")).toBe("4 left today.");
    expect(run("3 de 10")).toBe("3 of 10");
    expect(run("Situação: Aguardando pagamento")).toBe("Status: Waiting for payment");
  });
  it("não mexe em dado de usuário", () => {
    expect(run("Maria da Silva")).toBeNull();
    expect(run("42")).toBeNull();
  });
  it("recusa tradução que perdeu uma lacuna", () => {
    expect(sameSlots("Oi {0}, {{nome}}", "Hi {{nome}}, {0}")).toBe(true);
    expect(sameSlots("Oi {0}", "Hi")).toBe(false);
  });
});
