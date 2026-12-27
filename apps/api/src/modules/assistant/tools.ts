/**
 * O que o assistente consegue fazer dentro do VerasJuris. Tudo passa pelas mesmas rotas e permissões
 * da tela: ele nunca vê nem altera algo que a própria pessoa não poderia.
 */
import type { DatajudProvider, StudioTool } from "@verasjuris/ai";
import { addForensicBusinessDays, djenTermDates } from "@verasjuris/notifications";
import { AppError } from "@verasjuris/types";
import { z } from "zod";
import { calculate, correctValue, INDEXES, readSeries, type IndexName } from "./calculations.js";
import { fileSpecSchema } from "./files.js";

/** Chama a API como a própria pessoa. */
export type AsUser = <T = Record<string, unknown>>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: Record<string, unknown>,
) => Promise<T>;

type Ctx = { api: AsUser; org: string; datajud?: () => Promise<DatajudProvider | null> };
type Tool = {
  description: string;
  schema: z.ZodType;
  /** read: roda na hora. write: vira proposta e espera o "sim". */
  kind: "read" | "write";
  /** Frase mostrada antes de confirmar. */
  summary?: (args: never) => string;
  run: (ctx: Ctx, args: never) => Promise<unknown>;
  href?: string;
};
const tool = <S extends z.ZodType>(value: {
  description: string;
  schema: S;
  kind: "read" | "write";
  summary?: (args: z.output<S>) => string;
  run: (ctx: Ctx, args: z.output<S>) => Promise<unknown>;
  href?: string;
}): Tool => value as unknown as Tool;

const query = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  return `?${search}`;
};
const busca = z.object({ busca: z.string().max(120).optional().describe("Texto livre") });
const dias = z.object({ dias: z.number().int().min(1).max(365).default(30) });
const uuid = z.uuid();
const dataHora = z.iso
  .datetime({ offset: true })
  .describe("Data e hora ISO com fuso, ex.: 2027-01-20T14:00:00-03:00");
const dia = z.iso.date().describe("AAAA-MM-DD");
const br = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
/** As rotas aceitam só data em UTC. */
const utc = (iso?: string) => (iso ? new Date(iso).toISOString() : undefined);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

export const TOOLS: Record<string, Tool> = {
  buscar_casos: tool({
    description: "Lista ou procura casos do escritório.",
    schema: busca,
    kind: "read",
    run: ({ api, org }, a) => api("GET", `${org}/matters${query({ q: a.busca, limit: 20 })}`),
  }),
  buscar_clientes: tool({
    description: "Lista ou procura clientes.",
    schema: busca,
    kind: "read",
    run: ({ api, org }, a) => api("GET", `${org}/crm/clients${query({ q: a.busca, limit: 20 })}`),
  }),
  buscar_processos: tool({
    description: "Lista ou procura processos judiciais cadastrados.",
    schema: busca,
    kind: "read",
    run: ({ api, org }, a) =>
      api("GET", `${org}/judicial-processes${query({ q: a.busca, limit: 20 })}`),
  }),
  listar_prazos: tool({
    description: "Prazos dos próximos dias.",
    schema: dias,
    kind: "read",
    run: ({ api, org }, a) =>
      api("GET", `${org}/deadlines${query({ from: inDays(-7), to: inDays(a.dias), limit: 50 })}`),
  }),
  listar_tarefas: tool({
    description: "Tarefas do escritório.",
    schema: busca,
    kind: "read",
    run: ({ api, org }, a) => api("GET", `${org}/tasks${query({ q: a.busca, limit: 50 })}`),
  }),
  listar_agenda: tool({
    description: "Compromissos dos próximos dias.",
    schema: dias,
    kind: "read",
    run: ({ api, org }, a) =>
      api(
        "GET",
        `${org}/calendar/events${query({ from: inDays(-1), to: inDays(a.dias), limit: 50 })}`,
      ),
  }),
  buscar_documentos: tool({
    description: "Lista ou procura documentos guardados. Use ler_documento para ver o conteúdo.",
    schema: busca,
    kind: "read",
    run: ({ api, org }, a) => api("GET", `${org}/documents${query({ q: a.busca, limit: 20 })}`),
  }),
  listar_fontes_publicas: tool({
    description:
      "Fontes oficiais que estão no ar para consulta direta (tribunais, legislação, CNPJ, dados do governo), com operações e parâmetros.",
    schema: z.object({}),
    kind: "read",
    run: async ({ api, org }) => {
      const { items } = await api<{
        items: Array<{
          key: string;
          name: string;
          purpose: string;
          status: string;
          accessMode: string;
          callable: boolean;
          operations: Array<{
            key: string;
            label: string;
            mutating?: boolean;
            params: Array<{ key: string; label: string; required?: boolean }>;
          }>;
        }>;
      }>("GET", `${org}/integration-hub/connectors`);
      return items
        .filter((i) => i.status === "operational" && i.accessMode === "public_api" && i.callable)
        .map((i) => ({
          fonte: i.key,
          nome: i.name,
          para: i.purpose,
          operacoes: i.operations
            .filter((o) => !o.mutating)
            .map((o) => ({ operacao: o.key, nome: o.label, parametros: o.params })),
        }));
    },
  }),
  consultar_fonte_publica: tool({
    description:
      "Consulta uma fonte oficial que está no ar. Veja antes, em listar_fontes_publicas, a chave, a operação e os parâmetros.",
    schema: z.object({
      fonte: z.string().regex(/^[a-z0-9_]+$/),
      operacao: z.string().regex(/^[a-z0-9_]+$/),
      parametros: z.record(z.string(), z.string()).default({}),
    }),
    kind: "read",
    run: async ({ api, org }, a) => {
      const sources = (await TOOLS.listar_fontes_publicas!.run(
        { api, org },
        {} as never,
      )) as Array<{
        fonte: string;
        operacoes: Array<{ operacao: string }>;
      }>;
      // Só leitura gratuita: nada que envie, gaste ou use a credencial de alguém.
      const allowed = sources
        .find((item) => item.fonte === a.fonte)
        ?.operacoes.some((item) => item.operacao === a.operacao);
      if (!allowed) return { erro: "Fonte ou operação indisponível para consulta direta." };
      return api(
        "POST",
        `${org}/integration-hub/connectors/${a.fonte}/operations/${a.operacao}/execute`,
        { params: a.parametros },
      );
    },
  }),

  acompanhar_tudo: tool({
    description:
      "Situação de tudo que está em andamento: processos, pedidos a órgãos, serviços extrajudiciais e contratados.",
    schema: z.object({}),
    kind: "read",
    run: ({ api, org }) => api("GET", `${org}/tracking`),
  }),
  analises_estrategicas: tool({
    description:
      "Análises da Strategic Intelligence já feitas, plano, preços e total de oportunidades. Com id, traz o relatório.",
    schema: z.object({ id: uuid.optional() }),
    kind: "read",
    run: ({ api, org }, a) => api("GET", `${org}/strategic${a.id ? `/runs/${a.id}` : ""}`),
  }),
  oportunidades_economicas: tool({
    description: "Oportunidades de recuperação de valores, com situação e valores.",
    schema: z.object({}),
    kind: "read",
    run: ({ api, org }) => api("GET", `${org}/strategic/opportunities`),
  }),
  noticias_do_dia: tool({
    description: "Notícias jurídicas, econômicas e empresariais mais novas, com o link da fonte.",
    schema: z.object({}),
    kind: "read",
    run: ({ api }) => api("GET", "/v1/social/news"),
  }),
  catalogo_extrajudicial: tool({
    description: "Serviços em cartórios e órgãos, com preço e documentos.",
    schema: z.object({}),
    kind: "read",
    run: ({ api }) => api("GET", "/v1/filings/catalog"),
  }),
  lancar_oportunidade: tool({
    description: "Lança uma oportunidade econômica no painel, sempre como potencial.",
    schema: z.object({
      titulo: z.string().min(3).max(200),
      fundamento: z.string().max(1_000).default(""),
      valorReais: z.number().min(0).max(1e10).optional(),
      prazo: dia.optional(),
    }),
    kind: "write",
    summary: (a) => `Lançar a oportunidade "${a.titulo}"`,
    href: "/app/estrategia/oportunidades",
    run: ({ api, org }, a) =>
      api("POST", `${org}/strategic/opportunities`, {
        title: a.titulo,
        basis: a.fundamento,
        status: "potencial",
        potentialCents: a.valorReais === undefined ? null : Math.round(a.valorReais * 100),
        dueOn: a.prazo ?? null,
      }),
  }),

  criar_cliente: tool({
    description: "Cadastra um cliente. Só use dados que a pessoa informou.",
    schema: z.object({
      nome: z.string().min(2).max(160),
      empresa: z.boolean().default(false),
      documento: z.string().max(22).optional().describe("CPF ou CNPJ"),
      email: z.string().max(200).optional(),
      telefone: z.string().max(40).optional(),
      observacoes: z.string().max(2_000).optional(),
    }),
    kind: "write",
    href: "/app/crm/clientes",
    summary: (a) =>
      `Cadastrar o cliente ${a.nome}${a.documento ? `, documento ${a.documento}` : ""}${a.email ? `, ${a.email}` : ""}`,
    run: ({ api, org }, a) =>
      api("POST", `${org}/crm/clients`, {
        personType: a.empresa ? "organization" : "person",
        ...(a.empresa
          ? { legalName: a.nome, cnpj: a.documento }
          : { fullName: a.nome, cpf: a.documento }),
        email: a.email,
        phone: a.telefone,
        notes: a.observacoes,
      }),
  }),
  criar_caso: tool({
    description: "Abre um caso para um cliente existente. Busque o cliente antes para ter o id.",
    schema: z.object({
      titulo: z.string().min(2).max(200),
      clienteId: uuid,
      resumo: z.string().max(4_000).optional(),
      urgente: z.boolean().default(false),
    }),
    kind: "write",
    href: "/app/casos",
    summary: (a) => `Abrir o caso "${a.titulo}"${a.urgente ? ", com urgência" : ""}`,
    run: ({ api, org }, a) =>
      api("POST", `${org}/matters`, {
        title: a.titulo,
        clientId: a.clienteId,
        summary: a.resumo,
        priority: a.urgente ? "urgent" : "normal",
      }),
  }),
  criar_tarefa: tool({
    description: "Cria uma tarefa.",
    schema: z.object({
      titulo: z.string().min(2).max(300),
      descricao: z.string().max(4_000).optional(),
      vence: dataHora.optional(),
      casoId: uuid.optional(),
    }),
    kind: "write",
    href: "/app/tarefas",
    summary: (a) => `Criar a tarefa "${a.titulo}"${a.vence ? ` para ${br(a.vence)}` : ""}`,
    run: ({ api, org }, a) =>
      api("POST", `${org}/tasks`, {
        title: a.titulo,
        description: a.descricao,
        dueAt: utc(a.vence),
        legalMatterId: a.casoId,
      }),
  }),
  concluir_tarefa: tool({
    description: "Marca uma tarefa existente como concluída.",
    schema: z.object({ tarefaId: uuid, titulo: z.string().max(300) }),
    kind: "write",
    href: "/app/tarefas",
    summary: (a) => `Concluir a tarefa "${a.titulo}"`,
    run: ({ api, org }, a) => api("PATCH", `${org}/tasks/${a.tarefaId}`, { status: "done" }),
  }),
  criar_prazo: tool({
    description:
      "Registra um prazo com a data final informada pela pessoa. O prazo nasce pendente de confirmação por um responsável.",
    schema: z.object({
      titulo: z.string().min(2).max(300),
      inicio: dia,
      vence: dataHora,
      fundamento: z.string().max(1_000).optional(),
      casoId: uuid.optional(),
    }),
    kind: "write",
    href: "/app/prazos",
    summary: (a) => `Registrar o prazo "${a.titulo}", vencimento em ${br(a.vence)}`,
    run: ({ api, org }, a) =>
      api("POST", `${org}/deadlines`, {
        title: a.titulo,
        baseDate: utc(`${a.inicio}T12:00:00-03:00`),
        manualDueAt: utc(a.vence),
        ruleType: "manual_date",
        ruleDescription: a.fundamento,
        legalMatterId: a.casoId,
        status: "pending_confirmation",
      }),
  }),
  criar_compromisso: tool({
    description: "Põe um compromisso na agenda do VerasJuris.",
    schema: z.object({
      titulo: z.string().min(2).max(300),
      inicio: dataHora,
      fim: dataHora,
      tipo: z
        .enum(["hearing", "expert_exam", "meeting", "consultation", "other"])
        .default("meeting"),
      local: z.string().max(300).optional(),
      casoId: uuid.optional(),
    }),
    kind: "write",
    href: "/app/agenda",
    summary: (a) => `Agendar "${a.titulo}" em ${br(a.inicio)}${a.local ? `, ${a.local}` : ""}`,
    run: ({ api, org }, a) =>
      api("POST", `${org}/calendar/events`, {
        title: a.titulo,
        startsAt: utc(a.inicio),
        endsAt: utc(a.fim),
        eventType: a.tipo,
        locationText: a.local,
        legalMatterId: a.casoId,
        timezone: "America/Sao_Paulo",
      }),
  }),
};

const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .describe("AAAA-MM");
const percent = z.number().min(0).max(100).default(0);
const datajudOf = async ({ datajud }: Ctx) => {
  const provider = await datajud?.();
  if (!provider) throw new AppError("NOT_CONFIGURED", "O Datajud está fora do ar no momento.");
  return provider;
};

/** Só para especialistas contratados. Todas são leitura ou conta. */
export const SPECIALIST_TOOLS = {
  calcular: tool({
    description: "Calculadora exata. Use para toda conta. Ex.: (1500.50 + 300) * 20%",
    schema: z.object({ conta: z.string().min(1).max(500) }),
    kind: "read",
    run: async (_ctx, a) => ({ conta: a.conta, resultado: calculate(a.conta) }),
  }),
  corrigir_valor: tool({
    description:
      "Atualiza um valor com o índice oficial do Banco Central e soma juros, multa e honorários. Devolve a memória mês a mês. Selic já inclui juros.",
    schema: z.object({
      valor: z.number().positive().max(1e12),
      indice: z.enum(Object.keys(INDEXES) as [IndexName, ...IndexName[]]),
      inicio: month,
      fim: month,
      jurosAoMes: percent.describe("Juros simples ao mês, em %"),
      multa: percent,
      honorarios: percent,
    }),
    kind: "read",
    run: async ({ api, org }, a) => {
      if (a.indice === "SELIC" && a.jurosAoMes > 0) {
        return { erro: "A Selic já inclui juros. Tire os juros ou escolha outro índice." };
      }
      const day = (value: string) => `01/${value.slice(5)}/${value.slice(0, 4)}`;
      const answer = await api<{ data: unknown; execution: { errorMessage?: string | null } }>(
        "POST",
        `${org}/integration-hub/connectors/banco_central/operations/serie/execute`,
        { params: { codigo: INDEXES[a.indice], inicio: day(a.inicio), fim: day(a.fim) } },
      );
      const rates = readSeries(answer.data);
      if (rates.length === 0) return { erro: "O Banco Central não devolveu o índice agora." };
      return {
        fonte: `Banco Central, SGS, série ${INDEXES[a.indice]}`,
        indice: a.indice,
        ...correctValue({
          value: a.valor,
          from: a.inicio,
          to: a.fim,
          rates,
          monthlyInterest: a.jurosAoMes,
          finePercent: a.multa,
          feePercent: a.honorarios,
          simple: a.indice === "SELIC",
        }),
      };
    },
  }),
  calcular_prazo: tool({
    description:
      "Conta prazo processual em dias úteis, com feriados nacionais e recesso forense. Informe a disponibilização no DJEN ou, se o início já é conhecido, a data em que a contagem começa.",
    schema: z.object({
      disponibilizadoEm: dia.optional(),
      primeiroDia: dia.optional().describe("Primeiro dia da contagem, se já conhecido"),
      dias: z.number().int().min(1).max(365),
      emDobro: z.boolean().default(false),
    }),
    kind: "read",
    run: async (_ctx, a) => {
      const term = a.disponibilizadoEm ? djenTermDates(a.disponibilizadoEm) : null;
      const start = term?.termStartsOn ?? a.primeiroDia;
      if (!start) return { erro: "Informe a disponibilização ou o primeiro dia da contagem." };
      const days = a.dias * (a.emDobro ? 2 : 1);
      return {
        ...(term ?? {}),
        inicioDaContagem: start,
        diasUteis: days,
        vencimento: addForensicBusinessDays(start, days),
        naoConsiderado: "Feriados estaduais e municipais e suspensões do tribunal.",
      };
    },
  }),
  consultar_andamentos: tool({
    description:
      "Classe, assunto, vara e movimentações de um processo pelo número CNJ, no Datajud. Não traz partes nem documentos.",
    schema: z.object({ numero: z.string().min(20).max(30) }),
    kind: "read",
    run: async (ctx, a) => {
      const found = await (await datajudOf(ctx)).fetchByNumber(a.numero);
      // Segredo de justiça não é mostrado, mesmo que a base responda.
      const open = found.filter((item) => !item.confidentialityLevel);
      return open.length
        ? open.map((item) => ({
            tribunal: item.tribunal,
            grau: item.degree,
            classe: item.className,
            assuntos: item.subjects.map((s) => s.name),
            vara: item.courtBody,
            ajuizadoEm: item.filedAt,
            atualizadoEm: item.lastUpdatedAt,
            movimentacoes: item.movements
              .slice(-80)
              .map((m) => [m.occurredAt?.slice(0, 10), m.name, ...m.complements].join(" | ")),
          }))
        : "Nenhum processo público com este número no Datajud.";
    },
  }),
  estatistica_processos: tool({
    description:
      "Estatística de uma amostra de processos no Datajud, por tribunal e assunto, classe ou vara: resultado, tempo até a decisão e varas.",
    schema: z.object({
      tribunal: z.string().min(3).max(10).describe("Sigla, ex.: TJPB, TRT13, TRF5"),
      assunto: z.string().min(3).max(120).optional(),
      classe: z.string().min(3).max(120).optional(),
      vara: z.string().min(3).max(120).optional(),
    }),
    kind: "read",
    run: async (ctx, a) => ({
      fonte: "Datajud, CNJ",
      filtros: a,
      ...(await (await datajudOf(ctx)).statistics(a)),
    }),
  }),
  listar_intimacoes: tool({
    description: "Intimações captadas pela OAB cadastrada no escritório.",
    schema: z.object({
      busca: z.string().max(120).optional(),
      situacao: z.enum(["new", "linked", "triaged", "dismissed"]).optional(),
    }),
    kind: "read",
    run: ({ api, org }, a) =>
      api(
        "GET",
        `${org}/court-communications${query({ q: a.busca, status: a.situacao, pageSize: 20 })}`,
      ),
  }),
  listar_contratos: tool({
    description: "Contratos do escritório, com situação e vencimento.",
    schema: busca,
    kind: "read",
    run: ({ api, org }, a) => api("GET", `${org}/contracts${query({ q: a.busca, limit: 50 })}`),
  }),
  listar_funil: tool({
    description: "Pessoas em atendimento que ainda não são clientes.",
    schema: busca,
    kind: "read",
    run: ({ api, org }, a) => api("GET", `${org}/crm/leads${query({ q: a.busca, limit: 50 })}`),
  }),
  painel_escritorio: tool({
    description: "Indicadores reais do escritório em um período.",
    schema: z.object({
      area: z.enum(["executive", "legal", "operations", "finance", "customers"]),
      inicio: dia,
      fim: dia,
    }),
    kind: "read",
    run: ({ api, org }, a) =>
      api(
        "GET",
        `${org}/analytics/dashboard${query({ tab: a.area, periodStart: `${a.inicio}T00:00:00.000Z`, periodEnd: `${a.fim}T23:59:59.999Z` })}`,
      ),
  }),
} satisfies Record<string, Tool>;
export type SpecialistTool = keyof typeof SPECIALIST_TOOLS | "mostrar_simulado";

export const quizArgs = z.object({
  titulo: z.string().min(2).max(120),
  questoes: z
    .array(
      z.object({
        enunciado: z.string().min(5).max(2_000),
        alternativas: z.array(z.string().min(1).max(600)).min(2).max(5),
        correta: z.number().int().min(0).max(4).describe("Posição da certa, começando em 0"),
        explicacao: z.string().min(5).max(2_000),
      }),
    )
    .min(1)
    .max(10),
});

/** Ferramentas que o motor executa por conta própria: gerar arquivo, imagem, gráfico e abrir tela. */
export const imageArgs = z.object({
  descricao: z.string().min(5).max(4_000),
  formato: z.enum(["quadrado", "paisagem", "retrato"]).default("quadrado"),
  editarDocumentoId: uuid.optional().describe("Imagem enviada pela pessoa que deve ser alterada"),
});
export const chartArgs = z.object({
  titulo: z.string().min(2).max(120),
  tipo: z.enum(["barras", "linhas"]),
  rotulos: z.array(z.string().max(60)).min(1).max(60),
  series: z
    .array(z.object({ nome: z.string().max(60), valores: z.array(z.number()).max(60) }))
    .min(1)
    .max(5),
  unidade: z.string().max(20).optional(),
});
export const SCREENS = {
  peticionar: ["/app/peticionar", "Peticionar com o seu certificado"],
  assinar: ["/app/assinar", "Assinar documento"],
  assinatura: ["/app/assinatura", "Plano, créditos e pagamentos"],
  estrategia: ["/app/estrategia", "Strategic Intelligence"],
  jurimetria: ["/app/jurimetria", "Jurimetria"],
  oportunidades: ["/app/estrategia/oportunidades", "Oportunidades econômicas"],
  acompanhamento: ["/app/acompanhar", "Acompanhamento"],
  extrajudicial: ["/app/extrajudicial", "Serviços extrajudiciais"],
  marketplace: ["/app/marketplace", "Pedir um serviço"],
  pecas: ["/app/documentos-juridicos/minutas/nova", "Escrever peça"],
  integracoes: ["/app/conexoes", "Minhas conexões"],
  noticias: ["/explorar?aba=noticias", "Notícias do dia"],
  fixador: ["/app/fixador", "Fixador de casos"],
  financeiro: ["/app/financeiro", "Financeiro do escritório"],
  inss: ["/app/assistido/inss", "Pedidos ao INSS"],
  assistido: ["/app/assistido", "Pedidos a órgãos"],
  consultas: ["/app/consultas", "Consultas em sites oficiais"],
  documentos: ["/app/documentos", "Documentos"],
  atendimento: ["/app/atendimento", "Falar com o atendimento"],
} as const;
export const screenArgs = z.object({
  tela: z.enum(Object.keys(SCREENS) as [keyof typeof SCREENS, ...(keyof typeof SCREENS)[]]),
});
export const readDocumentArgs = z.object({ documentoId: uuid });
export const memoryArgs = z.object({ texto: z.string().min(3).max(500) });
export { fileSpecSchema as fileArgs };

const ENGINE: Record<string, { description: string; schema: z.ZodType }> = {
  ler_documento: {
    description: "Lê o conteúdo de um documento guardado, inclusive PDF digitalizado e imagem.",
    schema: readDocumentArgs,
  },
  criar_arquivo: {
    description:
      "Gera um arquivo real para baixar e editar: docx ou pdf (markdown), xlsx ou csv (sheets, primeira linha é o cabeçalho, fórmulas começam com =), pptx (slides). Use quando a pessoa pedir documento, petição, planilha, relatório ou apresentação. Escreva o conteúdo completo.",
    schema: fileSpecSchema,
  },
  criar_imagem: { description: "Gera ou edita uma imagem.", schema: imageArgs },
  mostrar_grafico: { description: "Mostra um gráfico na conversa.", schema: chartArgs },
  abrir_tela: {
    description:
      "Mostra um botão para a tela certa. Obrigatório para peticionar, assinar, pagar ou excluir: essas ações só a pessoa faz.",
    schema: screenArgs,
  },
  lembrar: {
    description: "Guarda na memória uma preferência que a pessoa pediu para lembrar.",
    schema: memoryArgs,
  },
};

const describe = (tools: Record<string, { description: string; schema: z.ZodType }>) =>
  Object.entries(tools).map(
    ([name, item]): StudioTool => ({
      name,
      description: item.description,
      parameters: z.toJSONSchema(item.schema, { io: "input", unrepresentable: "any" }) as Record<
        string,
        unknown
      >,
    }),
  );

export const STUDIO_TOOLS = describe({ ...TOOLS, ...ENGINE });
export const studioTools = (extra: SpecialistTool[]): StudioTool[] => [
  ...STUDIO_TOOLS,
  ...describe({
    ...Object.fromEntries(
      Object.entries(SPECIALIST_TOOLS).filter(([name]) => extra.includes(name as SpecialistTool)),
    ),
    ...(extra.includes("mostrar_simulado")
      ? {
          mostrar_simulado: {
            description:
              "Mostra um simulado de múltipla escolha que a pessoa responde na tela, com correção na hora. Não repita as questões no texto.",
            schema: quizArgs,
          },
        }
      : {}),
  }),
];
