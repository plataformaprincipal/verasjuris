import type { AppDatabase, BackofficeFieldRow } from "@verasjuris/database";
import { backofficeAreas, backofficeLists } from "@verasjuris/database";
import {
  PLATFORM_ROLE_KEYS,
  platformRoleHasPermission,
  type PlatformPermissionKey,
  type PlatformRoleKey,
} from "@verasjuris/types";
import type { SectionKey } from "@verasjuris/validation";

/**
 * Ponto de partida das áreas. Depois de criadas, o que vale é o banco: nome, campos,
 * etapas e ordem são editados no Admin e nunca voltam ao que está aqui.
 */
type F = BackofficeFieldRow;
const f = (key: string, label: string, type = "text", required = false): F => ({
  key,
  label,
  type,
  ...(required ? { required } : {}),
});
const pick = (key: string, label: string, ...options: string[]): F => ({
  key,
  label,
  type: "select",
  options,
});
const owner = f("responsavel", "Responsável", "person");
const notes = f("observacoes", "Observações", "longtext");
const title = (label = "Nome") => f("nome", label, "text", true);
type L = [name: string, fields: F[], statusField?: string];

const STAFF: PlatformRoleKey[] = ["ADMIN_OPERACIONAL"];
const SALES: PlatformRoleKey[] = ["ADMIN_OPERACIONAL", "ADMIN_COMERCIAL"];
type Area = {
  key: string;
  section: SectionKey;
  name: string;
  description: string;
  icon: string;
  href?: string;
  roles: PlatformRoleKey[];
  lists: L[];
};

const COMPANY: Area[] = [
  {
    key: "estrategia",
    section: "empresa",
    name: "Planejamento estratégico",
    description: "Objetivos, indicadores, riscos e decisões.",
    icon: "target",
    roles: [],
    lists: [
      [
        "Objetivos",
        [
          title("Objetivo"),
          pick("status", "Situação", "Planejado", "Em andamento", "Alcançado", "Abandonado"),
          f("prazo", "Prazo", "date"),
          owner,
          f("porque", "Por que importa", "longtext"),
        ],
        "status",
      ],
      [
        "Indicadores",
        [
          title("Indicador"),
          f("meta", "Meta", "number"),
          f("atual", "Valor atual", "number"),
          pick("frequencia", "Frequência", "Semanal", "Mensal", "Trimestral"),
          owner,
        ],
      ],
      [
        "Iniciativas",
        [
          title("Iniciativa"),
          pick("status", "Etapa", "Ideia", "Aprovada", "Em andamento", "Concluída"),
          f("objetivo", "Objetivo ligado"),
          f("prazo", "Prazo", "date"),
          owner,
        ],
        "status",
      ],
      [
        "Riscos",
        [
          title("Risco"),
          pick("chance", "Chance", "Baixa", "Média", "Alta"),
          pick("impacto", "Impacto", "Baixo", "Médio", "Alto"),
          f("plano", "O que fazer", "longtext"),
          owner,
        ],
      ],
      [
        "Decisões",
        [title("Decisão"), f("data", "Data", "date"), f("motivo", "Motivo", "longtext"), owner],
      ],
    ],
  },
  {
    key: "marketing",
    section: "empresa",
    name: "Marketing",
    description: "Anúncios, campanhas, conteúdo e contatos.",
    icon: "megaphone",
    roles: SALES,
    lists: [
      [
        "Campanhas",
        [
          title("Campanha"),
          pick("status", "Etapa", "Ideia", "Em produção", "No ar", "Encerrada"),
          pick("canal", "Canal", "Meta", "Google", "TikTok", "LinkedIn", "E-mail", "Orgânico"),
          f("orcamento", "Orçamento", "money"),
          f("inicio", "Início", "date"),
          f("fim", "Fim", "date"),
          owner,
        ],
        "status",
      ],
      [
        "Calendário de conteúdo",
        [
          title("Tema"),
          pick("status", "Etapa", "Pauta", "Produção", "Revisão", "Agendado", "Publicado"),
          pick("formato", "Formato", "Post", "Vídeo", "Story", "Artigo", "E-mail"),
          f("data", "Data de publicação", "date"),
          f("link", "Link", "url"),
          owner,
        ],
        "status",
      ],
      [
        "Contatos interessados",
        [
          title(),
          f("email", "E-mail", "email"),
          f("telefone", "Telefone", "phone"),
          f("origem", "Origem"),
          pick("status", "Situação", "Novo", "Em conversa", "Virou cliente", "Sem interesse"),
          f("autorizou", "Autorizou receber contato", "checkbox"),
          notes,
        ],
        "status",
      ],
      [
        "Links de campanha",
        [title("Uso"), f("link", "Link com UTM", "url"), f("campanha", "Campanha")],
      ],
    ],
  },
  {
    key: "comercial",
    section: "empresa",
    name: "Comercial",
    description: "Funil de vendas, contatos e metas.",
    icon: "trending",
    roles: SALES,
    lists: [
      [
        "Funil de vendas",
        [
          title("Negócio"),
          pick("status", "Etapa", "Novo", "Contato feito", "Proposta", "Ganho", "Perdido"),
          f("contato", "Contato"),
          f("email", "E-mail", "email"),
          f("telefone", "Telefone", "phone"),
          f("valor", "Valor", "money"),
          f("previsao", "Previsão de fechamento", "date"),
          owner,
          notes,
        ],
        "status",
      ],
      [
        "Atividades",
        [
          title("Atividade"),
          pick("tipo", "Tipo", "Ligação", "Reunião", "Mensagem", "Visita"),
          f("data", "Data", "date"),
          f("negocio", "Negócio"),
          f("feita", "Feita", "checkbox"),
          owner,
        ],
      ],
      [
        "Metas",
        [
          title("Meta"),
          f("periodo", "Período"),
          f("alvo", "Valor alvo", "money"),
          f("realizado", "Realizado", "money"),
          owner,
        ],
      ],
    ],
  },
  {
    key: "parcerias",
    section: "empresa",
    name: "Parcerias",
    description: "Empresas e entidades em negociação ou com acordo.",
    icon: "handshake",
    roles: SALES,
    lists: [
      [
        "Negociações",
        [
          title("Parceiro"),
          pick(
            "status",
            "Etapa",
            "Mapeado",
            "Em conversa",
            "Acordo em análise",
            "Fechado",
            "Não deu",
          ),
          f("contato", "Contato"),
          f("email", "E-mail", "email"),
          f("proposta", "O que cada lado oferece", "longtext"),
          owner,
        ],
        "status",
      ],
      [
        "Acordos",
        [
          title("Acordo"),
          f("inicio", "Início", "date"),
          f("fim", "Fim", "date"),
          f("documento", "Documento", "url"),
          notes,
        ],
      ],
    ],
  },
  {
    key: "contabil",
    section: "empresa",
    name: "Contábil",
    description: "Lançamentos, contas, impostos e documentos.",
    icon: "calculator",
    roles: ["ADMIN_FINANCEIRO"],
    lists: [
      [
        "Lançamentos",
        [
          title("Descrição"),
          pick("tipo", "Tipo", "Receita", "Despesa"),
          f("valor", "Valor", "money", true),
          f("data", "Data", "date", true),
          f("categoria", "Categoria"),
          f("documento", "Nota ou comprovante", "url"),
        ],
        "tipo",
      ],
      [
        "Contas a pagar",
        [
          title("Conta"),
          f("fornecedor", "Fornecedor"),
          f("valor", "Valor", "money", true),
          f("vencimento", "Vencimento", "date", true),
          pick("status", "Situação", "Em aberto", "Agendada", "Paga"),
          f("documento", "Boleto ou nota", "url"),
        ],
        "status",
      ],
      [
        "Contas a receber",
        [
          title("Conta"),
          f("cliente", "Cliente"),
          f("valor", "Valor", "money", true),
          f("vencimento", "Vencimento", "date", true),
          pick("status", "Situação", "Em aberto", "Recebida", "Atrasada"),
        ],
        "status",
      ],
      [
        "Obrigações fiscais",
        [
          title("Obrigação"),
          f("competencia", "Competência"),
          f("vencimento", "Vencimento", "date"),
          f("valor", "Valor", "money"),
          pick("status", "Situação", "A fazer", "Entregue ao contador", "Concluída"),
        ],
        "status",
      ],
      [
        "Documentos contábeis",
        [title("Documento"), f("periodo", "Período"), f("link", "Link", "url")],
      ],
    ],
  },
  {
    key: "administrativo",
    section: "empresa",
    name: "Administrativo",
    description: "Contratos, fornecedores, certidões e compras.",
    icon: "briefcase",
    roles: STAFF,
    lists: [
      [
        "Contratos",
        [
          title("Contrato"),
          f("parte", "Com quem"),
          f("valor", "Valor", "money"),
          f("inicio", "Início", "date"),
          f("fim", "Fim", "date"),
          pick("status", "Situação", "Em análise", "Vigente", "A renovar", "Encerrado"),
          f("documento", "Documento", "url"),
        ],
        "status",
      ],
      [
        "Fornecedores",
        [
          title("Fornecedor"),
          f("servico", "O que fornece"),
          f("email", "E-mail", "email"),
          f("telefone", "Telefone", "phone"),
          f("custo", "Custo mensal", "money"),
        ],
      ],
      [
        "Documentos e certidões",
        [title("Documento"), f("validade", "Validade", "date"), f("link", "Link", "url"), owner],
      ],
      [
        "Compras",
        [
          title("Item"),
          f("valor", "Valor", "money"),
          pick("status", "Etapa", "Pedido", "Aprovado", "Comprado", "Recebido"),
          owner,
        ],
        "status",
      ],
      [
        "Patrimônio",
        [title("Bem"), f("valor", "Valor", "money"), f("compra", "Data da compra", "date"), owner],
      ],
    ],
  },
  {
    key: "operacional",
    section: "empresa",
    name: "Operacional",
    description: "Tarefas, processos internos e rotinas.",
    icon: "workflow",
    roles: STAFF,
    lists: [
      [
        "Tarefas",
        [
          title("Tarefa"),
          pick("status", "Etapa", "A fazer", "Fazendo", "Esperando", "Feita"),
          pick("prioridade", "Prioridade", "Baixa", "Normal", "Alta"),
          f("prazo", "Prazo", "date"),
          owner,
          notes,
        ],
        "status",
      ],
      [
        "Processos internos",
        [
          title("Processo"),
          f("passos", "Passo a passo", "longtext"),
          f("link", "Link", "url"),
          owner,
        ],
      ],
      [
        "Rotinas",
        [
          title("Rotina"),
          pick("frequencia", "Frequência", "Diária", "Semanal", "Mensal", "Anual"),
          f("ultima", "Última vez", "date"),
          owner,
        ],
      ],
    ],
  },
  {
    key: "produto",
    section: "empresa",
    name: "Produto",
    description: "O que construir, corrigir e lançar.",
    icon: "rocket",
    roles: STAFF,
    lists: [
      [
        "Roteiro",
        [
          title("Entrega"),
          pick("status", "Etapa", "Ideia", "Planejado", "Em construção", "Em teste", "Lançado"),
          pick("prioridade", "Prioridade", "Baixa", "Normal", "Alta"),
          f("previsao", "Previsão", "date"),
          f("detalhes", "Detalhes", "longtext"),
          owner,
        ],
        "status",
      ],
      [
        "Ideias e pedidos",
        [title("Ideia"), f("quem", "Quem pediu"), f("votos", "Pedidos iguais", "number"), notes],
      ],
      [
        "Defeitos",
        [
          title("Defeito"),
          pick("status", "Situação", "Novo", "Confirmado", "Corrigindo", "Corrigido"),
          pick("gravidade", "Gravidade", "Baixa", "Média", "Alta"),
          f("como", "Como acontece", "longtext"),
          f("link", "Link", "url"),
          owner,
        ],
        "status",
      ],
      [
        "Versões",
        [title("Versão"), f("data", "Data", "date"), f("mudancas", "O que mudou", "longtext")],
      ],
    ],
  },
  {
    key: "design",
    section: "empresa",
    name: "Design",
    description: "Pedidos de arte, peças prontas e marca.",
    icon: "palette",
    roles: SALES,
    lists: [
      [
        "Pedidos de arte",
        [
          title("Pedido"),
          pick("status", "Etapa", "Pedido", "Criando", "Revisão", "Aprovado"),
          pick("formato", "Formato", "Post", "Story", "Banner", "Apresentação", "Tela", "Outro"),
          f("prazo", "Prazo", "date"),
          f("briefing", "O que precisa ter", "longtext"),
          f("link", "Arquivo", "url"),
          owner,
        ],
        "status",
      ],
      ["Peças prontas", [title("Peça"), f("uso", "Onde é usada"), f("link", "Arquivo", "url")]],
      ["Marca", [title("Item"), f("regra", "Como usar", "longtext"), f("link", "Arquivo", "url")]],
    ],
  },
  {
    key: "ti",
    section: "empresa",
    name: "TI",
    description: "Chamados, incidentes e sistemas em uso. Não guarde senhas aqui.",
    icon: "server",
    roles: STAFF,
    lists: [
      [
        "Chamados",
        [
          title("Chamado"),
          pick("status", "Situação", "Aberto", "Em atendimento", "Esperando", "Resolvido"),
          pick("prioridade", "Prioridade", "Baixa", "Normal", "Alta"),
          f("detalhes", "Detalhes", "longtext"),
          owner,
        ],
        "status",
      ],
      [
        "Incidentes",
        [
          title("Incidente"),
          f("inicio", "Data", "date"),
          pick("status", "Situação", "Aberto", "Contornado", "Resolvido"),
          f("causa", "Causa", "longtext"),
          f("acao", "O que mudou depois", "longtext"),
        ],
        "status",
      ],
      [
        "Sistemas e acessos",
        [
          title("Sistema"),
          f("uso", "Para que serve"),
          f("link", "Endereço", "url"),
          f("quem", "Quem tem acesso", "longtext"),
          f("custo", "Custo mensal", "money"),
          f("renovacao", "Renovação", "date"),
        ],
      ],
    ],
  },
];

const withPermission = (permission: PlatformPermissionKey) =>
  PLATFORM_ROLE_KEYS.filter(
    (role) => role !== "SUPER_ADMIN" && platformRoleHasPermission(role, permission),
  );
const screen = (
  section: SectionKey,
  key: string,
  name: string,
  icon: string,
  permission: PlatformPermissionKey,
  description = "",
): Area => ({
  key,
  section,
  name,
  icon,
  description,
  href: `/admin/${key}`,
  roles: withPermission(permission),
  lists: [],
});

const MODULES: Area[] = [
  screen("plataforma", "ia", "Inteligência artificial", "sparkles", "platform.ai.admin"),
  screen("plataforma", "estrategia", "Strategic Intelligence", "target", "platform.ai.admin"),
  screen("plataforma", "extrajudicial", "Extrajudicial", "signature", "platform.support.read"),
  screen("plataforma", "marketplace", "Marketplace", "store", "platform.marketplace.moderate"),
  screen("plataforma", "estudos", "Estudos à venda", "rocket", "platform.commercial.read"),
  screen("plataforma", "social", "Rede social", "activity", "platform.social.moderate"),
  screen("plataforma", "suporte", "Suporte", "headphones", "platform.support.read"),
  screen("plataforma", "servicos", "Serviços", "checks", "platform.support.read"),
  screen(
    "plataforma",
    "integracoes",
    "Integrações do produto",
    "plug",
    "platform.integrations.read",
  ),
  screen("dinheiro", "financeiro", "Financeiro", "card", "platform.finance.read"),
  screen("dinheiro", "planos", "Planos e preços", "tags", "platform.finance.read"),
  screen("dinheiro", "propostas", "Propostas", "signature", "platform.finance.read"),
  screen("dinheiro", "repasses", "Repasses", "banknote", "platform.finance.read"),
  screen("pessoas", "usuarios", "Usuários", "users", "platform.users.read"),
  screen("pessoas", "organizacoes", "Organizações", "building", "platform.orgs.read"),
  screen("pessoas", "ambientes", "Ambientes", "workflow", "platform.backoffice.manage"),
  screen("pessoas", "equipe", "Equipe", "team", "platform.staff.manage"),
  screen("pessoas", "parceiros", "Parceiros", "handshake", "platform.marketplace.moderate"),
  screen("pessoas", "empresas", "Grandes clientes", "briefcase", "platform.orgs.read"),
  screen("sistema", "site", "Site e empresa", "globe", "platform.backoffice.manage"),
  screen("sistema", "politicas", "Políticas e termos", "scroll", "platform.security.admin"),
  screen("sistema", "seguranca", "Segurança", "shield", "platform.audit.read"),
];

const seeded = new WeakSet<AppDatabase>();

/** Cria o que ainda não existe. Uma área já criada nunca é refeita nem recebe listas de volta. */
export async function ensureAreas(db: AppDatabase): Promise<void> {
  if (seeded.has(db)) return;
  const all = [...COMPANY, ...MODULES];
  await db.transaction(async (tx) => {
    const created = await tx
      .insert(backofficeAreas)
      .values(
        all.map(({ lists: _lists, ...area }, position) => ({ ...area, position, builtIn: true })),
      )
      .onConflictDoNothing()
      .returning({ key: backofficeAreas.key });
    const fresh = new Set(created.map((row) => row.key));
    const lists = all
      .filter((area) => fresh.has(area.key))
      .flatMap((area) =>
        area.lists.map(([name, fields, statusField], position) => ({
          areaKey: area.key,
          name,
          fields,
          statusField: statusField ?? null,
          position,
        })),
      );
    if (lists.length) await tx.insert(backofficeLists).values(lists);
  });
  seeded.add(db);
}
