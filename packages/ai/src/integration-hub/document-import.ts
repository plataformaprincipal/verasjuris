import { extractDocumentText } from "../text-extraction.js";

/**
 * Leitura local de documentos baixados dos sites oficiais. Sem rede e sem IA:
 * classifica por marcas do texto, valida dígitos verificadores e nunca completa
 * o que não está escrito.
 */

type DocumentKind = {
  key: string;
  label: string;
  /** Conectores para os quais este tipo é esperado. */
  sources: string[];
  /** Todas precisam aparecer. */
  all?: RegExp[];
  /** Cada ocorrência distinta soma um ponto. */
  any: RegExp[];
};

const KINDS: DocumentKind[] = [
  {
    key: "cnis",
    label: "Extrato do CNIS",
    sources: ["cnis", "inss", "dataprev", "crps"],
    all: [/cadastro nacional de informa[cç][oõ]es sociais|\bCNIS\b/i],
    any: [/\bNIT\b/, /v[ií]nculo/i, /remunera[cç]/i, /tipo filiado/i, /compet[eê]ncia/i],
  },
  {
    key: "registrato",
    label: "Relatório do Registrato",
    sources: ["registrato", "banco_central"],
    all: [/registrato|banco central do brasil/i],
    any: [/relacionamentos? financeiros?/i, /empr[eé]stimos/i, /\bCCS\b|\bSCR\b/, /chaves pix/i],
  },
  {
    key: "calculo_judicial",
    label: "Cálculo judicial",
    sources: ["pje_calc", "calculo_juridico"],
    any: [
      /pje-?calc/i,
      /c[aá]lculo jur[ií]dico/i,
      /planilha de c[aá]lculo/i,
      /l[ií]quido devido/i,
      /corre[cç][aã]o monet[aá]ria/i,
      /juros de mora/i,
      /renda mensal inicial|\bRMI\b/i,
    ],
  },
  {
    key: "matricula_imovel",
    label: "Matrícula de imóvel",
    sources: ["onr_saec", "serp", "spu"],
    all: [/matr[ií]cula/i],
    any: [/registro de im[oó]veis/i, /averba[cç]/i, /\bR[.-]?\s?\d+[/-]\d+/, /im[oó]vel/i],
  },
  {
    key: "certidao_protesto",
    label: "Certidão ou consulta de protesto",
    sources: ["cenprot"],
    all: [/protesto/i],
    any: [/tabeli[aã]o/i, /t[ií]tulos?/i, /nada consta|n[aã]o constam?/i],
  },
  {
    key: "certidao_civil",
    label: "Certidão de registro civil",
    sources: ["crc_nacional"],
    all: [/certid[aã]o de (nascimento|casamento|[oó]bito)/i],
    any: [/registro civil/i, /matr[ií]cula/i, /oficial/i],
  },
  {
    key: "certidao_fiscal",
    label: "Certidão de débitos",
    sources: ["pgfn_regularize", "ecac", "sefaz_estaduais", "simples_nacional"],
    all: [/certid[aã]o/i],
    any: [
      /d[eé]bitos/i,
      /d[ií]vida ativa/i,
      /efeitos? de negativa/i,
      /fazenda/i,
      /receita federal/i,
    ],
  },
  {
    key: "extrato_fgts",
    label: "Extrato do FGTS",
    sources: ["fgts_digital"],
    all: [/fgts|fundo de garantia/i],
    any: [/dep[oó]sito/i, /saldo/i, /conta vinculada/i],
  },
  {
    key: "ato_societario",
    label: "Ato societário",
    sources: ["juntas_comerciais", "redesim", "rtdpj_brasil"],
    any: [
      /contrato social/i,
      /junta comercial/i,
      /\bNIRE\b/,
      /altera[cç][aã]o contratual/i,
      /capital social/i,
    ],
  },
  {
    key: "ato_notarial",
    label: "Escritura ou procuração",
    sources: ["censec", "e_notariado"],
    any: [/escritura p[uú]blica/i, /procura[cç][aã]o/i, /tabelionato|tabeli[aã]/i, /outorgante/i],
  },
  {
    key: "decisao",
    label: "Decisão ou acórdão",
    sources: ["stf", "tst", "stj", "tse", "cjf", "tnu", "carf"],
    any: [/ac[oó]rd[aã]o/i, /ementa/i, /relator/i, /decis[aã]o/i, /recurso/i],
  },
];

export type ImportedDocument = {
  status: "processed" | "needs_ocr" | "unreadable";
  kind: { key: string; label: string; confidence: "high" | "medium" } | null;
  /** false = o conteúdo não parece ser do sistema escolhido. */
  matchesSource: boolean | null;
  pageCount: number | null;
  fields: {
    cpfs: string[];
    cnpjs: string[];
    processNumbers: string[];
    dates: string[];
    amountsCents: number[];
    issuedAt: string | null;
    validationCode: string | null;
  };
  /** Vínculos lidos do CNIS, para revisão humana. */
  employment: Array<{ employer: string; cnpj: string | null; start: string; end: string | null }>;
  warnings: string[];
};

const digits = (value: string) => value.replace(/\D/g, "");

function mod11(base: string, weights: number[]): number {
  const sum = [...base].reduce((total, digit, index) => total + Number(digit) * weights[index]!, 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function isValidCpf(value: string): boolean {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  const first = mod11(value.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = mod11(value.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return value.endsWith(`${first}${second}`);
}

export function isValidCnpj(value: string): boolean {
  if (!/^\d{14}$/.test(value) || /^(\d)\1{13}$/.test(value)) return false;
  const weights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const first = mod11(value.slice(0, 12), weights);
  const second = mod11(value.slice(0, 13), [6, ...weights]);
  return value.endsWith(`${first}${second}`);
}

/** Número CNJ: 97 menos o resto do número sem os dígitos, vezes 100, por 97. */
export function isValidProcessNumber(value: string): boolean {
  if (!/^\d{20}$/.test(value)) return false;
  const base = `${value.slice(0, 7)}${value.slice(9)}00`;
  return 98n - (BigInt(base) % 97n) === BigInt(value.slice(7, 9));
}

function toIso(day: string, month: string, year: string): string | null {
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

const unique = <T>(values: T[], limit = 50) => [...new Set(values)].slice(0, limit);
const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[0]);

function readEmployment(text: string): ImportedDocument["employment"] {
  const out: ImportedDocument["employment"] = [];
  for (const line of text.split("\n")) {
    const cnpj = /\d{2}\.\d{3}\.\d{3}(?:\/\d{4}-\d{2})?/.exec(line);
    const dates = [...line.matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)].flatMap(
      (m) => toIso(m[1]!, m[2]!, m[3]!) ?? [],
    );
    if (!cnpj || dates.length === 0) continue;
    const after = line.slice(cnpj.index + cnpj[0].length);
    const employer = (
      /^[\s-]*([^\d]{3,120}?)(?=\s*\d{2}\/|\s{2,}|$)/.exec(after)?.[1] ?? ""
    ).trim();
    if (!employer) continue;
    const full = digits(cnpj[0]);
    out.push({
      employer,
      cnpj: isValidCnpj(full) ? full : null,
      start: dates[0]!,
      end: dates[1] && dates[1] >= dates[0]! ? dates[1] : null,
    });
  }
  return out.slice(0, 200);
}

export async function processImportedDocument(input: {
  data: Uint8Array;
  mimeType: string;
  connectorKey: string;
  /** Texto já reconhecido por OCR, usado quando o arquivo é só imagem. */
  ocr?: { text: string; pageCount: number } | null;
}): Promise<ImportedDocument> {
  const native = await extractDocumentText({ data: input.data, mimeType: input.mimeType });
  const fromOcr = native.ocrRequired && Boolean(input.ocr?.text.trim());
  const extraction = fromOcr
    ? { ...native, text: input.ocr!.text, pageCount: input.ocr!.pageCount }
    : native;
  const empty: ImportedDocument = {
    status: "unreadable",
    kind: null,
    matchesSource: null,
    pageCount: extraction.pageCount,
    fields: {
      cpfs: [],
      cnpjs: [],
      processNumbers: [],
      dates: [],
      amountsCents: [],
      issuedAt: null,
      validationCode: null,
    },
    employment: [],
    warnings: [],
  };
  if (!fromOcr && (extraction.method === "unavailable" || extraction.ocrRequired)) {
    return {
      ...empty,
      status: extraction.ocrRequired ? "needs_ocr" : "unreadable",
      warnings: [
        extraction.ocrRequired
          ? "O arquivo é uma imagem digitalizada e ainda não passou pelo reconhecimento de texto."
          : "Não foi possível ler o arquivo. Use PDF com texto, TXT ou CSV.",
      ],
    };
  }

  const { text } = extraction;
  const scored = KINDS.map((kind) => ({
    kind,
    score: (kind.all ?? []).every((re) => re.test(text))
      ? (kind.all?.length ?? 0) * 2 + kind.any.filter((re) => re.test(text)).length
      : 0,
  })).sort((a, b) => b.score - a.score);
  const best = scored[0];
  const recognized = best && best.score >= 3 ? best : null;
  const expected = KINDS.filter((kind) => kind.sources.includes(input.connectorKey));

  const cpfCandidates = matches(text, /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g).map(digits);
  const cnpjCandidates = matches(text, /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g).map(digits);
  const processCandidates = matches(text, /\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/g).map(digits);
  const warnings: string[] = [];
  if (fromOcr) warnings.push("Texto lido por OCR. Confira números e nomes com o original.");
  const invalid =
    cpfCandidates.filter((v) => !isValidCpf(v)).length +
    cnpjCandidates.filter((v) => !isValidCnpj(v)).length +
    processCandidates.filter((v) => !isValidProcessNumber(v)).length;
  if (invalid > 0)
    warnings.push(`${invalid} número(s) com dígito verificador inválido, ignorado(s).`);
  if (extraction.warnings.includes("text_truncated")) {
    warnings.push("Documento muito longo: só o início foi lido.");
  }

  const matchesSource =
    expected.length === 0
      ? null
      : recognized !== null && expected.some((kind) => kind.key === recognized.kind.key);
  if (matchesSource === false) {
    warnings.push("O conteúdo não parece ser do sistema escolhido. Confira o arquivo.");
  }
  const issued =
    /(?:emitid[oa]|expedid[oa]|data (?:da|de) emiss[aã]o)[^\d]{0,30}(\d{2})\/(\d{2})\/(\d{4})/i.exec(
      text,
    );
  const validation =
    /c[oó]digo (?:de )?(?:verifica[cç][aã]o|valida[cç][aã]o|autentica[cç][aã]o|controle)[^\w]{1,6}([A-Z0-9][A-Z0-9.-]{5,60})/i.exec(
      text,
    );
  const employment = recognized?.kind.key === "cnis" ? readEmployment(text) : [];
  if (recognized?.kind.key === "cnis" && employment.length === 0) {
    warnings.push("Nenhum vínculo foi lido com segurança. Faça a conferência manual.");
  }

  return {
    status: "processed",
    kind: recognized
      ? {
          key: recognized.kind.key,
          label: recognized.kind.label,
          confidence: recognized.score >= 5 ? "high" : "medium",
        }
      : null,
    matchesSource,
    pageCount: extraction.pageCount,
    fields: {
      cpfs: unique(cpfCandidates.filter(isValidCpf)),
      cnpjs: unique(cnpjCandidates.filter(isValidCnpj)),
      processNumbers: unique(processCandidates.filter(isValidProcessNumber)),
      dates: unique(
        [...text.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)].flatMap(
          (m) => toIso(m[1]!, m[2]!, m[3]!) ?? [],
        ),
      ),
      amountsCents: unique(
        [...text.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})\b/g)].map((m) =>
          Number(`${digits(m[1]!)}${m[2]}`),
        ),
      ),
      issuedAt: issued ? toIso(issued[1]!, issued[2]!, issued[3]!) : null,
      validationCode: validation?.[1] ?? null,
    },
    employment,
    warnings,
  };
}
