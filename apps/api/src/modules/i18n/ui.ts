/** Dicionário da interface em inglês e espanhol, preenchido uma vez pela IA e guardado no banco. */
import type { OpenAIStudio, StudioUsage } from "@verasjuris/ai";
import { uiTranslations, type AppDatabase } from "@verasjuris/database";
import { createUiTranslator, sameSlots, UI_LOCALES, type UiLocale } from "@verasjuris/validation";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { aiSettings, costMicros } from "../ai/governor.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";
import strings from "./ui-strings.json" with { type: "json" };

const SETTING = "ui_translation";
/** Teto do serviço inteiro, em dólares, para nunca virar gasto recorrente. */
const MAX_MICROS = 3_000_000;
const BATCH = 60;
const PARALLEL = 4;
const LANGUAGE: Record<UiLocale, string> = {
  "en-US": "inglês dos Estados Unidos",
  "es-ES": "espanhol",
};
const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

type Progress = { micros: number; done: Record<string, number>; error: string | null; at: string };

export async function uiTranslationStatus(db: AppDatabase) {
  const saved = (await readSetting(db, SETTING))?.value as Progress | undefined;
  return { total: strings.length, ...(saved ?? { micros: 0, done: {}, error: null, at: null }) };
}

async function translateBatch(
  studio: OpenAIStudio,
  model: string,
  locale: UiLocale,
  batch: string[],
): Promise<{ texts: Map<string, string>; usage: StudioUsage }> {
  const reply = await studio.respond({
    model,
    instructions: [
      `Traduza do português do Brasil para ${LANGUAGE[locale]} os textos da interface de uma plataforma jurídica.`,
      "Use linguagem simples e curta, com o tom de botões, menus e avisos.",
      "Mantenha iguais: {0}, {1}, {{nome}}, números, siglas, nomes próprios, nomes de órgãos, leis e sistemas brasileiros (INSS, e-CAC, PJe, OAB, Pix, CPF, CNPJ, VerasJuris, Juris One).",
      'Responda só com um objeto JSON: a chave é o número do item e o valor é a tradução. Ex.: {"0":"Save"}. Traduza todos.',
    ].join(" "),
    input: [
      {
        role: "user",
        content: JSON.stringify(Object.fromEntries(batch.map((text, i) => [i, text]))),
      },
    ],
    tools: [],
    webSearch: false,
    maxOutputTokens: 12_000,
    userId: "plataforma",
  });
  const texts = new Map<string, string>();
  try {
    const body = JSON.parse(
      reply.text.slice(reply.text.indexOf("{"), reply.text.lastIndexOf("}") + 1),
    ) as Record<string, unknown>;
    batch.forEach((source, i) => {
      const text = body[String(i)];
      if (typeof text === "string" && text.trim() && sameSlots(source, text)) {
        texts.set(source, text.trim());
      }
    });
  } catch {
    // Resposta ilegível: os textos ficam para a próxima rodada.
  }
  return { texts, usage: reply.usage };
}

/** Traduz o que falta até o prazo. Roda na rotina da plataforma e para quando tudo estiver pronto. */
export async function fillUiTranslations(
  deps: { db: AppDatabase; studio: OpenAIStudio | null },
  options: { deadlineAt: number; list?: string[] },
) {
  const list = options.list ?? (strings as string[]);
  const progress = await uiTranslationStatus(deps.db);
  if (!deps.studio) return progress;
  const settings = await aiSettings(deps.db);
  let { micros } = progress;
  let error: string | null = null;
  const done: Record<string, number> = {};
  let worked = false;
  for (const locale of UI_LOCALES) {
    const rows = await deps.db
      .select({ hash: uiTranslations.sourceHash })
      .from(uiTranslations)
      .where(eq(uiTranslations.locale, locale));
    const have = new Set(rows.map((row) => row.hash));
    const missing = list.filter((text) => !have.has(hash(text)));
    done[locale] = list.length - missing.length;
    while (missing.length && !error && Date.now() < options.deadlineAt && micros < MAX_MICROS) {
      worked = true;
      const batches = Array.from({ length: PARALLEL }, () => missing.splice(0, BATCH)).filter(
        (batch) => batch.length > 0,
      );
      const results = await Promise.allSettled(
        batches.map((batch) =>
          translateBatch(deps.studio!, settings.models.economy, locale, batch),
        ),
      );
      const values: (typeof uiTranslations.$inferInsert)[] = [];
      for (const result of results) {
        if (result.status === "rejected") {
          error = result.reason instanceof Error ? result.reason.message : "Falha ao traduzir.";
          continue;
        }
        const { texts, usage } = result.value;
        micros += costMicros(settings, usage);
        for (const [source, text] of texts) {
          values.push({ locale, sourceHash: hash(source), source, text });
        }
      }
      if (values.length) {
        await deps.db.insert(uiTranslations).values(values).onConflictDoNothing();
        done[locale] += values.length;
      }
    }
  }
  if (worked) {
    await writeSetting(
      deps.db,
      SETTING,
      { micros, done, error, at: new Date().toISOString() },
      null,
    );
  }
  return { total: list.length, micros, done, error };
}

export async function uiDictionary(db: AppDatabase, locale: UiLocale) {
  const rows = await db
    .select({ source: uiTranslations.source, text: uiTranslations.text })
    .from(uiTranslations)
    .where(eq(uiTranslations.locale, locale))
    .orderBy(sql`1`);
  return rows.map((row) => [row.source, row.text] as const);
}

const translators = new Map<string, { at: number; run: (text: string) => string | null }>();

/** Para e-mails e avisos montados no servidor. Sem tradução, devolve o texto original. */
export async function translateUi(
  db: AppDatabase,
  locale: string | null | undefined,
  texts: string[],
): Promise<string[]> {
  if (!UI_LOCALES.includes(locale as UiLocale)) return texts;
  let cached = translators.get(locale!);
  if (!cached || Date.now() - cached.at > 600_000) {
    cached = {
      at: Date.now(),
      run: createUiTranslator(await uiDictionary(db, locale as UiLocale)),
    };
    translators.set(locale!, cached);
  }
  return texts.map((text) => cached.run(text) ?? text);
}
