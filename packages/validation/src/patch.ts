import { z } from "zod";

/**
 * Versão para atualizar: tudo opcional e sem valor padrão. O `.partial()` do zod 4 preenche o padrão
 * dos campos ausentes, o que apagaria dados que a pessoa não enviou.
 */
export function patch<T extends z.ZodObject>(schema: T) {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => {
      let inner = field as z.ZodType;
      while (inner instanceof z.ZodDefault || inner instanceof z.ZodPrefault) {
        inner = inner.def.innerType as z.ZodType;
      }
      return [key, inner];
    }),
  );
  return z.object(shape).partial() as unknown as z.ZodObject<{
    [K in keyof T["shape"]]: z.ZodOptional<T["shape"][K] & z.core.$ZodType>;
  }>;
}
