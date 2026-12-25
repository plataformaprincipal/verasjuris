import { z } from "zod";

/** Trabalho feito por gente: o que está incluso, as etapas e quantos encontros. */
export type ServiceTemplate = {
  text: string;
  points: string[];
  steps: string[];
  sessions: number;
  /** Prazo combinado da entrega, em dias corridos, contado da compra. */
  days: number;
  /** Linhas de planilha que podem ser importadas neste serviço. */
  importRows?: number;
};

export const SERVICE_TEMPLATES: Record<string, ServiceTemplate> = {
  SRV_IMPL_ESSENCIAL: {
    text: "Sua conta pronta para usar.",
    points: ["Dados do escritório e equipe", "Permissões básicas", "Um encontro on-line"],
    steps: [
      "Conferir os dados do escritório",
      "Convidar a equipe",
      "Fazer o encontro on-line",
      "Tirar dúvidas da primeira semana",
    ],
    sessions: 1,
    days: 15,
  },
  SRV_IMPL_PRO: {
    text: "Conta, modelos e integrações configurados.",
    points: [
      "Tudo da Essencial",
      "Modelos de documentos e permissões por função",
      "Integrações e dois encontros",
    ],
    steps: [
      "Entender a rotina do escritório",
      "Configurar equipe e permissões",
      "Cadastrar os modelos de documentos",
      "Ligar as integrações",
      "Treinar a equipe",
      "Tirar dúvidas da primeira quinzena",
    ],
    sessions: 2,
    days: 30,
  },
  SRV_IMPL_AVANCADA: {
    text: "Implantação completa, com fluxos automáticos.",
    points: [
      "Tudo da Profissional",
      "Fluxos automáticos e painéis",
      "Quatro encontros no primeiro mês",
    ],
    steps: [
      "Mapear os processos de trabalho",
      "Configurar equipe, permissões e modelos",
      "Ligar as integrações",
      "Montar os fluxos automáticos",
      "Configurar os indicadores",
      "Treinar a equipe",
      "Acompanhar o primeiro mês",
    ],
    sessions: 4,
    days: 45,
  },
  SRV_MIG_BASICA: {
    text: "Seus clientes e casos trazidos de planilhas.",
    points: ["Até 1.000 linhas", "Você confere antes de gravar", "Dá para desfazer"],
    steps: [
      "Receber as planilhas",
      "Ajustar as colunas",
      "Importar e conferir",
      "Aprovar o resultado",
    ],
    sessions: 1,
    days: 15,
    importRows: 1_000,
  },
  SRV_MIG_ESTRUTURADA: {
    text: "Clientes, casos, processos, prazos e tarefas.",
    points: ["Até 20.000 linhas", "Dados ligados entre si", "Conferência por amostra com você"],
    steps: [
      "Receber os dados e mapear as colunas",
      "Importar clientes e casos",
      "Importar processos, prazos e tarefas",
      "Conferir uma amostra com o cliente",
      "Aprovar o resultado",
    ],
    sessions: 1,
    days: 30,
    importRows: 20_000,
  },
  SRV_MIG_GRANDE: {
    text: "Migração de grande acervo, com análise de uma amostra.",
    points: [
      "Volume combinado na proposta",
      "Importação em lotes",
      "Relatório do que entrou e do que ficou de fora",
    ],
    steps: [
      "Analisar uma amostra",
      "Mapear as colunas",
      "Importar o primeiro lote e conferir",
      "Importar os demais lotes",
      "Entregar o relatório final",
    ],
    sessions: 2,
    days: 60,
    importRows: 200_000,
  },
  SRV_TREINAMENTO: {
    text: "Aula particular on-line, no horário que você sugerir.",
    points: ["Uma hora por sessão", "Assunto escolhido por você", "Compre quantas precisar"],
    steps: ["Combinar o assunto", "Fazer a aula"],
    sessions: 1,
    days: 30,
  },
  SRV_BOOTCAMP: {
    text: "Treinamento da equipe inteira, com roteiro e exercícios.",
    points: ["Dois encontros on-line", "Roteiro para a sua área", "Exercícios com casos de teste"],
    steps: [
      "Entender o nível da equipe",
      "Preparar o roteiro",
      "Fazer o primeiro encontro",
      "Fazer o segundo encontro",
      "Enviar o material",
    ],
    sessions: 2,
    days: 30,
  },
  SRV_REVISAO_OPERACIONAL: {
    text: "Revisão do uso a cada três meses, com plano de melhoria.",
    points: ["Relatório de uso do trimestre", "Um encontro para decidir ajustes", "Plano de ação"],
    steps: ["Gerar o relatório de uso", "Fazer o encontro", "Entregar o plano de ação"],
    sessions: 1,
    days: 20,
  },
  ENT_CUSTOM_INTEGRATIONS: {
    text: "Ligamos o VerasJuris ao sistema que a sua empresa usa.",
    points: [
      "Escopo e valor fechados na proposta",
      "Teste com você antes de ligar",
      "Documentação da entrega",
    ],
    steps: [
      "Fechar o escopo",
      "Receber o acesso de teste",
      "Construir a integração",
      "Testar com o cliente",
      "Ligar em produção",
      "Entregar a documentação",
    ],
    sessions: 2,
    days: 60,
  },
  WL_SETUP: {
    text: "A plataforma com o nome, as cores e o endereço da sua empresa.",
    points: ["Marca, cores e e-mails", "Endereço próprio", "Teste completo antes de abrir"],
    steps: [
      "Receber a marca",
      "Configurar nome, cor e logo",
      "Ligar o endereço próprio",
      "Testar login, e-mails e telas",
      "Abrir para os usuários",
    ],
    sessions: 2,
    days: 45,
  },
  ENV_DEDICATED: {
    text: "Instalação só da sua empresa, com banco de dados separado.",
    points: [
      "Servidor e banco exclusivos",
      "Situação acompanhada por aqui",
      "Implantação combinada na proposta",
    ],
    steps: [
      "Definir região e capacidade",
      "Contratar a hospedagem",
      "Instalar e criar as chaves",
      "Testar a instalação",
      "Entregar o acesso",
    ],
    sessions: 2,
    days: 45,
  },
  ENT_SSO_SCIM: {
    text: "A equipe entra com a conta da empresa, e quem sai perde o acesso sozinho.",
    points: [
      "Microsoft Entra, Google Workspace, Okta e outros com OpenID Connect",
      "Criação e bloqueio automáticos por SCIM",
      "Teste com a sua equipe de TI",
    ],
    steps: [
      "Provar o domínio de e-mail",
      "Ligar o login da empresa",
      "Testar com um usuário",
      "Ligar a criação automática de usuários",
      "Exigir o login da empresa, se desejado",
    ],
    sessions: 2,
    days: 30,
  },
  ENT_CRITICAL_SUPPORT: {
    text: "Urgência com hora marcada para a primeira resposta.",
    points: [
      "Prazo de resposta combinado na proposta",
      "Aviso imediato à equipe",
      "Relatório do que foi cumprido",
    ],
    steps: ["Combinar os contatos de emergência", "Fazer um chamado de teste"],
    sessions: 1,
    days: 10,
  },
};

export const JOB_STATUS = {
  open: "Em andamento",
  delivered: "Entregue, espera o seu aceite",
  accepted: "Concluído",
  cancelled: "Cancelado",
} as const;
export const SESSION_STATUS = {
  requested: "Esperando confirmação",
  confirmed: "Confirmado",
  done: "Realizado",
  cancelled: "Cancelado",
} as const;

const future = z.iso
  .datetime({ offset: true, message: "Escolha dia e hora." })
  .refine((value) => Date.parse(value) > Date.now(), "Escolha um horário futuro.");

export const requestSessionSchema = z.object({
  options: z.array(future).min(1, "Sugira ao menos um horário.").max(3),
  note: z.string().trim().max(1_000).default(""),
});
export const confirmSessionSchema = z.object({
  startsAt: future,
  durationMinutes: z.number().int().min(15).max(480).default(60),
  meetingUrl: z
    .url({ protocol: /^https$/, message: "Cole o link da reunião, com https." })
    .max(500),
});
export const updateJobSchema = z
  .object({
    steps: z
      .array(z.object({ key: z.string().max(60), done: z.boolean() }))
      .max(30)
      .optional(),
    dueAt: z.iso.date().optional(),
    assignToMe: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), "Nada para mudar.");
export const deliverJobSchema = z.object({
  note: z.string().trim().min(10, "Conte o que foi entregue.").max(6_000),
});
export const decideJobSchema = z.discriminatedUnion("accept", [
  z.object({ accept: z.literal(true) }),
  z.object({
    accept: z.literal(false),
    reason: z.string().trim().min(10, "Conte o que falta.").max(4_000),
  }),
]);

/* ─── Importação ─── */

export const IMPORT_KINDS = {
  clients: "Clientes",
  matters: "Casos",
  processes: "Processos",
  deadlines: "Prazos",
  tasks: "Tarefas",
} as const;
export type ImportKind = keyof typeof IMPORT_KINDS;

/** Coluna: [nome do campo, texto na tela, outros nomes aceitos, obrigatória]. */
export const IMPORT_COLUMNS: Record<
  ImportKind,
  Array<{ key: string; label: string; also: string[]; required?: boolean }>
> = {
  clients: [
    {
      key: "name",
      label: "Nome",
      also: ["cliente", "nome completo", "razao social"],
      required: true,
    },
    { key: "document", label: "CPF ou CNPJ", also: ["cpf", "cnpj", "cpf/cnpj", "documento"] },
    { key: "email", label: "E-mail", also: ["email"] },
    { key: "phone", label: "Telefone", also: ["celular", "whatsapp", "fone"] },
    { key: "notes", label: "Observações", also: ["observacao", "obs", "notas"] },
  ],
  matters: [
    { key: "title", label: "Título", also: ["caso", "assunto", "nome do caso"], required: true },
    {
      key: "client",
      label: "Cliente",
      also: ["cpf ou cnpj do cliente", "nome do cliente", "cpf", "cnpj"],
      required: true,
    },
    { key: "summary", label: "Resumo", also: ["descricao", "observacoes"] },
  ],
  processes: [
    {
      key: "number",
      label: "Número do processo",
      also: ["numero", "processo", "cnj", "numero cnj"],
      required: true,
    },
    {
      key: "client",
      label: "Cliente",
      also: ["cpf ou cnpj do cliente", "nome do cliente", "cpf", "cnpj"],
      required: true,
    },
    { key: "matter", label: "Caso", also: ["titulo do caso", "titulo"] },
    { key: "court", label: "Vara", also: ["orgao julgador", "juizo"] },
  ],
  deadlines: [
    { key: "title", label: "Prazo", also: ["titulo", "descricao"], required: true },
    { key: "due", label: "Vencimento", also: ["data", "vence em", "data final"], required: true },
    { key: "process", label: "Número do processo", also: ["processo", "cnj"] },
  ],
  tasks: [
    { key: "title", label: "Tarefa", also: ["titulo", "atividade"], required: true },
    { key: "due", label: "Vencimento", also: ["data", "vence em", "prazo"] },
    { key: "notes", label: "Descrição", also: ["observacoes", "detalhes"] },
    { key: "process", label: "Número do processo", also: ["processo", "cnj"] },
  ],
};

/* ─── API ─── */

export const API_SCOPES = {
  "clients.read": "Ler clientes",
  "matters.read": "Ler casos",
  "processes.read": "Ler processos",
  "documents.read": "Ler a lista de documentos, sem o conteúdo",
  "deadlines.read": "Ler prazos",
  "tasks.read": "Ler tarefas",
} as const;
export type ApiScope = keyof typeof API_SCOPES;

export const API_EVENTS = {
  "client.created": "Cliente cadastrado",
  "client.updated": "Cliente alterado",
  "matter.created": "Caso aberto",
  "matter.updated": "Caso alterado",
  "process.created": "Processo cadastrado",
  "process.updated": "Processo com novidade",
  "deadline.created": "Prazo criado",
  "deadline.confirmed": "Prazo confirmado",
  "deadline.completed": "Prazo concluído",
  "task.created": "Tarefa criada",
  "task.updated": "Tarefa alterada",
  "document.created": "Documento criado",
} as const;
export type ApiEvent = keyof typeof API_EVENTS;

const keysOf = <T extends object>(value: T) =>
  Object.keys(value) as [keyof T & string, ...(keyof T & string)[]];

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2, "Dê um nome à chave.").max(80),
  scopes: z.array(z.enum(keysOf(API_SCOPES))).min(1, "Escolha ao menos uma permissão."),
});
export const createApiWebhookSchema = z.object({
  url: z.url({ protocol: /^https$/, message: "Use um endereço https." }).max(1_000),
  events: z.array(z.enum(keysOf(API_EVENTS))).min(1, "Escolha ao menos um aviso."),
});

/* ─── Marca própria, login corporativo e ambiente dedicado ─── */

const hostname = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    "Informe só o endereço, como painel.empresa.com.br.",
  );

export const brandSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome.").max(60),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Escolha uma cor."),
  /** Imagem pequena em data URI. Vazio tira a logo; ausente mantém. */
  logo: z
    .string()
    .max(280_000, "A logo precisa ter até 200 KB.")
    .regex(/^(|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$/, "Envie PNG, JPG ou WebP.")
    .optional(),
  supportEmail: z.email("E-mail inválido.").or(z.literal("")).default(""),
  domain: hostname.or(z.literal("")).default(""),
});
export type BrandInput = z.infer<typeof brandSchema>;

export const ssoConfigSchema = z.object({
  issuer: z
    .url({ protocol: /^https$/, message: "Cole o endereço do emissor, com https." })
    .max(500),
  clientId: z.string().trim().min(3, "Informe o ID do aplicativo.").max(300),
  /** Vazio mantém o segredo já guardado. */
  clientSecret: z.string().trim().max(2_000).default(""),
  enabled: z.boolean().default(false),
  /** Cria a conta de quem entra pela primeira vez. */
  autoProvision: z.boolean().default(true),
  /** Só o login da empresa vale; o dono da organização mantém a senha. */
  required: z.boolean().default(false),
});
export type SsoConfigInput = z.infer<typeof ssoConfigSchema>;
export const emailDomainSchema = z.object({ domain: hostname });
export const ssoStartSchema = z.object({
  email: z.email("Informe o e-mail da empresa.").toLowerCase(),
});
export const ssoFinishSchema = z.object({
  state: z.string().min(20).max(200),
  code: z.string().min(1).max(4_000),
});

export const environmentSchema = z.object({
  organizationId: z.uuid(),
  url: z.url({ protocol: /^https$/, message: "Use o endereço https da instalação." }).max(300),
  region: z.string().trim().max(80).default(""),
});

/** Cores escuras o bastante para texto branco (WCAG AA, 4,5:1). */
export function readableOnWhite(hex: string): boolean {
  const channel = (at: number) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return 1.05 / (luminance + 0.05) >= 4.5;
}
