/** Tradução dos textos da interface por correspondência exata ou por modelo com lacunas ({0}). */
export const UI_LOCALES = ["en-US", "es-ES"] as const;
export type UiLocale = (typeof UI_LOCALES)[number];
export type UiEntry = readonly [source: string, text: string];

type Pattern = { match: RegExp; text: string };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slot = /\{(\d+)\}/g;

/** Devolve a função que traduz um texto, ou nulo quando ele não é da interface. */
export function createUiTranslator(entries: readonly UiEntry[]) {
  const exact = new Map<string, string>();
  const byStart = new Map<string, Pattern[]>();
  const anywhere: Pattern[] = [];
  for (const [source, text] of entries) {
    if (!source.includes("{0}")) {
      exact.set(source, text);
      continue;
    }
    const pattern = {
      match: new RegExp(
        `^${source
          .split(/\{\d+\}/)
          .map(escapeRegExp)
          .join("([\\s\\S]{0,300}?)")}$`,
        "u",
      ),
      text,
    };
    const start = source.slice(0, source.indexOf("{0}")).slice(0, 4);
    if (start.length < 4) anywhere.push(pattern);
    else byStart.set(start, [...(byStart.get(start) ?? []), pattern]);
  }
  const cache = new Map<string, string | null>();

  const find = (text: string): string | null => {
    const direct = exact.get(text);
    if (direct !== undefined) return direct;
    for (const pattern of [...(byStart.get(text.slice(0, 4)) ?? []), ...anywhere]) {
      const found = pattern.match.exec(text);
      if (found) {
        return pattern.text.replace(slot, (_, index: string) => {
          const value = found[Number(index) + 1] ?? "";
          return exact.get(value) ?? value;
        });
      }
    }
    return null;
  };

  return (raw: string): string | null => {
    const known = cache.get(raw);
    if (known !== undefined) return known;
    const text = raw.replace(/\s+/g, " ").trim();
    const found = text.length > 1 && /\p{L}/u.test(text) ? find(text) : null;
    const result =
      found === null ? null : `${/^\s/.test(raw) ? " " : ""}${found}${/\s$/.test(raw) ? " " : ""}`;
    if (cache.size > 5_000) cache.clear();
    cache.set(raw, result);
    return result;
  };
}

/** Lacunas são numeradas na ordem do original; a tradução precisa ter exatamente as mesmas. */
export function sameSlots(source: string, text: string): boolean {
  const slots = (value: string) =>
    (value.match(/\{+\w+\}+/g) ?? []).sort((a, b) => a.localeCompare(b)).join();
  return slots(source) === slots(text);
}
