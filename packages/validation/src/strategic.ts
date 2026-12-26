/**
 * VerasJuris Strategic Intelligence. Cada ferramenta diz o que pede, de onde tira os dados, o que
 * entrega e quanto custa. O motor é um só; o que muda está aqui.
 */
import { z } from "zod";
import { JURIMETRY_BODIES } from "./jurimetry.js";

export const STRATEGIC_PLAN_FEATURE = "strategic.monthly";
export const TWIN_SKU = "SI_GEMEO";
export const TWIN_FEATURE = "strategic.twin";

export const STRATEGIC_GROUPS = {
  descobrir: "Descobrir direitos",
  provar: "Provas e audiências",
  decidir: "Estratégia e decisões",
  recorrer: "Recursos e revisão",
  recuperar: "Patrimônio e recuperação",
} as const;
export type StrategicGroup = keyof typeof STRATEGIC_GROUPS;

export type ToolField = {
  key: string;
  label: string;
  type: "text" | "long" | "number" | "money" | "date" | "select" | "court" | "cnpj";
  required?: boolean;
  hint?: string;
  options?: readonly string[];
};
export type ToolSection = {
  key: string;
  title: string;
  type: "text" | "list" | "table" | "mind" | "graph";
  /** Colunas da tabela. Coluna com "R$" no nome é somada pelo servidor. */
  columns?: readonly string[];
};
export type StrategicTool = {
  key: string;
  number: number;
  name: string;
  brand?: string;
  text: string;
  group: StrategicGroup;
  priceReais: number;
  /** Exige registro profissional conferido, finalidade declarada e deixa rastro. */
  restricted?: boolean;
  /** Conversa em turnos, em vez de um relatório direto. */
  live?: boolean;
  documents: { most: number; required?: boolean; hint: string };
  fields: readonly ToolField[];
  /** decisoes: busca pública; empresa: cadastro de CNPJ; arquivo: perícia técnica; conta: cálculo. */
  uses: ReadonlyArray<"decisoes" | "empresa" | "arquivo" | "acordo" | "credito">;
  instructions: string;
  sections: readonly ToolSection[];
  /** Vira item do painel de oportunidades. */
  opportunities?: boolean;
  basis: readonly string[];
};

/** Busca por assunto só existe no Diário nacional e no STJ. */
export const TOPIC_BODIES = JURIMETRY_BODIES.filter((body) =>
  ["djen", "stj", "tst"].includes(body.source),
);
export const TWIN_LIMIT = 3;

const COURT: ToolField = { key: "tribunal", label: "Tribunal", type: "court", required: true };
const SUBJECT: ToolField = {
  key: "assunto",
  label: "Assunto",
  type: "text",
  required: true,
  hint: "Duas ou três palavras que aparecem nas decisões.",
};
const FACTS: ToolField = {
  key: "caso",
  label: "Conte o caso",
  type: "long",
  required: true,
  hint: "Fatos, datas, valores e o que se quer.",
};
const OPTIONAL_FACTS: ToolField = { ...FACTS, required: false, label: "Conte o caso (opcional)" };

/** Normas que as ferramentas podem citar. Fora desta lista, a citação sai marcada para conferir. */
const LAW = {
  constitucional: [
    "CF, art. 5º, XXXV, LIV, LV, LVI: acesso à Justiça, devido processo, contraditório, ampla defesa e vedação de prova ilícita",
    "CF, art. 93, IX: decisões fundamentadas",
  ],
  provas: [
    "CPC, art. 369: meios legais e moralmente legítimos de prova",
    "CPC, art. 370: provas de ofício ou a pedido",
    "CPC, art. 373: ônus da prova e distribuição diversa",
    "CPC, art. 381: produção antecipada de prova",
    "CPC, art. 384: ata notarial",
    "CPC, arts. 464 a 480: prova pericial",
    "CDC, art. 6º, VIII: inversão do ônus da prova",
  ],
  digital: [
    "CPC, arts. 411, 422 e 439 a 441: autenticidade, reprodução e documento eletrônico",
    "CPP, arts. 158-A a 158-F: cadeia de custódia",
    "MP 2.200-2/2001: ICP-Brasil",
    "Lei 14.063/2020: assinaturas eletrônicas",
    "Lei 12.965/2014, arts. 10, 15 e 22: registros e requisição judicial",
  ],
  nulidade: [
    "CPC, arts. 64 e 65: incompetência",
    "CPC, art. 76: irregularidade de representação",
    "CPC, arts. 144 a 148: impedimento e suspeição",
    "CPC, arts. 238 a 259 e 280: citação e invalidade",
    "CPC, arts. 276 a 283: nulidades, prejuízo e aproveitamento",
    "CPC, art. 278: nulidade alegada na primeira oportunidade",
    "CPC, art. 489, § 1º: decisão não fundamentada",
    "CPC, arts. 9º e 10: decisão surpresa",
    "CPP, arts. 563 a 573: nulidades no processo penal",
  ],
  recurso: [
    "CPC, art. 994: recursos cabíveis",
    "CPC, art. 1.003, § 5º: prazo geral de 15 dias, em dias úteis",
    "CPC, art. 219: contagem em dias úteis",
    "CPC, art. 1.007: preparo",
    "CPC, art. 1.009: apelação",
    "CPC, art. 1.015: agravo de instrumento",
    "CPC, art. 1.021: agravo interno",
    "CPC, arts. 1.022, 1.023 e 1.025: embargos de declaração em 5 dias e prequestionamento",
    "CPC, art. 1.029: recurso extraordinário e especial",
    "CPC, art. 1.035: repercussão geral",
    "CPC, arts. 1.036 a 1.041: repetitivos",
    "CPC, art. 1.042: agravo em recurso especial e extraordinário",
    "CPC, arts. 926 e 927: estabilidade e observância de precedentes",
    "CF, art. 102, III: recurso extraordinário",
    "CF, art. 105, III e §§ 2º e 3º: recurso especial e relevância da questão federal",
    "Lei 9.099/1995, arts. 41 e 42: recurso no Juizado em 10 dias",
    "CLT, arts. 893 a 897-A: recursos trabalhistas",
  ],
  revisao: [
    "CPC, art. 966: hipóteses de ação rescisória",
    "CPC, art. 975: prazo de 2 anos da rescisória",
    "CPC, arts. 502 a 508: coisa julgada",
    "CPC, arts. 485 e 486: extinção sem mérito e nova ação",
    "CPC, art. 494: correção de erro material",
    "CPC, arts. 1.022 e 1.023: embargos de declaração",
    "CPP, art. 621: revisão criminal",
    "CF, art. 5º, XXXIV: direito de petição",
  ],
  precedentes: [
    "CPC, arts. 926 e 927: estabilidade, coerência e observância de precedentes",
    "CPC, art. 489, § 1º, V e VI: distinção e superação na fundamentação",
    "CPC, arts. 976 a 987: incidente de demandas repetitivas",
    "CPC, art. 988: reclamação",
    "CPC, art. 1.043: embargos de divergência",
  ],
  execucao: [
    "CPC, arts. 513 a 538: cumprimento de sentença",
    "CPC, art. 523: pagamento em 15 dias, multa e honorários de 10%",
    "CPC, art. 517: protesto da decisão",
    "CPC, art. 782, § 3º: inclusão em cadastro de inadimplentes",
    "CPC, arts. 789 e 790: responsabilidade patrimonial",
    "CPC, art. 833: bens impenhoráveis",
    "CPC, art. 835: ordem de penhora",
    "CPC, art. 854: indisponibilidade de ativos financeiros",
    "CPC, art. 139, IV: medidas para cumprimento",
    "CPC, art. 774: ato atentatório à dignidade da Justiça",
    "CPC, art. 828: averbação premonitória",
    "CPC, art. 921: suspensão e prescrição intercorrente",
    "Lei 8.009/1990: bem de família",
    "Lei 6.830/1980: execução fiscal",
  ],
  fraude: [
    "CPC, art. 792: fraude à execução",
    "Súmula 375 do STJ: registro da penhora ou má-fé do terceiro",
    "CC, arts. 158 a 165: fraude contra credores",
    "CC, art. 167: simulação",
    "CC, art. 178: decadência de 4 anos",
    "CC, art. 50: desvio de finalidade e confusão patrimonial",
    "CPC, arts. 133 a 137: incidente de desconsideração",
    "CTN, arts. 133, 135 e 185: sucessão, responsabilidade e fraude na dívida ativa",
    "Lei 11.101/2005, arts. 129 e 130: ineficácia e revogação na falência",
  ],
  acordo: [
    "CPC, art. 3º, §§ 2º e 3º: solução consensual",
    "CPC, art. 90, § 3º: dispensa de custas remanescentes no acordo antes da sentença",
    "CPC, arts. 334 e 515, II e III: conciliação e título judicial",
    "CPC, art. 784, III e IV: título extrajudicial",
    "CPC, art. 916: parcelamento em execução",
    "CC, arts. 840 a 850: transação",
    "CLT, arts. 855-B a 855-E: acordo extrajudicial trabalhista",
  ],
  tributario: [
    "CTN, art. 165: restituição do indevido",
    "CTN, art. 168: prazo de 5 anos para restituição",
    "CTN, arts. 170 e 170-A: compensação e trânsito em julgado",
    "CTN, arts. 150, § 4º, 173 e 174: decadência e prescrição",
    "Lei 9.430/1996, art. 74: compensação de tributos federais",
    "Lei 7.713/1988, art. 6º, XIV: isenção por doença grave",
    "LC 123/2006: Simples Nacional",
  ],
  previdencia: [
    "EC 103/2019, arts. 15 a 21: regras de transição",
    "EC 103/2019, art. 3º: direito adquirido",
    "Lei 8.213/1991, arts. 42 e 59: benefícios por incapacidade",
    "Lei 8.213/1991, arts. 48 e 143: idade e atividade rural",
    "Lei 8.213/1991, art. 55: tempo de contribuição e início de prova material",
    "Lei 8.213/1991, arts. 57 e 58: atividade especial",
    "Lei 8.213/1991, art. 74: pensão por morte",
    "Lei 8.213/1991, art. 86: auxílio-acidente",
    "Lei 8.213/1991, art. 103: decadência de 10 anos e prescrição de 5 anos",
    "Lei 8.213/1991, art. 122: benefício mais vantajoso",
    "Lei 8.742/1993, art. 20: BPC",
    "Decreto 3.048/1999: regulamento",
  ],
  prescricao: [
    "CC, arts. 205 e 206: prazos de prescrição",
    "CC, arts. 197 a 204: causas que impedem, suspendem e interrompem",
    "CDC, arts. 26 e 27: decadência e prescrição no consumo",
    "CDC, art. 42, parágrafo único: devolução em dobro",
    "CF, art. 7º, XXIX: prazos trabalhistas de 5 e 2 anos",
    "CTN, art. 168: 5 anos para restituição de tributo",
    "Lei 8.213/1991, art. 103: prazos previdenciários",
    "Decreto 20.910/1932, art. 1º: 5 anos contra a Fazenda",
  ],
  sigilo: [
    "LC 105/2001: sigilo bancário",
    "CTN, art. 198: sigilo fiscal",
    "Lei 13.709/2018, arts. 7º e 11: bases legais de tratamento",
  ],
} as const;

const OPPORTUNITY =
  "Cada valor sai do documento ou do relato. Sem número na fonte, deixe o valor vazio.";

export const STRATEGIC_TOOLS: readonly StrategicTool[] = [
  {
    key: "discovery",
    number: 1,
    name: "Radar de direitos ocultos",
    brand: "Discovery",
    text: "Lê contratos, extratos, contracheques e processos e mostra o que ainda pode ser pedido.",
    group: "descobrir",
    priceReais: 149.9,
    documents: {
      most: 8,
      required: true,
      hint: "Contratos, extratos, CNIS, contracheques, notas, processos.",
    },
    fields: [
      {
        key: "perfil",
        label: "De quem são os documentos",
        type: "select",
        required: true,
        options: ["Pessoa", "Empresa"],
      },
      { ...OPTIONAL_FACTS, label: "Algo que devemos saber (opcional)" },
    ],
    uses: [],
    instructions: `Procure créditos bancários, contratuais, de consumo, trabalhistas, previdenciários, tributários e administrativos ainda não pedidos. Aponte o documento e o trecho de cada achado como [D1]. Trate de prazo de prescrição e decadência em cada um. ${OPPORTUNITY}`,
    sections: [
      {
        key: "achados",
        title: "Direitos encontrados",
        type: "table",
        columns: ["Direito", "Onde aparece", "Fundamento", "Valor R$", "Risco", "Prazo"],
      },
      { key: "explicacao", title: "Por que cada um é possível", type: "text" },
      { key: "documentos", title: "Documentos que faltam", type: "list" },
      { key: "passos", title: "Próximos passos", type: "list" },
    ],
    opportunities: true,
    basis: [...LAW.prescricao, ...LAW.tributario.slice(0, 3)],
  },
  {
    key: "evidence",
    number: 2,
    name: "Jurimetria das provas",
    brand: "Evidence",
    text: "Quais provas aparecem nas procedências e nas improcedências do seu assunto.",
    group: "provar",
    priceReais: 149.9,
    documents: { most: 4, hint: "Provas que você já tem." },
    fields: [COURT, SUBJECT, OPTIONAL_FACTS],
    uses: ["decisoes"],
    instructions:
      "Compare as decisões favoráveis e as desfavoráveis pelo que dizem das provas. Mostre a lacuna de prova do caso e o que produzir. Correlação não é causa: diga isso.",
    sections: [
      { key: "leitura", title: "O que as decisões valorizam", type: "text" },
      {
        key: "lacunas",
        title: "Lacunas do seu caso",
        type: "table",
        columns: ["Fato a provar", "Prova que existe", "Prova que falta", "Como obter"],
      },
      { key: "recomendadas", title: "Provas recomendadas", type: "list" },
    ],
    basis: LAW.provas,
  },
  {
    key: "warroom",
    number: 3,
    name: "Simulador de julgamento",
    brand: "War Room",
    text: "Seu caso diante de sete papéis: juiz, parte contrária, Ministério Público, procuradoria, perito, desembargador e tribunais superiores.",
    group: "decidir",
    priceReais: 199.9,
    live: true,
    documents: { most: 5, hint: "Petição, contestação, laudos e decisões." },
    fields: [
      FACTS,
      {
        key: "polo",
        label: "Você atua por",
        type: "select",
        required: true,
        options: ["Autor", "Réu", "Acusação", "Defesa", "Terceiro"],
      },
    ],
    uses: [],
    instructions:
      "Aponte fragilidades, preliminares, contradições e fundamentos de improcedência que a simulação mostrou.",
    sections: [
      {
        key: "fragilidades",
        title: "Fragilidades",
        type: "table",
        columns: ["Ponto", "Quem apontou", "Risco", "Como corrigir"],
      },
      { key: "preliminares", title: "Preliminares prováveis", type: "list" },
      { key: "reforcos", title: "O que reforçar antes de protocolar", type: "list" },
      {
        key: "plano",
        title: "Plano por fase",
        type: "table",
        columns: ["Fase", "O que esperar", "O que preparar"],
      },
    ],
    basis: [...LAW.constitucional, ...LAW.provas, ...LAW.recurso.slice(0, 8)],
  },
  {
    key: "reverse",
    number: 4,
    name: "Engenharia reversa de sentenças",
    text: "Decompõe decisões e mostra o que de fato decidiu cada caso.",
    group: "decidir",
    priceReais: 119.9,
    documents: { most: 8, required: true, hint: "Sentenças, votos e acórdãos." },
    fields: [OPTIONAL_FACTS],
    uses: [],
    instructions:
      "Decomponha cada decisão enviada, citada como [D1], [D2]. Separe o que determinou o resultado do que foi dito de passagem. Compare as favoráveis com as desfavoráveis.",
    sections: [
      {
        key: "quadro",
        title: "Quadro das decisões",
        type: "table",
        columns: [
          "Decisão",
          "Resultado",
          "Fundamento central",
          "Prova decisiva",
          "Precedente usado",
        ],
      },
      { key: "acolhidos", title: "Argumentos acolhidos", type: "list" },
      { key: "rejeitados", title: "Argumentos rejeitados", type: "list" },
      { key: "processuais", title: "Questões processuais que pesaram", type: "list" },
      { key: "padroes", title: "Padrões entre as decisões", type: "text" },
      { key: "estrutura", title: "Estrutura para o seu caso", type: "mind" },
    ],
    basis: [...LAW.precedentes, ...LAW.provas.slice(0, 3)],
  },
  {
    key: "thesis",
    number: 5,
    name: "Radar de teses emergentes",
    brand: "Thesis",
    text: "Teses novas no STJ e nos tribunais, cruzadas com os casos do seu escritório.",
    group: "descobrir",
    priceReais: 149.9,
    documents: { most: 3, hint: "Informativos ou decisões que você quer incluir." },
    fields: [
      SUBJECT,
      { ...COURT, required: false, label: "Tribunal (opcional, além do STJ)" },
      {
        key: "carteira",
        label: "Cruzar com os casos do escritório",
        type: "select",
        required: true,
        options: ["Sim, com os casos que eu acesso", "Não"],
      },
    ],
    uses: ["decisoes"],
    instructions:
      "Separe tese consolidada, emergente e divergente pelas decisões recebidas. Se houver carteira, aponte só o número do caso que combina e o motivo. Não estime crédito sem valor informado. Trate de prescrição e de possível modulação.",
    sections: [
      {
        key: "teses",
        title: "Teses",
        type: "table",
        columns: ["Tese", "Situação", "Decisões", "Prazo a observar"],
      },
      { key: "divergencias", title: "Divergências", type: "list" },
      {
        key: "carteira",
        title: "Casos que podem se beneficiar",
        type: "table",
        columns: ["Caso", "Tese", "Por que combina", "O que conferir"],
      },
      { key: "acao", title: "O que fazer agora", type: "list" },
    ],
    opportunities: true,
    basis: [...LAW.precedentes, ...LAW.prescricao],
  },
  {
    key: "assets",
    number: 6,
    name: "Inteligência patrimonial",
    brand: "Assets",
    text: "Empresas, sócios, processos e bens que aparecem em fontes públicas e nos documentos que você tem.",
    group: "recuperar",
    priceReais: 249.9,
    restricted: true,
    documents: {
      most: 8,
      hint: "Matrículas, contratos sociais, certidões e resultados de SISBAJUD, RENAJUD ou INFOJUD já deferidos.",
    },
    fields: [
      { key: "nome", label: "Nome da pessoa ou empresa", type: "text", required: true },
      { key: "cnpjs", label: "CNPJ (até 5, separados por vírgula)", type: "cnpj" },
      {
        key: "processo",
        label: "Número do processo que justifica a pesquisa",
        type: "text",
        required: true,
      },
      OPTIONAL_FACTS,
    ],
    uses: ["empresa"],
    instructions:
      "Descreva só vínculo que aparece no cadastro, no Diário ou nos documentos, com a origem. Separe bem encontrado de possibilidade. Diga quais buscas dependem de ordem judicial e como pedir.",
    sections: [
      {
        key: "bens",
        title: "Patrimônio identificado",
        type: "table",
        columns: ["Bem ou participação", "Origem", "Situação", "Valor R$", "Confiança"],
      },
      { key: "mapa", title: "Mapa de vínculos", type: "graph" },
      { key: "insolvencia", title: "Sinais de insolvência", type: "list" },
      {
        key: "medidas",
        title: "Medidas cabíveis",
        type: "table",
        columns: ["Medida", "Fundamento", "Depende de ordem judicial", "Próximo passo"],
      },
      { key: "requerimento", title: "Requerimento de pesquisa ao juízo", type: "text" },
    ],
    opportunities: true,
    basis: [...LAW.execucao, ...LAW.sigilo],
  },
  {
    key: "expert",
    number: 7,
    name: "Jurimetria do laudo pericial",
    brand: "Expert Analytics",
    text: "Método, lacunas e quesitos do laudo, comparados com como o tribunal trata a perícia.",
    group: "provar",
    priceReais: 149.9,
    documents: { most: 5, required: true, hint: "Laudo, quesitos, impugnação e esclarecimentos." },
    fields: [COURT, SUBJECT, { ...OPTIONAL_FACTS, label: "O que você quer do laudo (opcional)" }],
    uses: ["decisoes"],
    instructions:
      "Analise o método e a coerência do laudo, nunca a pessoa do perito. Aponte o trecho como [D1]. Mostre como as decisões tratam laudos parecidos. Nada de juízo sobre honestidade ou competência.",
    sections: [
      { key: "metodo", title: "Método e conclusão do laudo", type: "text" },
      {
        key: "inconsistencias",
        title: "Pontos a esclarecer",
        type: "table",
        columns: ["Ponto", "Trecho", "Por que importa", "Pergunta"],
      },
      { key: "quesitos", title: "Quesitos sugeridos", type: "list" },
      { key: "tribunal", title: "Como o tribunal trata a perícia", type: "text" },
      { key: "impugnacao", title: "Roteiro de impugnação ou de defesa do laudo", type: "list" },
    ],
    basis: LAW.provas,
  },
  {
    key: "prosecutor",
    number: 8,
    name: "Jurimetria de procuradorias",
    text: "Teses, preliminares e recursos de INSS, AGU, PGFN, estados e municípios, e como enfrentar.",
    group: "decidir",
    priceReais: 149.9,
    documents: { most: 4, hint: "Contestações e recursos já recebidos." },
    fields: [
      {
        key: "instituicao",
        label: "Procuradoria ou órgão",
        type: "text",
        required: true,
        hint: "Como aparece nas decisões. Ex.: Instituto Nacional do Seguro Social.",
      },
      { ...COURT, required: false },
      SUBJECT,
      OPTIONAL_FACTS,
    ],
    uses: ["decisoes"],
    instructions:
      "Mostre o padrão institucional, nunca o de uma pessoa. Separe preliminar, tese de mérito e recurso. Para cada tese, diga como as decisões recebidas a rejeitaram.",
    sections: [
      {
        key: "teses",
        title: "Teses recorrentes",
        type: "table",
        columns: ["Tese", "Decisões", "Foi acolhida", "Resposta sugerida"],
      },
      { key: "preliminares", title: "Preliminares frequentes", type: "list" },
      { key: "recursos", title: "Padrão de recursos", type: "text" },
      { key: "enfrentamento", title: "Como enfrentar no seu caso", type: "list" },
    ],
    basis: [...LAW.precedentes, ...LAW.prescricao],
  },
  {
    key: "rescue",
    number: 9,
    name: "Auditoria de processos perdidos",
    brand: "Rescue",
    text: "Relê o processo perdido e mostra o que ainda cabe, com os limites da coisa julgada.",
    group: "recorrer",
    priceReais: 199.9,
    documents: {
      most: 10,
      required: true,
      hint: "Inicial, defesa, provas, sentença, acórdão e certidão de trânsito.",
    },
    fields: [
      {
        key: "transito",
        label: "Data do trânsito em julgado ou do arquivamento (se houver)",
        type: "date",
      },
      {
        key: "intimacao",
        label: "Data da última intimação (se houver prazo aberto)",
        type: "date",
      },
      { ...OPTIONAL_FACTS, label: "Fato ou prova nova (opcional)" },
    ],
    uses: [],
    instructions:
      "Seja franco: se nada couber, diga. Cada saída precisa de hipótese legal, prazo e trecho do processo [D1]. Trate da coisa julgada, da preclusão e da prescrição em cada uma. Injustiça da decisão, sozinha, não abre rescisória.",
    sections: [
      { key: "conclusao", title: "Ainda cabe algo?", type: "text" },
      {
        key: "saidas",
        title: "Saídas possíveis",
        type: "table",
        columns: ["Saída", "Hipótese legal", "Prazo", "Chance de admissão", "Trecho"],
      },
      { key: "vicios", title: "Vícios encontrados", type: "list" },
      { key: "limites", title: "O que impede", type: "list" },
      { key: "novas", title: "Provas e fatos novos a buscar", type: "list" },
    ],
    opportunities: true,
    basis: [...LAW.revisao, ...LAW.nulidade, ...LAW.recurso.slice(0, 3)],
  },
  {
    key: "conflicts",
    number: 10,
    name: "Radar de precedentes contraditórios",
    text: "Encontra decisões divergentes no mesmo assunto e o melhor paradigma para o recurso.",
    group: "recorrer",
    priceReais: 149.9,
    documents: { most: 4, hint: "A decisão que você quer atacar ou defender." },
    fields: [COURT, SUBJECT, OPTIONAL_FACTS],
    uses: ["decisoes"],
    instructions:
      "Forme pares de decisões opostas sobre a mesma questão. Diga se a diferença é de direito ou de fato. Só chame de vinculante o que a decisão recebida diz ser. Sugira distinção ou superação, quando couber.",
    sections: [
      {
        key: "pares",
        title: "Divergências",
        type: "table",
        columns: ["Questão", "Entendimento A", "Entendimento B", "Diferença de fato ou de direito"],
      },
      { key: "paradigmas", title: "Paradigmas para o recurso", type: "list" },
      { key: "distincao", title: "Distinção", type: "text" },
      { key: "superacao", title: "Superação", type: "text" },
      { key: "conferir", title: "O que conferir no inteiro teor", type: "list" },
    ],
    basis: LAW.precedentes,
  },
  {
    key: "opponent",
    number: 11,
    name: "Estratégia da parte contrária",
    text: "Como a empresa ou instituição costuma se defender, e o que preparar.",
    group: "decidir",
    priceReais: 149.9,
    documents: { most: 4, hint: "Peças da outra parte no seu processo." },
    fields: [
      {
        key: "instituicao",
        label: "Empresa, escritório ou instituição",
        type: "text",
        required: true,
        hint: "Como aparece nas decisões.",
      },
      { ...COURT, required: false },
      { ...SUBJECT, required: false },
      OPTIONAL_FACTS,
    ],
    uses: ["decisoes"],
    instructions:
      "Use só processos públicos. Fale de argumento, recurso e acordo que aparecem nas decisões. Nada de vida pessoal, pressão ou manipulação. Simule a manifestação provável e a resposta fundamentada.",
    sections: [
      {
        key: "teses",
        title: "Argumentos recorrentes",
        type: "table",
        columns: ["Argumento", "Decisões", "Foi acolhido", "Resposta"],
      },
      { key: "recursos", title: "Recursos e acordos", type: "text" },
      { key: "simulacao", title: "Manifestação provável no seu caso", type: "text" },
      { key: "respostas", title: "Respostas a preparar", type: "list" },
    ],
    basis: [...LAW.provas, ...LAW.acordo.slice(0, 3)],
  },
  {
    key: "hearing",
    number: 12,
    name: "Simulador de audiências",
    text: "Treine instrução, conciliação, depoimento e sustentação, por texto ou voz, com avaliação no final.",
    group: "provar",
    priceReais: 99.9,
    live: true,
    documents: { most: 4, hint: "Inicial, defesa e documentos do caso." },
    fields: [
      {
        key: "tipo",
        label: "O que treinar",
        type: "select",
        required: true,
        options: [
          "Instrução",
          "Conciliação",
          "Depoimento pessoal",
          "Oitiva de testemunha",
          "Interrogatório",
          "Sustentação oral",
        ],
      },
      {
        key: "papel",
        label: "Seu papel",
        type: "select",
        required: true,
        options: ["Advogado do autor", "Advogado do réu", "Defesa criminal", "Preposto", "Parte"],
      },
      FACTS,
    ],
    uses: [],
    instructions:
      "Avalie só o treino: clareza, ordem, perguntas, tempo e postura técnica. Seja específico e gentil.",
    sections: [
      {
        key: "desempenho",
        title: "Desempenho",
        type: "table",
        columns: ["Critério", "Nota de 0 a 10", "O que foi bem", "O que melhorar"],
      },
      { key: "inconsistencias", title: "Pontos que ficaram inconsistentes", type: "list" },
      { key: "perguntas", title: "Perguntas para levar", type: "list" },
      { key: "treino", title: "Próximo treino", type: "list" },
    ],
    basis: LAW.provas,
  },
  {
    key: "forensics",
    number: 13,
    name: "Auditoria de provas digitais",
    text: "Metadados, integridade, assinaturas e datas dos arquivos, em relatório técnico preliminar.",
    group: "provar",
    priceReais: 129.9,
    documents: {
      most: 10,
      required: true,
      hint: "PDF, Word, imagens e conversas exportadas.",
    },
    fields: [{ ...OPTIONAL_FACTS, label: "Como os arquivos chegaram até você (opcional)" }],
    uses: ["arquivo"],
    instructions:
      "Interprete os dados técnicos recebidos, sem alterá-los. Separe fato técnico, indício e hipótese. Não afirme falsidade nem autenticidade: isso é da perícia oficial. Metadado ausente não prova adulteração.",
    sections: [
      { key: "leitura", title: "Leitura dos arquivos", type: "text" },
      {
        key: "indicios",
        title: "Indícios",
        type: "table",
        columns: ["Arquivo", "Fato técnico", "O que pode indicar", "O que pode explicar"],
      },
      { key: "custodia", title: "Cadeia de custódia", type: "list" },
      { key: "providencias", title: "Providências", type: "list" },
      { key: "quesitos", title: "Quesitos para a perícia", type: "list" },
    ],
    basis: [...LAW.digital, ...LAW.provas.slice(0, 3)],
  },
  {
    key: "tax",
    number: 14,
    name: "Recuperação tributária inteligente",
    text: "Procura recolhimentos indevidos e créditos não usados, com conta conferível.",
    group: "descobrir",
    priceReais: 299.9,
    documents: {
      most: 10,
      required: true,
      hint: "Notas, guias, livros, declarações e balancetes.",
    },
    fields: [
      {
        key: "regime",
        label: "Regime",
        type: "select",
        required: true,
        options: ["Simples Nacional", "Lucro presumido", "Lucro real", "Pessoa física"],
      },
      { key: "atividade", label: "Atividade principal", type: "text", required: true },
      { key: "periodo", label: "Período analisado", type: "text", required: true },
    ],
    uses: [],
    instructions: `Seja conservador. Só lance valor que está no documento [D1]. Separe tese pacífica de tese em disputa. Todo cálculo é para revisão de advogado e contador. ${OPPORTUNITY}`,
    sections: [
      {
        key: "creditos",
        title: "Créditos possíveis",
        type: "table",
        columns: [
          "Tributo e período",
          "Motivo",
          "Documento",
          "Valor R$",
          "Situação da tese",
          "Risco",
        ],
      },
      { key: "base", title: "Base de cálculo e regime", type: "text" },
      {
        key: "caminho",
        title: "Restituir, compensar ou discutir",
        type: "table",
        columns: ["Crédito", "Caminho", "Prazo", "Cuidado"],
      },
      { key: "conferir", title: "O que advogado e contador conferem", type: "list" },
    ],
    opportunities: true,
    basis: LAW.tributario,
  },
  {
    key: "appeals",
    number: 15,
    name: "Otimizador de estratégia recursal",
    text: "Recursos cabíveis, prazos, requisitos e riscos, com minuta.",
    group: "recorrer",
    priceReais: 179.9,
    documents: { most: 6, required: true, hint: "A decisão atacada e as peças principais." },
    fields: [
      { key: "intimacao", label: "Data da intimação", type: "date", required: true },
      {
        key: "justica",
        label: "Justiça",
        type: "select",
        required: true,
        options: [
          "Cível comum",
          "Juizado Especial",
          "Trabalhista",
          "Federal previdenciária",
          "Criminal",
          "Administrativa",
        ],
      },
      { ...OPTIONAL_FACTS, label: "O que você quer mudar na decisão (opcional)" },
    ],
    uses: [],
    instructions:
      "Compare os recursos cabíveis. Para cada um: prazo, preparo, requisitos, óbices e risco de não ser admitido. Prazo sai em dias, para a contagem ser conferida. Aponte o trecho atacado [D1]. A minuta é a do recurso recomendado.",
    sections: [
      {
        key: "comparacao",
        title: "Recursos comparados",
        type: "table",
        columns: ["Recurso", "Prazo", "Requisitos", "Óbices", "Risco de inadmissão"],
      },
      { key: "recomendacao", title: "Recomendação", type: "text" },
      {
        key: "prequestionamento",
        title: "Prequestionamento e questões de tribunal superior",
        type: "list",
      },
      { key: "minuta", title: "Minuta", type: "text" },
    ],
    basis: LAW.recurso,
  },
  {
    key: "nullity",
    number: 16,
    name: "Radar de nulidades",
    text: "Vícios do processo, prejuízo, preclusão e momento certo de alegar.",
    group: "recorrer",
    priceReais: 149.9,
    documents: { most: 10, required: true, hint: "Autos ou as peças e certidões principais." },
    fields: [
      {
        key: "tipo",
        label: "Tipo de processo",
        type: "select",
        required: true,
        options: ["Cível", "Criminal", "Trabalhista", "Administrativo"],
      },
    ],
    uses: [],
    instructions:
      "Confira competência, citação, intimação, contraditório, representação, fundamentação, prova, prazos, impedimento e suspeição. Só aponte o que o documento mostra [D1]. Diga qual é o prejuízo e se já houve preclusão. Não aponte suspeição sem fato escrito.",
    sections: [
      {
        key: "vicios",
        title: "Vícios encontrados",
        type: "table",
        columns: ["Vício", "Trecho", "Prejuízo", "Sanável", "Preclusão", "Quando alegar"],
      },
      { key: "regulares", title: "Pontos conferidos e regulares", type: "list" },
      { key: "pecas", title: "Peças a pedir para concluir", type: "list" },
      { key: "roteiro", title: "Como alegar", type: "text" },
    ],
    basis: [...LAW.nulidade, ...LAW.constitucional],
  },
  {
    key: "settlement",
    number: 17,
    name: "Inteligência de acordos",
    text: "Compara o acordo de hoje com seguir no processo, em valor presente.",
    group: "decidir",
    priceReais: 99.9,
    documents: { most: 4, hint: "Proposta, cálculos e decisões." },
    fields: [
      { key: "pedido", label: "Valor atualizado do pedido", type: "money", required: true },
      { key: "proposta", label: "Proposta de acordo", type: "money", required: true },
      {
        key: "parcelas",
        label: "Parcelas do acordo",
        type: "number",
        required: true,
        hint: "1 para pagamento à vista.",
      },
      {
        key: "chance",
        label: "Chance de ganhar, na sua avaliação (%)",
        type: "number",
        required: true,
      },
      {
        key: "parte",
        label: "Se ganhar, quanto do pedido espera receber (%)",
        type: "number",
        required: true,
      },
      { key: "meses", label: "Meses até receber", type: "number", required: true },
      { key: "custos", label: "Custos até o fim", type: "money", required: true },
      { key: "receber", label: "Chance de o devedor pagar (%)", type: "number", required: true },
      {
        key: "juros",
        label: "Taxa de desconto ao ano (%)",
        type: "number",
        required: true,
        hint: "Quanto o dinheiro renderia. Ex.: 12.",
      },
      { key: "honorarios", label: "Honorários do contrato (%)", type: "number" },
      OPTIONAL_FACTS,
    ],
    uses: ["acordo"],
    instructions:
      "A conta já está pronta e não pode ser refeita nem mudada. Explique em palavras simples, trate dos riscos e sugira como negociar. A chance usada é a informada pela pessoa.",
    sections: [
      { key: "leitura", title: "O que a conta diz", type: "text" },
      {
        key: "riscos",
        title: "Riscos de cada caminho",
        type: "table",
        columns: ["Risco", "No acordo", "No processo"],
      },
      { key: "negociacao", title: "Como negociar", type: "list" },
      { key: "clausulas", title: "Cláusulas para o termo", type: "list" },
    ],
    basis: LAW.acordo,
  },
  {
    key: "pension",
    number: 18,
    name: "Auditoria previdenciária integral",
    text: "CNIS, PPP, CTPS e laudos lidos juntos: períodos, regras, benefício mais vantajoso e atrasados.",
    group: "descobrir",
    priceReais: 249.9,
    documents: {
      most: 10,
      required: true,
      hint: "CNIS, CTPS, PPP, LTCAT, laudos e processo administrativo.",
    },
    fields: [
      { key: "nascimento", label: "Data de nascimento", type: "date", required: true },
      {
        key: "sexo",
        label: "Sexo no registro",
        type: "select",
        required: true,
        options: ["Feminino", "Masculino"],
      },
      { key: "pedido", label: "Data do pedido ao INSS (se houver)", type: "date" },
      { ...OPTIONAL_FACTS, label: "Atividade rural, especial ou doença (opcional)" },
    ],
    uses: [],
    instructions: `Monte os períodos a partir dos documentos [D1] e aponte lacunas, vínculos não reconhecidos e indicadores. Compare regras de transição, direito adquirido, especial, rural, incapacidade e BPC. Não feche cálculo de renda sem todos os salários: diga o que falta. ${OPPORTUNITY}`,
    sections: [
      {
        key: "periodos",
        title: "Períodos",
        type: "table",
        columns: ["Período", "Origem", "Situação", "Tipo", "Observação"],
      },
      { key: "inconsistencias", title: "Inconsistências", type: "list" },
      {
        key: "regras",
        title: "Regras e benefícios comparados",
        type: "table",
        columns: ["Benefício ou regra", "Requisito", "Situação", "O que falta"],
      },
      { key: "vantajoso", title: "Caminho mais vantajoso", type: "text" },
      {
        key: "revisoes",
        title: "Revisões e atrasados",
        type: "table",
        columns: ["Revisão", "Fundamento", "Valor R$", "Prazo"],
      },
      { key: "estrategia", title: "Estratégia administrativa e judicial", type: "list" },
    ],
    opportunities: true,
    basis: LAW.previdencia,
  },
  {
    key: "twin",
    number: 19,
    name: "Gêmeo digital do processo",
    brand: "Digital Twin",
    text: "Acompanha até 3 processos seus e refaz a análise de risco quando há novidade.",
    group: "decidir",
    priceReais: 99.9,
    documents: { most: 5, hint: "Peças principais do processo." },
    fields: [{ key: "processo", label: "Processo", type: "text", required: true }, OPTIONAL_FACTS],
    uses: [],
    instructions:
      "Use a linha do tempo recebida e os documentos. Diga em que fase está, o que mudou desde a última análise, os riscos e os caminhos. Duração e custo só com base no que foi informado.",
    sections: [
      { key: "fase", title: "Onde está o processo", type: "text" },
      { key: "mudancas", title: "O que mudou", type: "list" },
      {
        key: "provas",
        title: "Provas e argumentos",
        type: "table",
        columns: ["Ponto", "Prova ou argumento", "Força", "O que falta"],
      },
      { key: "riscos", title: "Riscos", type: "table", columns: ["Risco", "Sinal", "O que fazer"] },
      {
        key: "caminhos",
        title: "Caminhos possíveis",
        type: "table",
        columns: ["Caminho", "Vantagem", "Custo ou demora", "Quando escolher"],
      },
      { key: "mapa", title: "Mapa do processo", type: "mind" },
    ],
    basis: [...LAW.recurso.slice(0, 6), ...LAW.nulidade.slice(5, 7)],
  },
  {
    key: "recovery",
    number: 20,
    name: "Inteligência de execução",
    brand: "Recovery",
    text: "Atualiza o crédito, avalia se vale executar e monta a ordem das medidas.",
    group: "recuperar",
    priceReais: 199.9,
    restricted: true,
    documents: { most: 8, hint: "Título, cálculos, certidões e resultados de buscas." },
    fields: [
      { key: "credito", label: "Valor do crédito", type: "money", required: true },
      { key: "desde", label: "Data desse valor", type: "date", required: true },
      { key: "juros", label: "Juros ao mês (%)", type: "number", required: true },
      {
        key: "titulo",
        label: "Título",
        type: "select",
        required: true,
        options: ["Sentença", "Acordo", "Contrato ou título extrajudicial", "Certidão de dívida"],
      },
      { key: "cnpjs", label: "CNPJ do devedor (até 5)", type: "cnpj" },
      { key: "processo", label: "Número do processo", type: "text", required: true },
      OPTIONAL_FACTS,
    ],
    uses: ["credito", "empresa"],
    instructions:
      "O valor atualizado já está calculado e não pode ser refeito. Diga se vale executar pelo que apareceu, a ordem das medidas e o que é impenhorável. Desconsideração só com fato que mostre desvio ou confusão. A minuta pede as medidas ao juízo.",
    sections: [
      { key: "viabilidade", title: "Vale executar?", type: "text" },
      {
        key: "medidas",
        title: "Ordem das medidas",
        type: "table",
        columns: ["Ordem", "Medida", "Fundamento", "Depende de ordem judicial"],
      },
      {
        key: "bens",
        title: "Bens e garantias",
        type: "table",
        columns: ["Bem", "Origem", "Penhorável", "Valor R$"],
      },
      { key: "responsaveis", title: "Outros responsáveis possíveis", type: "list" },
      { key: "minuta", title: "Requerimento", type: "text" },
    ],
    opportunities: true,
    basis: [...LAW.execucao, ...LAW.fraude.slice(5, 7)],
  },
  {
    key: "hunter",
    number: 21,
    name: "Investigação de patrimônio oculto",
    brand: "Asset Hunter",
    text: "Cruza sócios, datas, transferências e processos e mostra indícios documentados.",
    group: "recuperar",
    priceReais: 399.9,
    restricted: true,
    documents: {
      most: 10,
      hint: "Contratos sociais, matrículas, certidões, escrituras e buscas judiciais.",
    },
    fields: [
      { key: "nome", label: "Nome do executado", type: "text", required: true },
      { key: "cnpjs", label: "CNPJ ligados a ele (até 5)", type: "cnpj" },
      { key: "obrigacao", label: "Data em que a dívida nasceu", type: "date", required: true },
      { key: "citacao", label: "Data da citação", type: "date" },
      {
        key: "processo",
        label: "Número do processo que justifica a pesquisa",
        type: "text",
        required: true,
      },
      FACTS,
    ],
    uses: ["empresa"],
    instructions:
      "Monte a cronologia e compare com a data da dívida e da citação. Todo indício traz fonte, data, natureza e confiança. Nunca escreva que houve fraude: escreva indício e o que ainda precisa ser provado. Terceiro de boa-fé é possibilidade a considerar. Não use dado sigiloso que não esteja nos documentos enviados.",
    sections: [
      {
        key: "cronologia",
        title: "Cronologia",
        type: "table",
        columns: ["Data", "Fato", "Antes ou depois da dívida", "Fonte"],
      },
      { key: "mapa", title: "Mapa de conexões", type: "graph" },
      {
        key: "indicios",
        title: "Indícios",
        type: "table",
        columns: [
          "Indício",
          "Figura jurídica a estudar",
          "Fonte",
          "Confiança",
          "O que falta provar",
        ],
      },
      { key: "alternativas", title: "Explicações legítimas possíveis", type: "list" },
      {
        key: "ativos",
        title: "Ativos possivelmente recuperáveis",
        type: "table",
        columns: ["Ativo", "Fonte", "Valor R$", "Obstáculo"],
      },
      {
        key: "medidas",
        title: "Medidas judiciais",
        type: "table",
        columns: ["Medida", "Fundamento", "Prazo", "Depende de ordem judicial"],
      },
      { key: "custos", title: "Custos e riscos", type: "list" },
      { key: "minuta", title: "Minuta do incidente ou requerimento", type: "text" },
    ],
    opportunities: true,
    basis: [...LAW.fraude, ...LAW.execucao.slice(4, 11), ...LAW.sigilo],
  },
];
export const findTool = (key: string) => STRATEGIC_TOOLS.find((item) => item.key === key);
export const toolSku = (key: string) => (key === "twin" ? TWIN_SKU : `SI_${key.toUpperCase()}`);
export const toolFeature = (key: string) => (key === "twin" ? TWIN_FEATURE : `strategic.${key}`);

export const STRATEGIC_PLANS = [
  ["SI_PROFISSIONAL", "Strategic Intelligence Profissional", 10, 397],
  ["SI_ESCRITORIO", "Strategic Intelligence Escritório", 40, 1_197],
  ["SI_CORPORATIVO", "Strategic Intelligence Corporativo", 150, 2_997],
] as const;

/** Sistemas que só respondem a ordem judicial ou convênio. O caminho é pedir e importar. */
export const RESTRICTED_SYSTEMS = [
  ["SISBAJUD", "Bloqueio e informação de contas e investimentos"],
  ["RENAJUD", "Restrição e consulta de veículos"],
  ["INFOJUD", "Declarações e dados da Receita Federal"],
  ["SNIPER", "Cruzamento de bens e vínculos pelo CNJ"],
  ["CCS-Bacen", "Onde a pessoa tem ou teve conta"],
  ["CNIB", "Indisponibilidade de imóveis"],
  ["ONR e registros de imóveis", "Matrículas e buscas de bens"],
  ["Juntas comerciais e REDESIM", "Atos e alterações de empresas"],
] as const;

const values = z.record(z.string().max(40), z.string().trim().max(12_000));
export const runToolSchema = z
  .object({
    tool: z.string(),
    title: z.string().trim().max(160).default(""),
    values,
    documentIds: z.array(z.string().uuid()).max(10).default([]),
    storyId: z.string().uuid().optional(),
    /** Áudio e vídeo: resumo e data calculados no aparelho; o arquivo não sai dele. */
    media: z
      .array(
        z.object({
          name: z.string().max(200),
          size: z.number().int().min(0),
          sha256: z.string().regex(/^[0-9a-f]{64}$/),
          modified: z.string().max(40),
          created: z.string().max(40).default(""),
        }),
      )
      .max(20)
      .default([]),
    processId: z.string().uuid().optional(),
    /** Pesquisa de patrimônio: por que e com qual base. */
    purpose: z.string().trim().max(500).default(""),
    declared: z.boolean().default(false),
  })
  .superRefine((input, ctx) => {
    const tool = findTool(input.tool);
    if (!tool) {
      ctx.addIssue({ code: "custom", path: ["tool"], message: "Ferramenta não encontrada." });
      return;
    }
    for (const field of tool.fields) {
      const value = input.values[field.key] ?? "";
      const skip = field.key === "caso" && input.storyId;
      const bad = (message: string) =>
        ctx.addIssue({ code: "custom", path: ["values", field.key], message });
      if (field.required && !value && !skip) bad(`Preencha: ${field.label}.`);
      if (!value) continue;
      if (field.options && !field.options.includes(value))
        bad(`Escolha uma opção: ${field.label}.`);
      if (field.type === "date" && !z.iso.date().safeParse(value).success)
        bad(`Data inválida: ${field.label}.`);
      if ((field.type === "number" || field.type === "money") && !(Number(value) >= 0))
        bad(`Número inválido: ${field.label}.`);
      if (field.type === "court" && !TOPIC_BODIES.some((body) => body.key === value)) {
        bad("Escolha o tribunal.");
      }
    }
    if (input.documentIds.length > tool.documents.most) {
      ctx.addIssue({
        code: "custom",
        path: ["documentIds"],
        message: `Envie até ${tool.documents.most} arquivos.`,
      });
    }
    if (tool.documents.required && !input.documentIds.length && !input.media.length) {
      ctx.addIssue({
        code: "custom",
        path: ["documentIds"],
        message: "Envie pelo menos um documento.",
      });
    }
    if (tool.restricted && (!input.declared || input.purpose.length < 10)) {
      ctx.addIssue({
        code: "custom",
        path: ["purpose"],
        message: "Declare a finalidade jurídica da pesquisa.",
      });
    }
  });
export type RunToolInput = z.output<typeof runToolSchema>;

export const WAR_AGENTS = {
  contraria: "Advogado da parte contrária",
  juiz: "Juiz ou juíza",
  ministerio: "Ministério Público",
  procuradoria: "Procuradoria",
  perito: "Perito",
  desembargador: "Desembargador",
  superior: "Tribunais superiores",
} as const;
export const WAR_STAGES = [
  ["contestacao", "Contestação", "contraria"],
  ["parecer", "Parecer do Ministério Público", "ministerio"],
  ["fazenda", "Visão da procuradoria", "procuradoria"],
  ["pericia", "Perícia", "perito"],
  ["audiencia", "Audiência", "juiz"],
  ["sentenca", "Sentença", "juiz"],
  ["acordao", "Acórdão", "desembargador"],
  ["superior", "Recurso ao tribunal superior", "superior"],
] as const;
export const turnSchema = z.object({
  text: z.string().trim().max(4_000).default(""),
  stage: z.string().max(20).optional(),
});

export const OPPORTUNITY_STATUS = {
  potencial: "Potencial",
  pedido: "Pedido feito",
  reconhecido: "Reconhecido",
  recebido: "Recebido",
  descartado: "Descartado",
} as const;
export type OpportunityStatus = keyof typeof OPPORTUNITY_STATUS;
const cents = z.number().int().min(0).max(1e13).nullable();
export const opportunitySchema = z.object({
  title: z.string().trim().min(3).max(200),
  basis: z.string().trim().max(1_000).default(""),
  risk: z.enum(["baixo", "medio", "alto"]).default("medio"),
  status: z.enum(Object.keys(OPPORTUNITY_STATUS) as [OpportunityStatus, ...OpportunityStatus[]]),
  potentialCents: cents.default(null),
  recognizedCents: cents.default(null),
  receivedCents: cents.default(null),
  feeCents: cents.default(null),
  dueOn: z.iso.date().nullable().default(null),
});

export const centralQuerySchema = z.object({
  court: z.string().max(20).optional(),
  author: z.string().trim().min(3).max(120).optional(),
  subject: z.string().trim().min(2).max(100).optional(),
  outcome: z.enum(["granted", "partial", "denied", "other"]).optional(),
  evidence: z.string().max(20).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  by: z.enum(["court", "body", "author", "class", "month", "evidence"]).default("court"),
});

/** Acordo contra processo, em valor presente. Conta fechada, igual para todos. */
export function settlementMath(input: {
  claim: number;
  offer: number;
  installments: number;
  winPercent: number;
  sharePercent: number;
  months: number;
  costs: number;
  payPercent: number;
  yearlyRate: number;
  feePercent: number;
}) {
  const monthly = (1 + input.yearlyRate / 100) ** (1 / 12) - 1;
  const parcels = Math.max(1, Math.round(input.installments));
  const each = input.offer / parcels;
  const settlement = Array.from({ length: parcels }, (_, i) => each / (1 + monthly) ** i).reduce(
    (sum, value) => sum + value,
    0,
  );
  const process = (win: number) =>
    (input.claim * (input.sharePercent / 100) * (win / 100) * (input.payPercent / 100)) /
      (1 + monthly) ** input.months -
    input.costs;
  const expected = process(input.winPercent);
  const full = process(100) + input.costs;
  /** Chance em que os dois caminhos valem o mesmo. */
  const breakEven =
    full > 0 ? Math.min(100, Math.max(0, ((settlement + input.costs) / full) * 100)) : null;
  const net = (value: number) => value * (1 - input.feePercent / 100);
  return {
    settlement,
    expected,
    difference: settlement - expected,
    breakEven,
    best: process(100),
    worst: -input.costs,
    settlementNet: net(settlement),
    expectedNet: expected > 0 ? net(expected) : expected,
    /** Abaixo disso, seguir no processo vale mais. */
    floor: Math.max(0, expected),
  };
}
