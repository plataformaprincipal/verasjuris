/** Jurimetria por pessoa e órgão: quem pode ser pesquisado, onde, e de qual fonte pública. */
import { z } from "zod";

export const JUDGE_SKU = "JURIMETRIA_JUIZ";
export const JUDGE_FEATURE = "judge.report";
export const PETITION_SKU = "JURIMETRIA_PETICAO";
export const PETITION_FEATURE = "judge.petition";
/** Menos que isso não mostra posicionamento: o relatório não é cobrado. */
export const JUDGE_MINIMUM = 5;

const UFS =
  "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");
const STATE: Record<string, string> = {
  AC: "Acre",
  AL: "Alagoas",
  AM: "Amazonas",
  AP: "Amapá",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MG: "Minas Gerais",
  MS: "Mato Grosso do Sul",
  MT: "Mato Grosso",
  PA: "Pará",
  PB: "Paraíba",
  PE: "Pernambuco",
  PI: "Piauí",
  PR: "Paraná",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RO: "Rondônia",
  RR: "Roraima",
  RS: "Rio Grande do Sul",
  SC: "Santa Catarina",
  SE: "Sergipe",
  SP: "São Paulo",
  TO: "Tocantins",
};

/**
 * djen: Diário de Justiça do CNJ. stj, tst, tcu, carf: portais oficiais de decisões.
 * web: só o que estiver publicado no site do próprio órgão, com o link de cada decisão.
 */
export type JurimetrySource = "djen" | "stj" | "tst" | "tcu" | "carf" | "web";
export type JurimetryBody = {
  key: string;
  name: string;
  group: BodyGroup;
  source: JurimetrySource;
  /** Sigla no Diário de Justiça. Vazia procura em todos os tribunais. */
  court?: string;
  /** Endereços oficiais aceitos na busca pela internet. */
  sites?: string[];
};
export const BODY_GROUPS = {
  superiores: "Tribunais superiores",
  federais: "Justiça Federal",
  estaduais: "Tribunais de Justiça",
  trabalho: "Justiça do Trabalho",
  eleitoral: "Justiça Eleitoral",
  militar: "Justiça Militar",
  contas: "Tribunais de contas",
  conselhos: "Conselhos e tribunais administrativos",
  ministerio: "Ministério Público",
  advocacia: "Procuradorias e advocacia pública",
  defensoria: "Defensoria Pública",
  esporte: "Justiça Desportiva",
  internacional: "Órgãos internacionais",
} as const;
export type BodyGroup = keyof typeof BODY_GROUPS;

const each = (
  group: BodyGroup,
  make: (uf: string) => Omit<JurimetryBody, "group"> | null,
): JurimetryBody[] =>
  UFS.flatMap((uf) => {
    const item = make(uf);
    return item ? [{ ...item, group }] : [];
  });
const tj = (uf: string) => (uf === "DF" ? "TJDFT" : `TJ${uf}`);
const low = (uf: string) => uf.toLowerCase();

export const JURIMETRY_BODIES: JurimetryBody[] = [
  {
    key: "STF",
    name: "Supremo Tribunal Federal (STF)",
    group: "superiores",
    source: "web",
    sites: ["stf.jus.br"],
  },
  { key: "STJ", name: "Superior Tribunal de Justiça (STJ)", group: "superiores", source: "stj" },
  { key: "TST", name: "Tribunal Superior do Trabalho (TST)", group: "superiores", source: "tst" },
  {
    key: "TSE",
    name: "Tribunal Superior Eleitoral (TSE)",
    group: "superiores",
    source: "djen",
    court: "TSE",
    // Se o Diário nacional não trouxer nada, a busca vai ao site do tribunal.
    sites: ["tse.jus.br"],
  },
  {
    key: "STM",
    name: "Superior Tribunal Militar (STM)",
    group: "superiores",
    source: "djen",
    court: "STM",
  },
  {
    key: "TNU",
    name: "Turma Nacional de Uniformização (TNU)",
    group: "federais",
    source: "djen",
    court: "CJF",
  },
  ...["1", "2", "3", "4", "5", "6"].map(
    (n): JurimetryBody => ({
      key: `TRF${n}`,
      name: `TRF da ${n}ª Região`,
      group: "federais",
      source: "djen",
      court: `TRF${n}`,
    }),
  ),
  ...each("estaduais", (uf) => ({
    key: tj(uf),
    name: `${tj(uf)}, ${STATE[uf]}`,
    source: "djen",
    court: tj(uf),
  })),
  ...Array.from(
    { length: 24 },
    (_, i): JurimetryBody => ({
      key: `TRT${i + 1}`,
      name: `TRT da ${i + 1}ª Região`,
      group: "trabalho",
      source: "djen",
      court: `TRT${i + 1}`,
    }),
  ),
  ...each("eleitoral", (uf) => ({
    key: `TRE-${uf}`,
    name: `TRE-${uf}, ${STATE[uf]}`,
    source: "djen",
    court: `TRE-${uf}`,
    sites: [`tre-${uf.toLowerCase()}.jus.br`, "tse.jus.br"],
  })),
  ...(["MG", "RS", "SP"] as const).map(
    (uf): JurimetryBody => ({
      key: `TJM${uf}`,
      name: `Tribunal de Justiça Militar, ${STATE[uf]}`,
      group: "militar",
      source: "djen",
      court: `TJM${uf}`,
    }),
  ),
  { key: "TCU", name: "Tribunal de Contas da União (TCU)", group: "contas", source: "tcu" },
  ...each("contas", (uf) => ({
    key: uf === "DF" ? "TCDF" : `TCE-${uf}`,
    name: uf === "DF" ? "Tribunal de Contas do Distrito Federal" : `TCE-${uf}, ${STATE[uf]}`,
    source: "web",
    sites:
      uf === "DF"
        ? ["tc.df.gov.br"]
        : [
            `tce.${low(uf)}.gov.br`,
            `tce${low(uf)}.tc.br`,
            `tce${low(uf)}.gov.br`,
            `tce.${low(uf)}.tc.br`,
          ],
  })),
  ...(
    [
      ["TCM-BA", "Tribunal de Contas dos Municípios, Bahia", ["tcm.ba.gov.br"]],
      ["TCM-GO", "Tribunal de Contas dos Municípios, Goiás", ["tcmgo.tc.br"]],
      ["TCM-PA", "Tribunal de Contas dos Municípios, Pará", ["tcmpa.tc.br", "tcm.pa.gov.br"]],
      [
        "TCM-RJ",
        "Tribunal de Contas do Município do Rio de Janeiro",
        ["tcmrio.tc.br", "tcm.rj.gov.br"],
      ],
      ["TCM-SP", "Tribunal de Contas do Município de São Paulo", ["tcm.sp.gov.br"]],
    ] as const
  ).map(
    ([key, name, sites]): JurimetryBody => ({
      key,
      name,
      group: "contas",
      source: "web",
      sites: [...sites],
    }),
  ),
  {
    key: "CNJ",
    name: "Conselho Nacional de Justiça (CNJ)",
    group: "conselhos",
    source: "djen",
    court: "CNJ",
  },
  {
    key: "CNMP",
    name: "Conselho Nacional do Ministério Público (CNMP)",
    group: "conselhos",
    source: "web",
    sites: ["cnmp.mp.br"],
  },
  {
    key: "CARF",
    name: "Conselho Administrativo de Recursos Fiscais (CARF)",
    group: "conselhos",
    source: "carf",
  },
  {
    key: "CADE",
    name: "Conselho Administrativo de Defesa Econômica (CADE)",
    group: "conselhos",
    source: "web",
    sites: ["cade.gov.br", "gov.br"],
  },
  {
    key: "CRPS",
    name: "Conselho de Recursos da Previdência Social (CRPS)",
    group: "conselhos",
    source: "web",
    sites: ["gov.br"],
  },
  {
    key: "TMAR",
    name: "Tribunal Marítimo",
    group: "conselhos",
    source: "web",
    sites: ["marinha.mil.br"],
  },
  { key: "MPF", name: "Ministério Público Federal (MPF)", group: "ministerio", source: "djen" },
  { key: "MPT", name: "Ministério Público do Trabalho (MPT)", group: "ministerio", source: "djen" },
  {
    key: "MPM",
    name: "Ministério Público Militar (MPM)",
    group: "ministerio",
    source: "djen",
    court: "STM",
  },
  ...each("ministerio", (uf) => ({
    key: uf === "DF" ? "MPDFT" : `MP${uf}`,
    name: `Ministério Público, ${STATE[uf]}`,
    source: "djen",
    court: tj(uf),
  })),
  { key: "AGU", name: "Advocacia-Geral da União (AGU)", group: "advocacia", source: "djen" },
  {
    key: "PGFN",
    name: "Procuradoria da Fazenda Nacional (PGFN)",
    group: "advocacia",
    source: "djen",
  },
  { key: "INSS", name: "Procuradoria do INSS", group: "advocacia", source: "djen" },
  ...each("advocacia", (uf) => ({
    key: `PGE-${uf}`,
    name: `Procuradoria do Estado ou de Município, ${STATE[uf]}`,
    source: "djen",
    court: tj(uf),
  })),
  { key: "DPU", name: "Defensoria Pública da União (DPU)", group: "defensoria", source: "djen" },
  ...each("defensoria", (uf) => ({
    key: `DPE-${uf}`,
    name: `Defensoria Pública, ${STATE[uf]}`,
    source: "djen",
    court: tj(uf),
  })),
  {
    key: "STJD",
    name: "Superior Tribunal de Justiça Desportiva (STJD)",
    group: "esporte",
    source: "web",
    sites: ["cbf.com.br", "stjd.org.br", "stjdfutebol.com.br"],
  },
  {
    key: "TJDAD",
    name: "Tribunal de Justiça Desportiva Antidopagem",
    group: "esporte",
    source: "web",
    sites: ["gov.br"],
  },
  {
    key: "ONU",
    name: "Comitês e relatorias da ONU",
    group: "internacional",
    source: "web",
    sites: ["un.org", "ohchr.org", "onu.org.br"],
  },
  {
    key: "CIDH",
    name: "Comissão Interamericana de Direitos Humanos",
    group: "internacional",
    source: "web",
    sites: ["oas.org"],
  },
  {
    key: "CORTEIDH",
    name: "Corte Interamericana de Direitos Humanos",
    group: "internacional",
    source: "web",
    sites: ["corteidh.or.cr"],
  },
  {
    key: "TODOS",
    name: "Todos os tribunais do Diário de Justiça",
    group: "superiores",
    source: "djen",
  },
];
export const findBody = (key: string) => JURIMETRY_BODIES.find((item) => item.key === key);

const JUDGES: BodyGroup[] = [
  "superiores",
  "federais",
  "estaduais",
  "trabalho",
  "eleitoral",
  "militar",
];
/** Cada papel só mostra os órgãos onde ele existe. */
export const JURIMETRY_ROLES = {
  juiz: {
    name: "Juiz ou juíza",
    groups: ["federais", "estaduais", "trabalho", "eleitoral"],
    sees: "as decisões que assinou",
  },
  desembargador: {
    name: "Desembargador ou desembargadora",
    groups: ["federais", "estaduais", "trabalho", "eleitoral", "militar"],
    sees: "os votos e decisões que relatou",
  },
  ministro: {
    name: "Ministro ou ministra",
    groups: ["superiores", "contas"],
    sees: "os votos e decisões que relatou",
  },
  juiz_militar: {
    name: "Juiz militar",
    groups: ["militar", "superiores"],
    sees: "as decisões que assinou ou relatou",
  },
  conselheiro: {
    name: "Conselheiro ou conselheira",
    groups: ["contas", "conselhos"],
    sees: "os votos que relatou",
  },
  promotor: {
    name: "Promotor ou promotora de justiça",
    groups: ["ministerio"],
    sees: "as decisões em processos em que atuou",
  },
  procurador: {
    name: "Procurador ou procuradora",
    groups: ["ministerio", "advocacia", "contas"],
    sees: "as decisões em processos em que atuou",
  },
  defensor: {
    name: "Defensor ou defensora",
    groups: ["defensoria"],
    sees: "as decisões em processos em que atuou",
  },
  advogado: {
    name: "Advogado ou advogada",
    groups: [...JUDGES],
    sees: "as decisões em processos em que atuou",
  },
  escritorio: {
    name: "Escritório ou empresa",
    groups: [...JUDGES],
    sees: "as decisões em processos em que aparece",
  },
  perito: {
    name: "Perito ou perita",
    groups: ["federais", "estaduais", "trabalho", "superiores"],
    sees: "as decisões que citam os laudos",
  },
  auditor: {
    name: "Auditor da Justiça Desportiva",
    groups: ["esporte"],
    sees: "as decisões publicadas",
  },
  internacional: {
    name: "Juiz, relator ou especialista internacional",
    groups: ["internacional"],
    sees: "as decisões publicadas",
  },
} as const satisfies Record<string, { name: string; groups: BodyGroup[]; sees: string }>;
export type JurimetryRole = keyof typeof JURIMETRY_ROLES;
export const bodiesFor = (role: JurimetryRole) => {
  const groups: readonly BodyGroup[] = JURIMETRY_ROLES[role].groups;
  return JURIMETRY_BODIES.filter((item) => groups.includes(item.group));
};

export const profileSearchSchema = z
  .object({
    role: z.enum(Object.keys(JURIMETRY_ROLES) as [JurimetryRole, ...JurimetryRole[]]),
    body: z.string().refine((value) => findBody(value) !== undefined, "Escolha o órgão."),
    name: z.string().trim().max(120).default(""),
    oab: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^(\d{1,7}[A-Z]?)?$/, "Só o número da OAB.")
      .default(""),
    oabUf: z.union([z.literal(""), z.enum(UFS as [string, ...string[]])]).default(""),
    /** Palavras que a decisão precisa ter, como "plano de saúde". */
    subject: z.string().trim().max(120).default(""),
    months: z.coerce.number().int().min(3).max(36).default(12),
    caseText: z.string().trim().max(8_000).default(""),
    storyId: z.string().uuid().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.role === "advogado") {
      if (!value.oab || !value.oabUf) {
        ctx.addIssue({
          code: "custom",
          path: ["oab"],
          message: "Informe o número e o estado da OAB.",
        });
      }
    } else if (value.name.split(/\s+/).filter(Boolean).length < 2 || value.name.length < 5) {
      ctx.addIssue({
        code: "custom",
        path: ["name"],
        message: "Escreva o nome completo, como aparece nas decisões.",
      });
    }
    if (!bodiesFor(value.role).some((item) => item.key === value.body)) {
      ctx.addIssue({
        code: "custom",
        path: ["body"],
        message: "Este papel não existe no órgão escolhido.",
      });
    }
  });
export type ProfileSearchInput = z.output<typeof profileSearchSchema>;

export const OUTCOMES = {
  granted: "Acolheu",
  partial: "Acolheu em parte",
  denied: "Negou",
  other: "Sem decisão sobre o pedido",
} as const;
export type Outcome = keyof typeof OUTCOMES;

export const EVIDENCE_KINDS = {
  documento: "Documentos",
  pericia: "Perícia ou laudo",
  testemunha: "Testemunhas",
  confissao: "Confissão ou depoimento",
  digital: "Provas digitais",
  presuncao: "Presunção ou ônus da prova",
  ausencia: "Falta de prova",
} as const;
export type EvidenceKind = keyof typeof EVIDENCE_KINDS;

/** Faixa de 95% de Wilson: honesta mesmo com amostra pequena. */
export function interval(hits: number, total: number): { low: number; high: number } | null {
  if (total < 1) return null;
  const z = 1.96;
  const p = hits / total;
  const base = 1 + (z * z) / total;
  const middle = (p + (z * z) / (2 * total)) / base;
  const spread = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / base;
  return { low: Math.max(0, middle - spread), high: Math.min(1, middle + spread) };
}
export const confidence = (total: number) =>
  total >= 100 ? "alta" : total >= 30 ? "média" : total >= 10 ? "baixa" : "muito baixa";
