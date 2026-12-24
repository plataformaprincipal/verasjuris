import { describe, expect, it } from "vitest";
import type { z } from "zod";
import * as schemas from "./index.js";

describe("atualizações parciais", () => {
  it("nenhum campo ausente ganha valor padrão", () => {
    const filled = Object.entries(schemas)
      .filter(([name]) => /^(update|patch)[A-Z].*Schema$/.test(name))
      .flatMap(([name, schema]) => {
        const result = (schema as z.ZodType).safeParse({});
        return result.success && Object.keys((result.data ?? {}) as object).length > 0
          ? [`${name}: ${Object.keys(result.data as object).join(", ")}`]
          : [];
      });
    expect(filled).toEqual([]);
  });
});
