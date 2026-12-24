import { AppError } from "@verasjuris/types";
import type {
  CourtDecisionRecord,
  CourtDocumentRecord,
  CourtHearingRecord,
  CourtIntegrationCapability,
  CourtIntegrationHealth,
  CourtIntegrationProvider,
  CourtMovementRecord,
  CourtProcessRecord,
  CourtProcessSearchInput,
} from "./court-integration-provider.js";

/**
 * Datajud — API Pública do CNJ (https://api-publica.datajud.cnj.jus.br).
 *
 * - Autenticação por chave pública publicada pelo CNJ
 *   (https://datajud-wiki.cnj.jus.br/api-publica/acesso/), enviada como
 *   `Authorization: APIKey <chave>`. A chave pode mudar: fica em DATAJUD_API_KEY.
 * - Retorna metadados do processo (classe, assuntos, órgão julgador, grau) e
 *   movimentações. Não retorna partes nem advogados, nem documentos.
 * - Uso sujeito ao termo de uso da API pública do CNJ.
 */

export const DATAJUD_PROVIDER_ID = "datajud" as const;
export const DATAJUD_DEFAULT_BASE_URL = "https://api-publica.datajud.cnj.jus.br";

const STATE_CODE_TO_UF: Record<string, string> = {
  "01": "AC",
  "02": "AL",
  "03": "AP",
  "04": "AM",
  "05": "BA",
  "06": "CE",
  "07": "DFT",
  "08": "ES",
  "09": "GO",
  "10": "MA",
  "11": "MT",
  "12": "MS",
  "13": "MG",
  "14": "PA",
  "15": "PB",
  "16": "PR",
  "17": "PE",
  "18": "PI",
  "19": "RJ",
  "20": "RN",
  "21": "RS",
  "22": "RO",
  "23": "RR",
  "24": "SC",
  "25": "SE",
  "26": "SP",
  "27": "TO",
};

/** Dígito verificador módulo 97 (Resolução CNJ 65/2008). */
export function isValidCnjNumber(value: string): boolean {
  const n = value.replace(/\D/g, "");
  if (!/^\d{20}$/.test(n)) return false;
  const base = `${n.slice(0, 7)}${n.slice(9)}${n.slice(7, 9)}`;
  let remainder = 0;
  for (const digit of base) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1;
}

/** Alias do tribunal no Datajud a partir do segmento J e do código TR do número CNJ. */
export function datajudAliasFromCnj(value: string): string | null {
  const n = value.replace(/\D/g, "");
  if (!/^\d{20}$/.test(n)) return null;
  const segment = Number(n.slice(13, 14));
  const code = n.slice(14, 16);
  const num = Number(code);
  switch (segment) {
    case 3:
      return code === "00" ? "STJ" : null;
    case 4:
      return num >= 1 && num <= 6 ? `TRF${num}` : null;
    case 5:
      if (code === "00") return "TST";
      return num >= 1 && num <= 24 ? `TRT${num}` : null;
    case 6: {
      if (code === "00") return "TSE";
      const uf = STATE_CODE_TO_UF[code];
      return uf ? `TRE-${uf}` : null;
    }
    case 7:
      return code === "00" ? "STM" : null;
    case 8: {
      const uf = STATE_CODE_TO_UF[code];
      return uf ? `TJ${uf}` : null;
    }
    case 9:
      return code === "13" ? "TJMMG" : code === "21" ? "TJMRS" : code === "26" ? "TJMSP" : null;
    default:
      return null;
  }
}

export type DatajudMovement = {
  code: number | null;
  name: string;
  occurredAt: string | null;
  complements: string[];
  courtBody: string | null;
};

export type DatajudProcess = {
  id: string;
  tribunal: string;
  processNumber: string;
  degree: string | null;
  className: string | null;
  classCode: number | null;
  subjects: Array<{ code: number | null; name: string }>;
  courtBody: string | null;
  courtBodyCode: number | null;
  filedAt: string | null;
  confidentialityLevel: number | null;
  system: string | null;
  format: string | null;
  lastUpdatedAt: string | null;
  movements: DatajudMovement[];
};

type Raw = Record<string, unknown>;

function rec(value: unknown): Raw {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {};
}

function arr(value: unknown): Raw[] {
  return Array.isArray(value) ? value.map(rec) : [];
}

function text(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? s : null;
}

function int(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Datajud usa "2023-05-10T14:22:31.000Z" ou "20230510142231". */
export function parseDatajudTimestamp(value: unknown): string | null {
  const s = text(value);
  if (!s) return null;
  if (/^\d{14}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}.000Z`;
  }
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00.000Z`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseDatajudHit(hit: Raw): DatajudProcess | null {
  const source = rec(hit._source);
  const processNumber = text(source.numeroProcesso)?.replace(/\D/g, "") ?? null;
  const tribunal = text(source.tribunal);
  if (!processNumber || !tribunal) return null;
  const classe = rec(source.classe);
  const orgao = rec(source.orgaoJulgador);
  const movements = arr(source.movimentos)
    .map((m) => ({
      code: int(m.codigo),
      name: text(m.nome) ?? "Movimentação",
      occurredAt: parseDatajudTimestamp(m.dataHora),
      complements: arr(m.complementosTabelados)
        .map((c) => [text(c.nome), text(c.descricao)].filter(Boolean).join(": "))
        .filter((c): c is string => Boolean(c)),
      courtBody: text(rec(m.orgaoJulgador).nomeOrgao),
    }))
    .sort((a, b) => (a.occurredAt ?? "").localeCompare(b.occurredAt ?? ""));
  return {
    id: text(hit._id) ?? `${tribunal}_${processNumber}`,
    tribunal: tribunal.toUpperCase(),
    processNumber,
    degree: text(source.grau),
    className: text(classe.nome),
    classCode: int(classe.codigo),
    subjects: arr(source.assuntos).map((a) => ({ code: int(a.codigo), name: text(a.nome) ?? "" })),
    courtBody: text(orgao.nome),
    courtBodyCode: int(orgao.codigo),
    filedAt: parseDatajudTimestamp(source.dataAjuizamento),
    confidentialityLevel: int(source.nivelSigilo),
    system: text(rec(source.sistema).nome),
    format: text(rec(source.formato).nome),
    lastUpdatedAt: parseDatajudTimestamp(source.dataHoraUltimaAtualizacao),
    movements,
  };
}

export type DatajudStatistics = {
  encontrados: number;
  /** O CNJ corta a contagem em 10 mil: o total pode ser maior. */
  encontradosOuMais: boolean;
  amostra: number;
  comDecisao: number;
  resultados: Array<{ resultado: string; quantidade: number; percentual: number }>;
  diasAteDecisao: { mediana: number; menor: number; maior: number; processos: number } | null;
  varas: Array<{ vara: string; processos: number }>;
  graus: Array<{ grau: string; processos: number }>;
};

/** Movimentos de julgamento nas tabelas unificadas do CNJ. */
const OUTCOMES: Record<number, string> = {
  219: "Procedente",
  220: "Improcedente",
  221: "Procedente em parte",
  466: "Acordo homologado",
  454: "Extinto sem julgar o mérito",
  456: "Extinto sem julgar o mérito",
  459: "Extinto sem julgar o mérito",
  463: "Desistência",
};

export function summarizeDatajud(
  processes: DatajudProcess[],
  total: { found: number; atLeast: boolean },
): DatajudStatistics {
  const tally = (values: string[]) =>
    [...values.reduce((map, v) => map.set(v, (map.get(v) ?? 0) + 1), new Map<string, number>())]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
  const outcomes: string[] = [];
  const days: number[] = [];
  for (const item of processes) {
    // Vale a primeira decisão: recurso e execução vêm depois.
    const decision = item.movements.find((m) => m.code !== null && OUTCOMES[m.code]);
    if (!decision) continue;
    outcomes.push(OUTCOMES[decision.code!]!);
    if (item.filedAt && decision.occurredAt) {
      const elapsed = (Date.parse(decision.occurredAt) - Date.parse(item.filedAt)) / 86_400_000;
      if (elapsed >= 0) days.push(Math.round(elapsed));
    }
  }
  days.sort((a, b) => a - b);
  const middle = Math.floor(days.length / 2);
  return {
    encontrados: total.found,
    encontradosOuMais: total.atLeast,
    amostra: processes.length,
    comDecisao: outcomes.length,
    resultados: tally(outcomes).map(([resultado, quantidade]) => ({
      resultado,
      quantidade,
      percentual: Math.round((quantidade / outcomes.length) * 1000) / 10,
    })),
    diasAteDecisao: days.length
      ? {
          mediana:
            days.length % 2 ? days[middle]! : Math.round((days[middle - 1]! + days[middle]!) / 2),
          menor: days[0]!,
          maior: days.at(-1)!,
          processos: days.length,
        }
      : null,
    varas: tally(processes.flatMap((p) => p.courtBody ?? [])).map(([vara, processos]) => ({
      vara,
      processos,
    })),
    graus: tally(processes.flatMap((p) => p.degree ?? [])).map(([grau, processos]) => ({
      grau,
      processos,
    })),
  };
}

export type DatajudProviderOptions = {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
};

// 504 e demora indicam saturação no CNJ: repetir só piora e estoura o tempo da função.
const RETRYABLE = new Set([408, 429, 500, 502, 503]);

/** A página do CNJ mostra "Authorization: APIKey xxx". Aceita a cópia da linha inteira. */
const cleanKey = (value: string) =>
  value
    .replace(/[^\x21-\x7e]+/g, " ")
    .replace(/^.*\bapikey\b[\s:]*/i, "")
    .replace(/["'\s]/g, "");

function failureReason(error: unknown, timeoutMs: number): string {
  const { name, cause } = (error ?? {}) as { name?: string; cause?: { code?: unknown } };
  if (name === "AbortError") {
    return `O Datajud não respondeu em ${Math.round(timeoutMs / 1000)} segundos.`;
  }
  const code = typeof cause?.code === "string" ? ` (${cause.code})` : "";
  return `Não foi possível consultar o Datajud agora${code}.`;
}

export class DatajudProvider implements CourtIntegrationProvider {
  readonly id = DATAJUD_PROVIDER_ID;
  readonly capabilities: readonly CourtIntegrationCapability[] = [
    "searchProcess",
    "getProcess",
    "getMovements",
  ];
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: DatajudProviderOptions) {
    const key = options.apiKey
      .trim()
      .replace(/^["']|["']$/g, "")
      .replace(/^(?:authorization:\s*)?(?:apikey\s+)?/i, "")
      .trim();
    if (!key) throw new AppError("NOT_CONFIGURED", "DATAJUD_API_KEY não configurada.");
    this.apiKey = cleanKey(key);
    this.baseUrl = (options.baseUrl ?? DATAJUD_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 50_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private async search(alias: string, body: unknown, signal?: AbortSignal): Promise<Raw[]> {
    return arr((await this.request(alias, body, signal)).hits);
  }

  private async request(alias: string, body: unknown, signal?: AbortSignal): Promise<Raw> {
    const url = `${this.baseUrl}/api_publica_${alias.toLowerCase()}/_search`;
    let attempt = 0;
    for (;;) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        const response = await this.fetchImpl(url, {
          method: "POST",
          headers: { Authorization: `APIKey ${this.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) {
          throw new AppError(
            "EXTERNAL_SERVICE_ERROR",
            response.status === 401
              ? "O CNJ trocou a chave pública (HTTP 401). No Admin, abra Datajud em Integrações e cole a chave atual."
              : "O Datajud bloqueou o acesso (HTTP 403).",
          );
        }
        if (response.status === 404) return {};
        if (RETRYABLE.has(response.status) && attempt < this.maxRetries) {
          attempt += 1;
          await this.sleep(800 * 2 ** attempt);
          continue;
        }
        if (!response.ok) {
          throw new AppError(
            "EXTERNAL_SERVICE_ERROR",
            `O Datajud respondeu HTTP ${response.status}.`,
          );
        }
        const json = rec(await response.json());
        return rec(json.hits);
      } catch (error) {
        if (error instanceof AppError) throw error;
        const timedOut = (error as { name?: string }).name === "AbortError";
        if (attempt < this.maxRetries && !timedOut) {
          attempt += 1;
          await this.sleep(800 * 2 ** attempt);
          continue;
        }
        throw new AppError("EXTERNAL_SERVICE_ERROR", failureReason(error, this.timeoutMs));
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    }
  }

  /** Todos os registros (um por grau) do processo no tribunal derivado do número. */
  async fetchByNumber(cnjNumber: string, signal?: AbortSignal): Promise<DatajudProcess[]> {
    const number = cnjNumber.replace(/\D/g, "");
    const alias = datajudAliasFromCnj(number);
    if (!alias) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Não foi possível identificar o tribunal pelo número CNJ para consultar o Datajud.",
      );
    }
    const hits = await this.search(
      alias,
      { query: { match: { numeroProcesso: number } }, size: 10 },
      signal,
    );
    return hits.map(parseDatajudHit).filter((p): p is DatajudProcess => p !== null);
  }

  /**
   * Estatística de uma amostra dos processos mais recentes. O CNJ não informa partes; o resultado é
   * lido dos códigos nacionais de movimentação (tabelas unificadas).
   */
  async statistics(
    input: { tribunal: string; assunto?: string; classe?: string; vara?: string; size?: number },
    signal?: AbortSignal,
  ): Promise<DatajudStatistics> {
    const alias = input.tribunal.toLowerCase();
    if (!/^[a-z]{2,6}\d{0,2}(-[a-z]{2,3})?$/.test(alias)) {
      throw new AppError("VALIDATION_ERROR", "Informe a sigla do tribunal, como TJPB ou TRT13.");
    }
    const match = (field: string, query: string) => ({
      match: { [field]: { query, operator: "and" } },
    });
    const must = [
      ...(input.assunto ? [match("assuntos.nome", input.assunto)] : []),
      ...(input.classe ? [match("classe.nome", input.classe)] : []),
      ...(input.vara ? [match("orgaoJulgador.nome", input.vara)] : []),
    ];
    if (must.length === 0) {
      throw new AppError("VALIDATION_ERROR", "Informe o assunto, a classe ou a vara.");
    }
    const hits = await this.request(
      alias,
      {
        size: Math.min(input.size ?? 200, 300),
        query: { bool: { must } },
        _source: [
          "numeroProcesso",
          "tribunal",
          "grau",
          "classe",
          "orgaoJulgador",
          "dataAjuizamento",
          "movimentos.codigo",
          "movimentos.nome",
          "movimentos.dataHora",
        ],
      },
      signal,
    );
    const total = rec(hits.total);
    return summarizeDatajud(
      arr(hits.hits)
        .map(parseDatajudHit)
        .filter((item): item is DatajudProcess => item !== null),
      { found: int(total.value) ?? 0, atLeast: total.relation === "gte" },
    );
  }

  /** Prova de funcionamento: pega um processo público qualquer e o relê pelo número. */
  async probe(alias = "tjpb"): Promise<string> {
    const [first] = await this.search(alias, { query: { match_all: {} }, size: 1 });
    const number = first ? parseDatajudHit(first)?.processNumber : undefined;
    const [found] = number ? await this.fetchByNumber(number) : [];
    if (!found || found.movements.length === 0) {
      throw new AppError("EXTERNAL_SERVICE_ERROR", "O Datajud respondeu sem processo legível.");
    }
    const sample = await this.statistics({ tribunal: alias, assunto: "dano moral", size: 50 }).then(
      (item) => `Estatística: ${item.amostra} processos, ${item.comDecisao} com decisão.`,
      () => "Estatística não respondeu.",
    );
    return `${found.tribunal}: processo público lido com ${found.movements.length} movimentações. ${sample}`;
  }

  async searchProcess(input: CourtProcessSearchInput): Promise<readonly CourtProcessRecord[]> {
    const processes = await this.fetchByNumber(input.query, input.signal);
    return processes.map((p) => ({
      externalId: `${p.tribunal}:${p.processNumber}`,
      caseNumber: p.processNumber,
      tribunal: p.tribunal,
      status: p.degree,
      providerKey: this.id,
    }));
  }

  async getProcess(externalId: string, signal?: AbortSignal): Promise<CourtProcessRecord | null> {
    const number = externalId.split(":").pop() ?? externalId;
    const [first] = await this.fetchByNumber(number, signal);
    return first
      ? {
          externalId: `${first.tribunal}:${first.processNumber}`,
          caseNumber: first.processNumber,
          tribunal: first.tribunal,
          status: first.degree,
          providerKey: this.id,
        }
      : null;
  }

  async getMovements(
    processExternalId: string,
    signal?: AbortSignal,
  ): Promise<readonly CourtMovementRecord[]> {
    const number = processExternalId.split(":").pop() ?? processExternalId;
    const processes = await this.fetchByNumber(number, signal);
    return processes.flatMap((p) =>
      p.movements.map((m, index) => ({
        externalId: `${p.id}:${m.code ?? "x"}:${m.occurredAt ?? index}`,
        occurredAt: m.occurredAt,
        summary: [m.name, ...m.complements].join(" — "),
      })),
    );
  }

  async getHearings(): Promise<readonly CourtHearingRecord[]> {
    return [];
  }

  async getDecisions(): Promise<readonly CourtDecisionRecord[]> {
    return [];
  }

  async getDocuments(): Promise<readonly CourtDocumentRecord[]> {
    return [];
  }

  async healthCheck(): Promise<CourtIntegrationHealth> {
    return {
      status: "ok",
      detail: "Datajud configurado (chave pública do CNJ). Sem partes, advogados ou documentos.",
      checkedAt: new Date().toISOString(),
    };
  }
}
