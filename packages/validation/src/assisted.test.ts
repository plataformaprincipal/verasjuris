import { ASSISTED_INTEGRATIONS, FALLBACK_MODES, LOOKUP_INTEGRATIONS } from "@verasjuris/types";
import { describe, expect, it } from "vitest";
import {
  ASSISTED_GUIDES,
  assistedGuideSchema,
  LOOKUP_SOURCES,
  PARTNER_AREAS,
  renderAssistedText,
  renderAssistedUrl,
} from "./index.js";

const fallback = (mode: string) =>
  Object.keys(FALLBACK_MODES).filter((key) => FALLBACK_MODES[key] === mode);

describe("roteiros assistidos", () => {
  it("cobre toda integração assistida, de consulta ou com caminho alternativo", () => {
    expect(ASSISTED_GUIDES.map((guide) => guide.key).sort()).toEqual(
      [...ASSISTED_INTEGRATIONS, ...fallback("assisted")].sort(),
    );
    expect(ASSISTED_GUIDES).toHaveLength(44);
    expect(LOOKUP_SOURCES.map((item) => item.key).sort()).toEqual(
      [...LOOKUP_INTEGRATIONS, ...fallback("lookup")].sort(),
    );
    expect(LOOKUP_SOURCES).toHaveLength(30);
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

  it("preenche o endereço da agenda com as respostas, sem quebrar o link", () => {
    const { url } = ASSISTED_GUIDES.find((guide) => guide.key === "google_calendar")!.services[0]!;
    const link = new URL(
      renderAssistedUrl(url, { titulo: "Audiência & prazo", data: "2027-01-05" }),
    );
    expect(link.searchParams.get("dates")).toBe("20270105/20270105");
    expect(link.searchParams.get("text")!.trim()).toBe("Audiência & prazo");
    expect(link.searchParams.get("location")).toBe("");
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
