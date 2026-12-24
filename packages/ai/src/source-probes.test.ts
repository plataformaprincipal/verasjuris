import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DatajudProvider } from "./datajud-provider.js";
import { DjenProvider } from "./djen-provider.js";
import { InpiRpiProvider } from "./inpi-rpi-provider.js";

const answering = (respond: (url: string) => Response) =>
  (async (url: string) => respond(String(url))) as unknown as typeof fetch;

describe("provas das fontes públicas", () => {
  it("DJEN: só passa com comunicação legível", async () => {
    const run = (items: unknown[]) =>
      new DjenProvider({
        minIntervalMs: 0,
        fetchImpl: answering(() => Response.json({ count: items.length, items })),
      }).probe("2026-12-23");
    await expect(run([])).rejects.toThrow("sem comunicações");
    const item = {
      id: 1,
      data_disponibilizacao: "2026-12-18",
      numero_processo: "08000012220268150001",
      texto: "Intimação de FULANO DE TAL",
      siglaTribunal: "TJPB",
    };
    const detail = await run([item]);
    expect(detail).toContain("2026-12-18");
    expect(detail).not.toContain("FULANO");
  });

  it("Datajud: relê pelo número o processo encontrado", async () => {
    const hit = {
      _id: "TJPB_G1_1",
      _source: {
        numeroProcesso: "08000012220268150001",
        tribunal: "TJPB",
        grau: "G1",
        movimentos: [{ codigo: 26, nome: "Distribuição", dataHora: "2026-12-01T10:00:00Z" }],
      },
    };
    const run = (hits: unknown[]) =>
      new DatajudProvider({
        apiKey: "k",
        fetchImpl: answering(() => Response.json({ hits: { hits } })),
      }).probe();
    await expect(run([hit])).resolves.toContain("1 movimentações");
    await expect(run([])).rejects.toThrow("sem processo");
  });

  it("INPI: baixa a edição e interpreta um despacho", async () => {
    const xml =
      '<?xml version="1.0"?><revista numero="2920" data="22/12/2026">' +
      '<processo numero="912345678"><despachos><despacho codigo="IPAS009" nome="Publicação"/>' +
      "</despachos></processo></revista>";
    const provider = new InpiRpiProvider({
      fetchImpl: answering((url) =>
        url.endsWith(".zip")
          ? new Response(zipSync({ "RM2920.xml": strToU8(xml) }))
          : new Response('<a href="/txt/RM2920.zip">XML</a>'),
      ),
    });
    await expect(provider.probe()).resolves.toContain("RPI 2920");
  });

  it("INPI: tenta de novo quando a conexão cai no meio do arquivo", async () => {
    let calls = 0;
    const cut = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(strToU8("PK"));
            controller.error(new TypeError("terminated"));
          },
        }),
      );
    const run = (failures: number) =>
      new InpiRpiProvider({
        retryDelayMs: 0,
        fetchImpl: answering(() => {
          calls += 1;
          return calls <= failures ? cut() : new Response('<a href="/txt/RM2920.zip">XML</a>');
        }),
      }).latestEdition();
    await expect(run(2)).resolves.toBe(2920);
    calls = 0;
    await expect(run(9)).rejects.toThrow("caiu durante o download");
    expect(calls).toBe(4);
  });
});
