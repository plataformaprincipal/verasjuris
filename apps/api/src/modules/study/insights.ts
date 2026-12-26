/**
 * Entendimentos por área, tirados dos dados abertos do STJ (licença CC-BY).
 * Nada é escrito por IA: a ementa é a oficial, com número, data e link.
 */
import { insightChoices, legalInsights, type AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { findLegalArea, LEGAL_AREAS } from "@verasjuris/validation";
import { and, count, desc, eq, ilike, inArray, max, sql, type SQL } from "drizzle-orm";
import { EntitlementService } from "../finance/entitlement-service.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

const HOST = "dadosabertos.web.stj.jus.br";
const KEY = "insights_sync";
const PANELS = [
  "primeira-turma",
  "segunda-turma",
  "terceira-turma",
  "quarta-turma",
  "quinta-turma",
  "sexta-turma",
  "primeira-secao",
  "segunda-secao",
  "terceira-secao",
  "corte-especial",
] as const;
const DAY = 86_400_000;
const PER_AREA_FILE = 40;
const KEEP_PER_AREA = 200;
const MAX_BYTES = 40 * 1024 * 1024;
/** Abaixo disto a assinatura não fica à venda. */
const MINIMUM = 30;

type Fetch = typeof fetch;

/** Só o domínio do STJ, sem seguir desvio e com teto de tamanho. */
async function getJson(fetchImpl: Fetch, address: string): Promise<unknown> {
  const url = new URL(address);
  if (url.protocol !== "https:" || url.hostname !== HOST)
    throw new Error("Endereço não permitido.");
  const response = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`O STJ respondeu ${response.status}.`);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) {
    throw new Error("Arquivo grande demais.");
  }
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new Error("Arquivo grande demais.");
  return JSON.parse(text) as unknown;
}

/**
 * O tribunal abre a ementa com o ramo do direito. Estes ramos decidem sozinhos: sem isso,
 * "guarda municipal" iria para Família e "adoção de laudo" para Infância.
 */
const BRANCHES: Array<[RegExp, string]> = [
  [/TRIBUT[ÁA]RI|EXECU[ÇC][ÃA]O FISCAL/, "tributario"],
  [/PREVIDENCI[ÁA]RIO/, "previdenciario"],
  [/AMBIENTAL/, "ambiental"],
  [/MILITAR/, "militar"],
];
/** Do mais específico ao mais geral: a primeira regra que casar vale. */
const RULES: Array<[RegExp, string]> = [
  [/SERVIDOR(A|ES|AS)? P[ÚU]BLIC|PROCESSO ADMINISTRATIVO DISCIPLINAR/, "servidor_publico"],
  [/MARIA DA PENHA|VIOL[ÊE]NCIA DOM[ÉE]STICA|MEDIDAS? PROTETIVAS?/, "violencia_domestica"],
  [
    /ATO INFRACIONAL|ESTATUTO DA CRIAN[ÇC]A|VARA DA INF[ÂA]NCIA|DESTITUI[ÇC][ÃA]O DO PODER FAMILIAR|ADO[ÇC][ÃA]O (DE (MENOR|CRIAN)|INTERNACIONAL|UNILATERAL|[ÀA] BRASILEIRA)|A[ÇC][ÃA]O DE ADO[ÇC][ÃA]O/,
    "infancia_e_juventude",
  ],
  [
    /HABEAS CORPUS(?!.*MAT[ÉE]RIA C[ÍI]VEL)|(?<!CL[ÁA]USULA )\bPENAL\b|TR[ÁA]FICO DE DROGAS|\bCRIMES?\b/,
    "criminal",
  ],
  [/RECUPERA[ÇC][ÃA]O JUDICIAL|\bFAL[ÊE]NCIA/, "recuperacao_e_falencia"],
  [
    /PLANO DE SA[ÚU]DE|SA[ÚU]DE SUPLEMENTAR|MEDICAMENTO|ERRO M[ÉE]DICO|OPERADORA DE SA[ÚU]DE|TRATAMENTO M[ÉE]DICO|DIREITO [ÀA] SA[ÚU]DE/,
    "saude",
  ],
  [
    /\bINVENT[ÁA]RIO|DIREITO DAS SUCESS|TESTAMENT[OÁ]|HERAN[ÇC]A|PARTILHA DE BENS|PETI[ÇC][ÃA]O DE HERAN/,
    "sucessoes",
  ],
  [
    /PENS[ÃA]O ALIMENT|(A[ÇC][ÃA]O|EXECU[ÇC][ÃA]O|REVISIONAL|EXONERA[ÇC][ÃA]O) DE ALIMENTOS|DIV[ÓO]RCIO|GUARDA (COMPARTILHADA|UNILATERAL|D[OE]S? (MENOR|FILH|CRIAN))|DIREITO DE FAM[ÍI]LIA|RECONHECIMENTO DE UNI[ÃA]O EST[ÁA]VEL|PATERNIDADE/,
    "familia",
  ],
  [
    /PREVIDENCI[ÁA]RI|APOSENTADORIA|\bINSS\b|BENEF[ÍI]CIO ASSISTENCIAL|PENS[ÃA]O POR MORTE|TEMPO ESPECIAL/,
    "previdenciario",
  ],
  [
    /TRIBUT[ÁA]RI|EXECU[ÇC][ÃA]O FISCAL|\b(ICMS|IPTU|ISSQN|ISS|IPI|IRPJ|CSLL)\b|\bPIS\b|IMPOSTO|\bCOFINS\b/,
    "tributario",
  ],
  [
    /PROPRIEDADE INDUSTRIAL|\bREGISTRO DE MARCA|\bUSO DE MARCA|\bINPI\b|PATENTE|DIREITOS? AUTORA/,
    "propriedade_intelectual",
  ],
  [/\bLGPD\b|PROVEDOR(ES)? DE|MARCO CIVIL DA INTERNET|REDE SOCIAL/, "digital_e_lgpd"],
  [/AMBIENTAL/, "ambiental"],
  [/LICITA[ÇC]|IMPROBIDADE|CONTRATO ADMINISTRATIVO/, "compliance_e_licitacoes"],
  [/MILITAR/, "militar"],
  [
    /HOMOLOGA[ÇC][ÃA]O DE (DECIS[ÃA]O|SENTEN[ÇC]A) ESTRANGEIRA|SENTEN[ÇC]A ESTRANGEIRA|EXPULS[ÃA]O DE ESTRANGEIR|REF[ÚU]GIO/,
    "internacional_e_migracao",
  ],
  [/REFORMA AGR[ÁA]RIA|IM[ÓO]VEL RURAL|ARRENDAMENTO RURAL/, "agrario_e_rural"],
  [/\bLOCA[ÇC][ÃA]O|DESPEJO|\bALUGU[ÉE]/, "locacao"],
  [/CONDOM[ÍI]NIO|CONDOMINIA/, "condominio"],
  [/SEGURADORA|CONTRATO DE SEGURO|\bSEGURO (DE VIDA|HABITACIONAL|GARANTIA|OBRIGAT)/, "seguros"],
  [/TRANSPORTE A[ÉE]REO|COMPANHIA A[ÉE]REA/, "transporte_e_turismo"],
  [/TELEFONIA|TELECOMUNICA|ENERGIA EL[ÉE]TRICA/, "telefonia_e_energia"],
  [
    /BANC[ÁA]RI|ALIENA[ÇC][ÃA]O FIDUCI[ÁA]RIA|C[ÉE]DULA DE CR[ÉE]DITO|INSTITUI[ÇC][ÃA]O FINANCEIRA/,
    "bancario",
  ],
  [
    /IMOBILI[ÁA]RI|USUCAPI[ÃA]O|INCORPORADORA|REGISTRO DE IM[ÓO]VE|COMPRA E VENDA DE IM[ÓO]VE/,
    "imobiliario",
  ],
  [/CONSUMIDOR|CONSUMERISTA/, "consumidor"],
  [/TR[ÂA]NSITO(?! EM JULGADO)/, "transito"],
  [/EMPRESARIAL|SOCIET[ÁA]RI|DISSOLU[ÇC][ÃA]O PARCIAL/, "empresarial"],
  [
    /\bENSINO|DIPLOMA|\bFIES\b|DIREITO ELEITORAL|JUSTI[ÇC]A DESPORTIVA/,
    "educacao_eleitoral_e_desportivo",
  ],
  [/ADMINISTRATIVO|CONCURSO P[ÚU]BLICO|DESAPROPRIA/, "administrativo"],
];
/** Mudou uma regra acima? Aumente: as decisões já guardadas são separadas de novo. */
const RULES_VERSION = 2;
export function insightArea(ementa: string): string {
  // Só o cabeçalho: no corpo, "omissão patente" pareceria marca e patente.
  const head = (ementa.split(/\s(?:1\.|I\s?[-–.])\s/)[0] ?? "").slice(0, 500).toUpperCase();
  const start = head.slice(0, 100);
  return (
    BRANCHES.find(([rule]) => rule.test(start))?.[1] ??
    RULES.find(([rule]) => rule.test(head))?.[1] ??
    "civel_e_contratos"
  );
}

/** Aplica as regras atuais ao que já está guardado. */
async function reclassify(db: AppDatabase): Promise<void> {
  const done = (await readSetting(db, `${KEY}_rules`))?.value.version;
  if (done === RULES_VERSION) return;
  const rows = await db
    .select({ id: legalInsights.id, area: legalInsights.areaKey, summary: legalInsights.summary })
    .from(legalInsights);
  const moved = new Map<string, string[]>();
  for (const row of rows) {
    const area = insightArea(row.summary);
    if (area !== row.area) moved.set(area, [...(moved.get(area) ?? []), row.id]);
  }
  await db.transaction(async (tx) => {
    for (const [areaKey, ids] of moved) {
      await tx.update(legalInsights).set({ areaKey }).where(inArray(legalInsights.id, ids));
    }
  });
  await writeSetting(db, `${KEY}_rules`, { version: RULES_VERSION }, null);
}

type Row = Record<string, unknown>;
const text = (value: unknown) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

export function readInsights(data: unknown): Array<typeof legalInsights.$inferInsert> {
  if (!Array.isArray(data)) return [];
  const taken = new Map<string, number>();
  return (data as Row[])
    .map((row) => ({ row, ementa: text(row.ementa), date: text(row.dataDecisao) }))
    .filter(
      ({ row, ementa, date }) =>
        text(row.id) &&
        ementa.length > 120 &&
        /^\d{8}$/.test(date) &&
        !/SEGREDO DE JUSTI[ÇC]A/i.test(ementa),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap(({ row, ementa, date }) => {
      const areaKey = insightArea(ementa);
      const used = taken.get(areaKey) ?? 0;
      if (used >= PER_AREA_FILE) return [];
      taken.set(areaKey, used + 1);
      const registry = text(row.numeroRegistro);
      const theme = text(row.tema);
      return [
        {
          source: "stj",
          externalId: text(row.id),
          areaKey,
          title: `${text(row.siglaClasse)} ${text(row.numeroProcesso)}`.trim() || "Acórdão",
          summary: ementa.slice(0, 3_000),
          thesis:
            [theme && `Tema ${theme}`, text(row.teseJuridica)]
              .filter(Boolean)
              .join(": ")
              .slice(0, 2_000) || null,
          court: `STJ, ${text(row.nomeOrgaoJulgador) || "órgão não informado"}`,
          rapporteur: text(row.ministroRelator) || null,
          decidedOn: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`,
          url: registry
            ? `https://processo.stj.jus.br/processo/pesquisa/?tipoPesquisa=tipoPesquisaNumeroRegistro&termo=${encodeURIComponent(registry)}`
            : "https://scon.stj.jus.br/SCON/",
        },
      ];
    });
}

type Sync = Record<string, { at: string; file: string; saved: number; error?: string }>;

/** Um órgão julgador por vez, o mais atrasado primeiro. Cada um volta depois de um dia. */
export async function syncInsights(
  db: AppDatabase,
  fetchImpl: Fetch = fetch,
  panels = 1,
): Promise<string> {
  await reclassify(db);
  const saved = ((await readSetting(db, KEY))?.value ?? {}) as Sync;
  const due = PANELS.filter((panel) => Date.parse(saved[panel]?.at ?? "") > 0 === false)
    .concat(
      PANELS.filter((panel) => Date.parse(saved[panel]?.at ?? "") < Date.now() - DAY).sort((a, b) =>
        saved[a]!.at.localeCompare(saved[b]!.at),
      ),
    )
    .slice(0, panels);
  const report: string[] = [];
  for (const panel of due) {
    const last = saved[panel];
    try {
      const found = (await getJson(
        fetchImpl,
        `https://${HOST}/api/3/action/package_show?id=espelhos-de-acordaos-${panel}`,
      )) as { result?: { resources?: Array<{ name?: string; url?: string }> } };
      const file = (found.result?.resources ?? [])
        .filter((item) => /\/\d{8}\.json$/.test(item.url ?? ""))
        .sort((a, b) => b.url!.slice(-13).localeCompare(a.url!.slice(-13)))[0]?.url;
      if (!file) throw new Error("O STJ não listou arquivos deste órgão.");
      let count = last?.file === file ? last.saved : 0;
      if (last?.file !== file || last.error) {
        const rows = readInsights(await getJson(fetchImpl, file));
        for (let i = 0; i < rows.length; i += 100) {
          await db
            .insert(legalInsights)
            .values(rows.slice(i, i + 100))
            .onConflictDoNothing();
        }
        count = rows.length;
      }
      saved[panel] = { at: new Date().toISOString(), file, saved: count };
      report.push(`${panel}: ${count}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 200) : "Falha.";
      // Tenta de novo em uma hora, sem insistir a cada rotina.
      saved[panel] = {
        at: new Date(Date.now() - DAY + 3_600_000).toISOString(),
        file: last?.file ?? "",
        saved: last?.saved ?? 0,
        error: detail,
      };
      report.push(`${panel}: ${detail}`);
    }
  }
  if (due.length > 0) {
    await writeSetting(db, KEY, saved, null);
    await db.execute(sql`
      delete from legal_insights where id in (
        select id from (
          select id, row_number() over (partition by area_key order by decided_on desc) as n
          from legal_insights
        ) ranked where n > ${KEEP_PER_AREA}
      )`);
  }
  return report.join("; ") || "em dia";
}

export async function insightsReady(db: AppDatabase): Promise<boolean> {
  const rows = await db.select({ id: legalInsights.id }).from(legalInsights).limit(MINIMUM);
  return rows.length >= MINIMUM;
}

/** Quantas decisões há por área e a mais nova de cada uma, para a vitrine. */
export async function insightShelf(db: AppDatabase) {
  const rows = await db
    .select({
      areaKey: legalInsights.areaKey,
      total: count(),
      newest: max(legalInsights.decidedOn),
    })
    .from(legalInsights)
    .groupBy(legalInsights.areaKey);
  const found = new Map(rows.map((row) => [row.areaKey, row]));
  return LEGAL_AREAS.flatMap((area) => {
    const row = found.get(area.key);
    return row ? [{ key: area.key, name: area.name, total: row.total, newest: row.newest }] : [];
  });
}

export async function insightAccess(db: AppDatabase, organizationId: string) {
  const entitlements = new EntitlementService(db);
  const [all, some, choice] = await Promise.all([
    entitlements.checkFeature({ organizationId, featureKey: "insights.all" }),
    entitlements.checkFeature({ organizationId, featureKey: "insights.areas" }),
    db.query.insightChoices.findFirst({ where: eq(insightChoices.organizationId, organizationId) }),
  ]);
  const limit = some.allowed ? (some.limitValue ?? 0) : 0;
  return {
    all: all.allowed,
    limit,
    chosen: (choice?.areaKeys ?? []).slice(0, limit),
  };
}

export async function chooseInsightAreas(
  db: AppDatabase,
  organizationId: string,
  areaKeys: string[],
) {
  const { limit } = await insightAccess(db, organizationId);
  const unique = [...new Set(areaKeys)];
  if (unique.length > limit) {
    throw new AppError("PLAN_LIMIT_REACHED", `Sua assinatura inclui ${limit} área(s).`);
  }
  const values = { areaKeys: unique, updatedAt: new Date() };
  await db
    .insert(insightChoices)
    .values({ organizationId, ...values })
    .onConflictDoUpdate({ target: insightChoices.organizationId, set: values });
  return insightAccess(db, organizationId);
}

export async function listInsights(
  db: AppDatabase,
  organizationId: string,
  query: { area?: string | undefined; q?: string | undefined; page: number },
) {
  const access = await insightAccess(db, organizationId);
  const allowed = access.all ? null : access.chosen;
  if (query.area && allowed && !allowed.includes(query.area)) {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      `${findLegalArea(query.area)?.name ?? "Esta área"} não está na sua assinatura.`,
    );
  }
  if (allowed?.length === 0) return { access, items: [], more: false };
  const filters: Array<SQL | undefined> = [
    query.area
      ? eq(legalInsights.areaKey, query.area)
      : allowed
        ? inArray(legalInsights.areaKey, allowed)
        : undefined,
    query.q
      ? ilike(legalInsights.summary, `%${query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`)
      : undefined,
  ];
  const size = 20;
  const rows = await db
    .select()
    .from(legalInsights)
    .where(and(...filters))
    .orderBy(desc(legalInsights.decidedOn), legalInsights.id)
    .limit(size + 1)
    .offset((query.page - 1) * size);
  return {
    access,
    more: rows.length > size,
    items: rows.slice(0, size).map(({ createdAt: _created, source: _source, ...row }) => row),
  };
}
