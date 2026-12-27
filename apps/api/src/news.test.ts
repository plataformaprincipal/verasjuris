import { OpenAIStudio } from "@verasjuris/ai";
import { newsItems, seedReferenceData } from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminNews, hideNews, listNews, parseFeed, syncNews } from "./modules/social/news.js";

const now = new Date();
const item = (n: number, at = now) =>
  `<item><title><![CDATA[Tribunal decide caso ${n} &amp; mais]]></title><link>http://exemplo.gov.br/n/${n}#x</link><pubDate>${at.toUTCString()}</pubDate><description>&lt;p&gt;Texto da matéria ${n}&lt;/p&gt;</description></item>`;

describe("notícias", () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let asked: string[] = [];
  beforeAll(async () => {
    database = await createTestDatabase();
    await seedReferenceData(database.db);
  }, 60_000);
  afterAll(() => database.close());

  it("lê RSS e Atom e ignora item sem data ou link", () => {
    expect(parseFeed(`<rss>${item(1)}</rss>`)[0]).toMatchObject({
      title: "Tribunal decide caso 1 & mais",
      url: "https://exemplo.gov.br/n/1",
      text: "Texto da matéria 1",
    });
    expect(
      parseFeed(
        '<entry><title>Oi</title><link href="https://a.b/c"/><updated>2026-01-01</updated></entry>',
      ),
    ).toHaveLength(1);
    expect(parseFeed("<item><title>x</title></item>")).toEqual([]);
  });

  it("resume com palavras próprias, não repete, tem intervalo e Admin esconde", async () => {
    const studio = new OpenAIStudio({
      apiKey: "x",
      fetchImpl: (async (_url: string, init: RequestInit) => {
        const body = String(init.body);
        asked.push(body);
        const text = body.includes("Você edita")
          ? JSON.stringify({
              items: [
                {
                  original: "Tribunal decide caso 1 & mais",
                  category: "juridico_brasil",
                  title: "Corte decide disputa antiga",
                  summary:
                    "O tribunal tomou uma decisão sobre a matéria do caso. O resultado vale para as partes do processo.",
                },
                {
                  original: "Tribunal decide caso 1 & mais",
                  category: "economia",
                  title: "Bancos mudam o cartão de crédito",
                  summary:
                    "Este resumo fala de outro assunto e precisa ser descartado antes de ganhar link errado.",
                },
                {
                  original: "Outro título",
                  category: "economia",
                  title: "Número que não existe",
                  summary:
                    "Isto precisa ser descartado porque não aponta para nenhuma matéria recebida aqui.",
                },
              ],
            })
          : JSON.stringify({
              items: [
                {
                  source: "Blog",
                  url: "https://inventado.com/x",
                  category: "economia",
                  title: "Matéria que não foi aberta",
                  summary:
                    "Isto precisa ser descartado porque a pesquisa nunca abriu este endereço de verdade.",
                  date: now.toISOString().slice(0, 10),
                },
              ],
            });
        return Response.json({
          status: "completed",
          output: [{ type: "message", content: [{ type: "output_text", text, annotations: [] }] }],
          usage: { input_tokens: 10, output_tokens: 10 },
        });
      }) as never,
    });
    const deps = {
      db: database.db,
      studio,
      fetchImpl: (async (url: string) =>
        url.includes("stj")
          ? new Response(`<rss>${item(1)}${item(2, new Date(Date.now() - 9 * 86_400_000))}</rss>`)
          : new Response("fora", { status: 503 })) as never,
    };
    expect(await syncNews(deps)).toBe("1 novas, 1 de 13 canais");
    expect(asked[0]).not.toContain("caso 2");
    expect(await syncNews(deps)).toBe("em dia");
    asked = [];
    // Forçado: a matéria já guardada não volta para a IA, e a busca extra respeita o intervalo.
    expect(await syncNews(deps, true)).toBe("0 novas, 1 de 13 canais");
    expect(asked).toEqual([]);
    const { items } = await listNews(database.db, {});
    expect(items).toHaveLength(1);
    expect((await listNews(database.db, { category: "economia" })).items).toEqual([]);
    await hideNews(database.db, items[0]!.id, true);
    expect((await listNews(database.db, {})).items).toEqual([]);
    expect((await adminNews(database.db)).feeds.filter((feed) => feed.ok)).toHaveLength(1);
    expect(await database.db.$count(newsItems)).toBe(1);
  });
});
