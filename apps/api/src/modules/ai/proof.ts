/** Prova real de cada ferramenta de IA: poucos centavos por rodada, só quando pedida ou nunca feita. */
import type { OpenAIStudio } from "@verasjuris/ai";
import type { AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { zlibSync } from "fflate";
import { readSetting, writeSetting } from "../platform-admin/settings.js";
import { aiSettings } from "./governor.js";

const KEY = "ai_proof";
/** Muda quando a prova muda: a rotina refaz uma vez. */
const REVISION = 1;
export type ProofItem = { key: string; label: string; ok: boolean; detail: string; ms: number };
export type AiProof = { revision: number; at: string; items: ProofItem[] };

/** PDF mínimo com uma linha de texto, para provar a leitura de arquivo. */
function samplePdf(text: string): string {
  const stream = `BT /F1 18 Tf 40 100 Td (${text}) Tj ET`;
  const parts = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = parts.map((part, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${part}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body, "latin1").toString("base64");
}

/** PNG de uma cor só, montado aqui para não depender de arquivo. */
function samplePng(rgb: [number, number, number]): string {
  const size = 64;
  const raw = new Uint8Array(size * (size * 3 + 1));
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) raw.set(rgb, y * (size * 3 + 1) + 1 + x * 3);
  }
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), Buffer.from(data)]);
    let crc = 0xffffffff;
    for (const byte of body) crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", zlibSync(raw)),
    chunk("IEND", new Uint8Array()),
  ]).toString("base64");
}

const need = (ok: boolean, detail: string) => {
  if (!ok) throw new AppError("VALIDATION_ERROR", detail);
};

export async function lastAiProof(db: AppDatabase): Promise<AiProof | null> {
  const saved = await readSetting(db, KEY);
  return saved ? (saved.value as AiProof) : null;
}

export async function runAiProof(
  deps: { db: AppDatabase; studio: OpenAIStudio | null },
  userId: string | null = null,
): Promise<AiProof> {
  const { studio, db } = deps;
  if (!studio) throw new AppError("NOT_CONFIGURED", "A IA está desligada no servidor.");
  const { models } = await aiSettings(db);
  const ask = (model: string, content: unknown, extra: Record<string, unknown> = {}) =>
    studio.respond({
      model,
      instructions: "Responda em português, em uma frase curta.",
      input: [{ role: "user", content } as never],
      tools: [],
      webSearch: false,
      maxOutputTokens: 300,
      userId: "plataforma",
      ...extra,
    });
  const steps: Array<[string, string, () => Promise<string>]> = [
    [
      "text",
      "Conversa",
      async () => {
        const reply = await ask(models.economy, "Quanto é 17 mais 25? Responda só o número.");
        need(reply.text.includes("42"), `Resposta inesperada: ${reply.text.slice(0, 80)}`);
        return reply.usage.model;
      },
    ],
    [
      "advanced",
      "Modelo avançado",
      async () => {
        const reply = await ask(models.advanced, "Qual artigo do CPC trata da petição inicial?");
        need(reply.text.includes("319"), `Resposta inesperada: ${reply.text.slice(0, 80)}`);
        return reply.usage.model;
      },
    ],
    [
      "tools",
      "Agente com ferramentas",
      async () => {
        const reply = await ask(models.economy, "Crie a tarefa Revisar contrato.", {
          tools: [
            {
              name: "criar_tarefa",
              description: "Cria uma tarefa",
              parameters: {
                type: "object",
                properties: { titulo: { type: "string" } },
                required: ["titulo"],
              },
            },
          ],
        });
        need(
          /contrato/i.test(String(reply.calls[0]?.arguments.titulo)),
          "A IA não usou a ferramenta.",
        );
        return "Escolheu a ferramenta certa.";
      },
    ],
    [
      "search",
      "Pesquisa na internet com fonte",
      async () => {
        const reply = await ask(
          models.advanced,
          "Pesquise no site do Planalto a Lei 13.105 de 2015 e cite a fonte.",
          { webSearch: true, maxOutputTokens: 600 },
        );
        need(reply.sources.length > 0, "Nenhuma fonte foi citada.");
        return `${reply.sources.length} fonte(s) citada(s).`;
      },
    ],
    [
      "vision",
      "Leitura de imagem",
      async () => {
        const reply = await ask(models.economy, [
          { type: "input_text", text: "Qual é a cor desta imagem? Uma palavra." },
          {
            type: "input_image",
            image_url: `data:image/png;base64,${samplePng([220, 20, 20])}`,
          },
        ]);
        need(/vermelh/i.test(reply.text), `Resposta inesperada: ${reply.text.slice(0, 80)}`);
        return "Reconheceu a imagem.";
      },
    ],
    [
      "document",
      "Leitura de PDF",
      async () => {
        const reply = await ask(models.economy, [
          { type: "input_text", text: "Qual é o número do protocolo no arquivo? Só o número." },
          {
            type: "input_file",
            filename: "prova.pdf",
            file_data: `data:application/pdf;base64,${samplePdf("Protocolo 48213")}`,
          },
        ]);
        need(reply.text.includes("48213"), `Resposta inesperada: ${reply.text.slice(0, 80)}`);
        return "Leu o número certo.";
      },
    ],
    [
      "image",
      "Criação de imagem",
      async () => {
        const image = await studio.image({
          model: models.image,
          prompt: "Uma balança da justiça simples, azul, fundo branco, sem texto.",
          size: "1024x1024",
        });
        need(image.byteLength > 5_000, "A imagem veio vazia.");
        return `${Math.round(image.byteLength / 1024)} KB.`;
      },
    ],
    [
      "voice",
      "Transcrição de voz",
      async () => {
        const audio = await studio.speak({
          model: "gpt-4o-mini-tts",
          text: "O prazo do recurso é de quinze dias.",
        });
        const text = await studio.transcribe({
          model: models.transcription,
          data: audio,
          mimeType: "audio/mpeg",
          language: "pt",
        });
        need(/prazo/i.test(text) && /recurso/i.test(text), `Transcreveu: ${text.slice(0, 80)}`);
        return `Transcreveu: ${text.slice(0, 80)}`;
      },
    ],
  ];
  const items = await Promise.all(
    steps.map(async ([key, label, run]): Promise<ProofItem> => {
      const start = Date.now();
      try {
        const detail = await run();
        return { key, label, ok: true, detail, ms: Date.now() - start };
      } catch (error) {
        return {
          key,
          label,
          ok: false,
          detail: error instanceof AppError ? error.message : "Falhou por um erro nosso.",
          ms: Date.now() - start,
        };
      }
    }),
  );
  const proof: AiProof = { revision: REVISION, at: new Date().toISOString(), items };
  await writeSetting(db, KEY, proof, userId);
  return proof;
}

export async function proveAiOnce(deps: { db: AppDatabase; studio: OpenAIStudio | null }) {
  const last = await lastAiProof(deps.db);
  if (!deps.studio || last?.revision === REVISION) return "já provada";
  // Marca antes: se a rotina cair no meio, não repete o gasto a cada meia hora.
  await writeSetting(
    deps.db,
    KEY,
    { revision: REVISION, at: new Date().toISOString(), items: [] },
    null,
  );
  const { items } = await runAiProof(deps);
  return items.map((item) => `${item.key}=${item.ok ? "ok" : item.detail}`).join("; ");
}
