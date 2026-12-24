/**
 * O que o assistente consegue fazer dentro do VerasJuris. Tudo passa pelas mesmas rotas e permissões
 * da tela: ele nunca vê nem altera algo que a própria pessoa não poderia.
 */
import type { StudioTool } from "@verasjuris/ai";
import { z } from "zod";
import { fileSpecSchema } from "./files.js";

/** Chama a API como a própria pessoa. */
export type AsUser = <T = Record<string, unknown>>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: Record<string, unknown>,
) => Promise<T>;

type Ctx = { api: AsUser; org: string };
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

export const STUDIO_TOOLS: StudioTool[] = Object.entries({ ...TOOLS, ...ENGINE }).map(
  ([name, item]) => ({
    name,
    description: item.description,
    parameters: z.toJSONSchema(item.schema, { io: "input", unrepresentable: "any" }) as Record<
      string,
      unknown
    >,
  }),
);
