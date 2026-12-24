import { ASSISTED_INTEGRATIONS, LOOKUP_INTEGRATIONS } from "@verasjuris/types";
import { describe, expect, it } from "vitest";
import {
  ASSISTED_GUIDES,
  assistedGuideSchema,
  LOOKUP_SOURCES,
  PARTNER_AREAS,
  renderAssistedText,
} from "./index.js";

describe("roteiros assistidos", () => {
  it("cobre as 36 integrações assistidas e as 20 consultas", () => {
    expect(ASSISTED_GUIDES.map((guide) => guide.key).sort()).toEqual(
      [...ASSISTED_INTEGRATIONS].sort(),
    );
    expect(ASSISTED_GUIDES).toHaveLength(36);
    expect(LOOKUP_SOURCES.map((item) => item.key).sort()).toEqual([...LOOKUP_INTEGRATIONS].sort());
    expect(LOOKUP_SOURCES).toHaveLength(20);
    for (const { url } of LOOKUP_SOURCES) expect(url).toMatch(/^https:\/\//);
  });

  it.each(ASSISTED_GUIDES.map((guide) => [guide.key, guide] as const))(
    "%s é válido",
    (_k, guide) => {
      expect(assistedGuideSchema.parse(guide)).toEqual(guide);
      expect(PARTNER_AREAS).toContain(guide.area);
      for (const service of guide.services) {
        const keys = service.questions.map((question) => question.key);
        expect(new Set(keys).size).toBe(keys.length);
        expect(new Set(service.documents.map((item) => item.key)).size).toBe(
          service.documents.length,
        );
        // Todo campo do texto tem pergunta, e toda pergunta aparece no texto.
        const used = [...service.template.matchAll(/\{\{([a-z0-9_]+)\}\}/g)].map(
          (match) => match[1],
        );
        for (const name of used) expect(keys, `${service.key}: ${name}`).toContain(name);
        if (service.template) {
          for (const name of keys) expect(used, `${service.key}: ${name}`).toContain(name);
        }
        for (const question of service.questions) {
          if (question.type === "choice") expect(question.options?.length).toBeGreaterThan(1);
        }
      }
    },
  );

  it("o INSS avisa que é gratuito, não garante resultado e não pede senha", () => {
    const notices = ASSISTED_GUIDES.find((guide) => guide.key === "inss")!.notices.join(" ");
    expect(notices).toMatch(/gratuito/);
    expect(notices).toMatch(/Não garantimos o resultado/);
    expect(notices).toMatch(/não substituímos um advogado/);
    expect(notices).toMatch(/senha gov\.br/);
  });

  it("monta o texto sem inventar o que falta", () => {
    expect(
      renderAssistedText("Nome: {{nome}}\nData: {{data}}\n\n\nFalta: {{falta}}\nFim", {
        nome: " Ana ",
        data: "2026-12-01",
        falta: " ",
      }),
    ).toBe("Nome: Ana\nData: 01/12/2026\n\nFim");
  });
});
