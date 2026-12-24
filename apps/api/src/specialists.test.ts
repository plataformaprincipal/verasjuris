import { summarizeDatajud, type DatajudProcess } from "@verasjuris/ai";
import { AI_MODULES, COMMERCIAL_CATALOG } from "@verasjuris/validation";
import { describe, expect, it } from "vitest";
import {
  calculate,
  correctValue,
  monthsBetween,
  readSeries,
} from "./modules/assistant/calculations.js";
import { SPECIALISTS } from "./modules/assistant/specialists.js";
import { SPECIALIST_TOOLS, studioTools } from "./modules/assistant/tools.js";

describe("especialistas de IA", () => {
  it("todo módulo vendido tem método, ferramentas que existem e créditos no catálogo", () => {
    expect(AI_MODULES).toHaveLength(24);
    for (const item of AI_MODULES) {
      const specialist = SPECIALISTS[item.sku];
      expect(specialist, item.sku).toBeTruthy();
      expect(studioTools(specialist!.tools).length).toBe(
        studioTools([]).length + specialist!.tools.length,
      );
      const sku = COMMERCIAL_CATALOG.find((entry) => entry.sku === item.sku)!;
      expect(sku.entitlements).toHaveLength(2);
      expect(item.credits).toBeGreaterThanOrEqual(150);
    }
  });

  it("calculadora respeita precedência e recusa texto", () => {
    expect(calculate("(1500.50 + 300) * 20%")).toBe(360.1);
    expect(calculate("-2 + 3 * 4 / 2")).toBe(4);
    for (const bad of ["1 +", "(1 + 2", "1 / 0", "process.exit()", "2 3"]) {
      expect(() => calculate(bad), bad).toThrow();
    }
  });

  it("corrige com índice acumulado, juros, multa e honorários, e avisa mês sem índice", () => {
    expect(monthsBetween("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01"]);
    const rates = readSeries([
      { data: "01/11/2025", valor: "1.00" },
      { data: "01/12/2025", valor: "2.00" },
    ]);
    const base = { value: 1_000, from: "2025-11", to: "2026-02", rates, simple: false };
    const result = correctValue({ ...base, monthlyInterest: 1, finePercent: 2, feePercent: 10 });
    // 1000 × 1,01 × 1,02 = 1030,20; juros de 3 meses = 30,91; multa = 21,22; honorários = 108,23.
    expect(result).toMatchObject({
      valorCorrigido: 1030.2,
      juros: 30.91,
      multa: 21.22,
      honorarios: 108.23,
      total: 1190.56,
      mesesSemIndice: ["2026-01"],
    });
    const selic = { ...base, monthlyInterest: 0, finePercent: 0, feePercent: 0, simple: true };
    expect(correctValue(selic).total).toBe(1030);
  });

  it("conta prazo em dias úteis com publicação no DJEN", async () => {
    const answer = (await SPECIALIST_TOOLS.calcular_prazo.run(
      {} as never,
      { disponibilizadoEm: "2026-11-09", dias: 15, emDobro: false } as never,
    )) as { termStartsOn: string; vencimento: string };
    expect(answer.termStartsOn).toBe("2026-11-11");
    // Pula 20/11 (Consciência Negra) e os fins de semana.
    expect(answer.vencimento).toBe("2026-12-02");
  });

  it("estatística usa a primeira decisão e informa a amostra", () => {
    const make = (code: number, filed: string, decided: string): DatajudProcess =>
      ({
        filedAt: filed,
        courtBody: "1ª Vara Cível",
        degree: "G1",
        movements: [
          { code: 26, name: "Distribuição", occurredAt: filed, complements: [], courtBody: null },
          { code, name: "Julgamento", occurredAt: decided, complements: [], courtBody: null },
        ],
      }) as unknown as DatajudProcess;
    const stats = summarizeDatajud(
      [
        make(219, "2025-01-01T00:00:00Z", "2025-04-11T00:00:00Z"),
        make(220, "2025-01-01T00:00:00Z", "2025-07-20T00:00:00Z"),
        make(1, "2025-01-01T00:00:00Z", "2025-07-20T00:00:00Z"),
      ],
      { found: 10_000, atLeast: true },
    );
    expect(stats).toMatchObject({
      amostra: 3,
      comDecisao: 2,
      encontradosOuMais: true,
      diasAteDecisao: { mediana: 150, menor: 100, maior: 200 },
    });
    expect(stats.resultados[0]!.percentual).toBe(50);
  });
});
