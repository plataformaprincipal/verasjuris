/** Fatos técnicos de um arquivo: resumo criptográfico, metadados, versões e assinaturas. */
import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";

export type FileFacts = {
  name: string;
  sha256: string;
  size: number;
  /** [medida, valor] na ordem em que aparecem no relatório. */
  facts: Array<[string, string]>;
  /** O que chama atenção, sem conclusão. */
  alerts: string[];
};

const when = (value: Date | undefined) =>
  value && !Number.isNaN(value.getTime())
    ? value.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : "";
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
const quiet = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

async function pdfFacts(data: Buffer, out: FileFacts) {
  const raw = data.toString("latin1");
  const doc = await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false }).catch(
    () => null,
  );
  const created = quiet(() => doc?.getCreationDate());
  const modified = quiet(() => doc?.getModificationDate());
  out.facts.push(
    ["Páginas", doc ? String(doc.getPageCount()) : ""],
    ["Programa que criou", quiet(() => doc?.getCreator()) ?? ""],
    ["Programa que gravou", quiet(() => doc?.getProducer()) ?? ""],
    ["Autor declarado", quiet(() => doc?.getAuthor()) ?? ""],
    ["Criado em", when(created)],
    ["Alterado em", when(modified)],
    ["Gravações no arquivo", String(count(raw, /%%EOF/g))],
  );
  // O último trecho assinado precisa ir até o fim: o que sobra entrou depois da assinatura.
  const ranges = [...raw.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)].map(
    (match) => Number(match[3]) + Number(match[4]),
  );
  const kinds = [...raw.matchAll(/\/SubFilter\s*\/([\w.]+)/g)].map((match) => match[1]!);
  out.facts.push([
    "Assinaturas digitais",
    ranges.length
      ? `${ranges.length} (${[...new Set(kinds)].join(", ") || "tipo não lido"})`
      : "Nenhuma",
  ]);
  if (ranges.length && Math.max(...ranges) < data.length - 2) {
    out.alerts.push("Há conteúdo gravado depois da última assinatura.");
  }
  if (!ranges.length && count(raw, /%%EOF/g) > 1) {
    out.alerts.push("O arquivo foi gravado mais de uma vez. Pode ser só um salvamento.");
  }
  if (created && modified && modified.getTime() - created.getTime() > 60_000) {
    out.alerts.push("A data de alteração é posterior à de criação.");
  }
  if (/\/Encrypt\b/.test(raw)) out.alerts.push("O arquivo tem proteção por senha ou permissão.");
}

function officeFacts(data: Buffer, out: FileFacts) {
  const files = quiet(() =>
    unzipSync(data, {
      filter: (file) =>
        /^(docProps\/(core|app)\.xml|word\/(document|comments)\.xml)$/.test(file.name) &&
        file.originalSize < 20_000_000,
    }),
  );
  if (!files) {
    out.alerts.push("O arquivo não abriu: pode estar corrompido ou protegido por senha.");
    return;
  }
  const read = (name: string) => (files[name] ? strFromU8(files[name]!) : "");
  const core = read("docProps/core.xml");
  const app = read("docProps/app.xml");
  const tag = (xml: string, name: string) =>
    xml.match(new RegExp(`<(?:\\w+:)?${name}[^>]*>([^<]*)<`))?.[1]?.trim() ?? "";
  const stamp = (name: string) => {
    const value = tag(core, name);
    return value ? new Date(value) : undefined;
  };
  const body = read("word/document.xml");
  const changes = count(body, /<w:(ins|del) /g);
  out.facts.push(
    ["Autor declarado", tag(core, "creator")],
    ["Alterado por", tag(core, "lastModifiedBy")],
    ["Criado em", when(stamp("created"))],
    ["Alterado em", when(stamp("modified"))],
    ["Revisões", tag(core, "revision")],
    ["Programa", tag(app, "Application")],
    ["Minutos de edição", tag(app, "TotalTime")],
    ["Alterações controladas", String(changes)],
    ["Comentários", String(count(read("word/comments.xml"), /<w:comment /g))],
  );
  if (changes) out.alerts.push("Há alterações controladas ainda dentro do arquivo.");
  if (
    tag(core, "creator") &&
    tag(core, "lastModifiedBy") &&
    tag(core, "creator") !== tag(core, "lastModifiedBy")
  ) {
    out.alerts.push("Quem gravou por último não é quem consta como autor.");
  }
}

const EXIF: Record<number, string> = {
  271: "Marca do aparelho",
  272: "Modelo do aparelho",
  305: "Programa",
  306: "Alterada em",
  36867: "Fotografada em",
};
function jpegFacts(data: Buffer, out: FileFacts) {
  const start = data.indexOf("Exif\0\0", 0, "latin1");
  if (start < 0 || start > 65_536) {
    out.facts.push(["Dados da câmera", "Ausentes"]);
    out.alerts.push("Sem dados da câmera. Aplicativos de mensagem costumam apagar esses dados.");
    return;
  }
  const at = start + 6;
  const little = data.toString("latin1", at, at + 2) === "II";
  const u16 = (offset: number) => (little ? data.readUInt16LE(offset) : data.readUInt16BE(offset));
  const u32 = (offset: number) => (little ? data.readUInt32LE(offset) : data.readUInt32BE(offset));
  let place = false;
  const walk = (offset: number, depth: number) => {
    const total = Math.min(u16(offset), 200);
    for (let i = 0; i < total; i += 1) {
      const entry = offset + 2 + i * 12;
      const id = u16(entry);
      if (id === 0x8825) place = true;
      if (id === 0x8769 && depth < 2) walk(at + u32(entry + 8), depth + 1);
      const name = EXIF[id];
      if (!name) continue;
      const size = Math.min(u32(entry + 4), 200);
      const from = size > 4 ? at + u32(entry + 8) : entry + 8;
      const value = data
        .toString("latin1", from, from + size)
        .replace(/\0.*$/s, "")
        .trim();
      if (value) out.facts.push([name, value]);
      if (id === 0x0131 && /photoshop|gimp|snapseed|canva|lightroom|picsart/i.test(value)) {
        out.alerts.push(`A imagem passou por um programa de edição: ${value}.`);
      }
    }
  };
  quiet(() => walk(at + u32(at + 4), 0));
  out.facts.push(["Localização gravada", place ? "Sim" : "Não"]);
}

/** Conversa exportada do WhatsApp: período, mensagens apagadas e saltos no relógio. */
function chatFacts(data: Buffer, out: FileFacts) {
  const lines = data.toString("utf8").split(/\r?\n/);
  const dates = lines.flatMap((line) => {
    const match = line.match(
      /^\u200e?\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/,
    );
    if (!match) return [];
    const [, day, month, year, hour, minute, second] = match.map(Number) as number[];
    return [
      Date.UTC(year! < 100 ? 2_000 + year! : year!, month! - 1, day, hour, minute, second || 0),
    ];
  });
  out.facts.push(["Linhas", String(lines.length)]);
  if (dates.length < 3) return;
  const show = (value: number) =>
    new Date(value).toLocaleString("pt-BR", {
      timeZone: "UTC",
      dateStyle: "short",
      timeStyle: "short",
    });
  const deleted = lines.filter((line) =>
    /mensagem (foi )?apagada|apagou esta mensagem|message was deleted/i.test(line),
  ).length;
  const back = dates.filter((value, i) => i > 0 && value < dates[i - 1]! - 60_000).length;
  out.facts.push(
    ["Mensagens com data", String(dates.length)],
    ["Primeira mensagem", show(dates[0]!)],
    ["Última mensagem", show(dates.at(-1)!)],
    ["Mensagens apagadas", String(deleted)],
    [
      "Mídias não incluídas",
      String(lines.filter((line) => /m[ií]dia oculta|media omitted/i.test(line)).length),
    ],
  );
  if (deleted) out.alerts.push(`Há ${deleted} mensagem(ns) apagada(s) na conversa.`);
  if (back) out.alerts.push(`Em ${back} ponto(s) a data volta no tempo.`);
  out.alerts.push("Texto exportado pode ser editado. O aparelho de origem é a melhor prova.");
}

const REAL: Array<[string, (data: Buffer) => boolean]> = [
  ["application/pdf", (data) => data.toString("latin1", 0, 5) === "%PDF-"],
  ["image/jpeg", (data) => data[0] === 0xff && data[1] === 0xd8],
  ["image/png", (data) => data.toString("latin1", 1, 4) === "PNG"],
];

export async function fileFacts(file: {
  name: string;
  mimeType: string;
  data: Buffer;
}): Promise<FileFacts> {
  const { data, mimeType } = file;
  const out: FileFacts = {
    name: file.name,
    sha256: createHash("sha256").update(data).digest("hex"),
    size: data.length,
    facts: [
      ["Tamanho", `${data.length.toLocaleString("pt-BR")} bytes`],
      ["Tipo", mimeType],
    ],
    alerts: [],
  };
  const check = REAL.find(([type]) => type === mimeType);
  if (check && !check[1](data)) out.alerts.push("O conteúdo não corresponde ao tipo do arquivo.");
  if (mimeType === "application/pdf") await pdfFacts(data, out);
  else if (mimeType === "image/jpeg") jpegFacts(data, out);
  else if (mimeType.includes("openxmlformats")) officeFacts(data, out);
  else if (mimeType === "text/plain") chatFacts(data, out);
  out.facts = out.facts.filter(([, value]) => value);
  return out;
}
