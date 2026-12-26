/** Modelos de espaço por tipo de ambiente. Depois de criados, a organização muda o que quiser. */
import type { BackofficeFieldRow } from "@verasjuris/database";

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
const title = (label = "Nome") => f("nome", label, "text", true);
const owner = f("responsavel", "Responsável", "person");
const notes = f("observacoes", "Observações", "longtext");
const due = f("prazo", "Prazo", "date");
const status = (...options: string[]) => pick("situacao", "Situação", ...options);
const link = f("link", "Link", "url");
const S = "situacao";

export type SpaceTemplate = {
  key: string;
  name: string;
  description: string;
  icon: string;
  personas: string[];
  lists: Array<[name: string, fields: F[], statusField?: string]>;
};

export const SPACE_TEMPLATES: SpaceTemplate[] = [
  {
    key: "horas",
    name: "Horas e honorários",
    description: "Lançamento de horas, tabelas de valor e metas da equipe.",
    icon: "calculator",
    personas: ["law_firm", "lawyer", "partner_legal"],
    lists: [
      [
        "Horas trabalhadas",
        [
          title("Atividade"),
          f("data", "Data", "date", true),
          f("pessoa", "Quem fez", "person"),
          f("cliente", "Cliente"),
          f("caso", "Caso ou processo"),
          f("horas", "Horas", "number", true),
          f("valor_hora", "Valor da hora", "money"),
          status("Lançada", "Aprovada", "Cobrada", "Não cobrar"),
          notes,
        ],
        S,
      ],
      [
        "Honorários combinados",
        [
          title("Cliente"),
          pick("tipo", "Tipo", "Fixo", "Por hora", "Êxito", "Mensal", "Misto"),
          f("valor", "Valor", "money"),
          f("exito", "Percentual de êxito", "number"),
          f("inicio", "Início", "date"),
          status("Em negociação", "Vigente", "Encerrado"),
          notes,
        ],
        S,
      ],
      [
        "Metas",
        [
          title("Meta"),
          owner,
          f("alvo", "Alvo", "number"),
          f("feito", "Realizado", "number"),
          due,
          status("Em andamento", "Alcançada", "Não alcançada"),
        ],
        S,
      ],
    ],
  },
  {
    key: "gestao-escritorio",
    name: "Gestão do escritório",
    description: "Conflito de interesses, centros de custo e fornecedores.",
    icon: "briefcase",
    personas: ["law_firm"],
    lists: [
      [
        "Conflito de interesses",
        [
          title("Pessoa ou empresa consultada"),
          f("documento", "CPF ou CNPJ"),
          f("parte_contraria", "Parte contrária"),
          f("data", "Data da consulta", "date"),
          owner,
          status("Em análise", "Sem conflito", "Com conflito", "Aceito com ciência"),
          f("fundamento", "Fundamento", "longtext"),
        ],
        S,
      ],
      [
        "Centros de custo",
        [
          title("Centro de custo"),
          owner,
          f("orcamento", "Orçamento mensal", "money"),
          f("gasto", "Gasto no mês", "money"),
          notes,
        ],
      ],
      [
        "Fornecedores e correspondentes",
        [
          title(),
          pick(
            "tipo",
            "Tipo",
            "Correspondente",
            "Perito",
            "Contador",
            "Tradutor",
            "Sistema",
            "Outro",
          ),
          f("email", "E-mail", "email"),
          f("telefone", "Telefone", "phone"),
          f("valor", "Valor combinado", "money"),
          status("Ativo", "Em avaliação", "Encerrado"),
          notes,
        ],
        S,
      ],
    ],
  },
  {
    key: "contencioso",
    name: "Contencioso",
    description: "Ações da empresa, valores em risco e provisões.",
    icon: "shield",
    personas: ["corporate_legal"],
    lists: [
      [
        "Processos da empresa",
        [
          title("Ação"),
          f("numero", "Número do processo"),
          pick(
            "area",
            "Área",
            "Cível",
            "Trabalhista",
            "Tributário",
            "Consumidor",
            "Administrativo",
            "Criminal",
          ),
          pick("polo", "Polo", "Autora", "Ré", "Interessada"),
          f("escritorio", "Escritório externo"),
          f("valor_causa", "Valor da causa", "money"),
          pick("risco", "Risco de perda", "Provável", "Possível", "Remoto"),
          f("provisao", "Provisão", "money"),
          owner,
          status("Em andamento", "Sentença", "Recurso", "Execução", "Encerrado"),
          notes,
        ],
        S,
      ],
      [
        "Contingências",
        [
          title("Contingência"),
          pick("risco", "Risco", "Provável", "Possível", "Remoto"),
          f("valor", "Valor estimado", "money"),
          f("provisionado", "Valor provisionado", "money"),
          f("revisao", "Próxima revisão", "date"),
          owner,
          notes,
        ],
        "risco",
      ],
    ],
  },
  {
    key: "consultivo",
    name: "Consultivo e solicitações",
    description: "Pedidos das áreas da empresa e pareceres.",
    icon: "workflow",
    personas: ["corporate_legal"],
    lists: [
      [
        "Solicitações internas",
        [
          title("Pedido"),
          f("area", "Área que pediu"),
          f("solicitante", "Solicitante"),
          pick("tipo", "Tipo", "Contrato", "Parecer", "Consulta", "Notificação", "Outro"),
          pick("prioridade", "Prioridade", "Baixa", "Normal", "Alta", "Urgente"),
          due,
          owner,
          status("Recebida", "Em análise", "Esperando a área", "Concluída"),
          f("detalhe", "Detalhe", "longtext"),
        ],
        S,
      ],
      [
        "Pareceres",
        [
          title("Assunto"),
          f("data", "Data", "date"),
          owner,
          status("Rascunho", "Em revisão", "Aprovado"),
          f("conclusao", "Conclusão", "longtext"),
          link,
        ],
        S,
      ],
    ],
  },
  {
    key: "societario",
    name: "Societário",
    description: "Empresas do grupo, atos e procurações.",
    icon: "briefcase",
    personas: ["corporate_legal"],
    lists: [
      [
        "Empresas do grupo",
        [
          title("Empresa"),
          f("cnpj", "CNPJ"),
          f("tipo", "Tipo societário"),
          f("capital", "Capital social", "money"),
          f("socios", "Sócios e participação", "longtext"),
          status("Ativa", "Em abertura", "Em encerramento", "Encerrada"),
        ],
        S,
      ],
      [
        "Atos e assembleias",
        [
          title("Ato"),
          f("data", "Data", "date"),
          f("registro", "Registro na junta"),
          owner,
          status("Preparar", "Assinado", "Registrado"),
          link,
        ],
        S,
      ],
      [
        "Procurações",
        [
          title("Outorgado"),
          f("poderes", "Poderes", "longtext"),
          f("validade", "Validade", "date"),
          status("Vigente", "Vencida", "Revogada"),
        ],
        S,
      ],
    ],
  },
  {
    key: "compliance",
    name: "Compliance e riscos",
    description: "Riscos, controles, obrigações, políticas e LGPD.",
    icon: "shield",
    personas: ["corporate_legal", "client_pj"],
    lists: [
      [
        "Riscos",
        [
          title("Risco"),
          pick("probabilidade", "Probabilidade", "Baixa", "Média", "Alta"),
          pick("impacto", "Impacto", "Baixo", "Médio", "Alto"),
          f("controle", "Controle", "longtext"),
          owner,
          f("revisao", "Próxima revisão", "date"),
          status("Aberto", "Em tratamento", "Aceito", "Encerrado"),
        ],
        S,
      ],
      [
        "Obrigações",
        [
          title("Obrigação"),
          f("orgao", "Órgão"),
          due,
          owner,
          pick("frequencia", "Frequência", "Única", "Mensal", "Trimestral", "Anual"),
          status("A fazer", "Em andamento", "Cumprida"),
        ],
        S,
      ],
      [
        "Políticas internas",
        [
          title("Política"),
          f("versao", "Versão"),
          f("revisao", "Revisar em", "date"),
          status("Rascunho", "Aprovada", "Publicada"),
          link,
        ],
        S,
      ],
      [
        "Proteção de dados",
        [
          title("Tratamento, pedido ou incidente"),
          pick("tipo", "Tipo", "Tratamento", "Pedido do titular", "Incidente"),
          f("base", "Base legal"),
          due,
          owner,
          status("Aberto", "Em análise", "Respondido", "Encerrado"),
          notes,
        ],
        S,
      ],
    ],
  },
  {
    key: "fornecedores",
    name: "Fornecedores jurídicos",
    description: "Escritórios externos, custos e desempenho.",
    icon: "handshake",
    personas: ["corporate_legal"],
    lists: [
      [
        "Escritórios externos",
        [
          title("Escritório"),
          f("area", "Área de atuação"),
          f("contato", "Contato"),
          f("email", "E-mail", "email"),
          f("valor", "Valor mensal", "money"),
          pick("nota", "Desempenho", "Ótimo", "Bom", "Regular", "Ruim"),
          status("Ativo", "Em avaliação", "Encerrado"),
          notes,
        ],
        S,
      ],
      [
        "Custos jurídicos",
        [
          title("Despesa"),
          f("data", "Data", "date"),
          f("valor", "Valor", "money"),
          pick("tipo", "Tipo", "Honorários", "Custas", "Perícia", "Viagem", "Outro"),
          status("Prevista", "Aprovada", "Paga"),
        ],
        S,
      ],
    ],
  },
  {
    key: "faculdade",
    name: "Faculdade",
    description: "Matérias, provas e trabalhos.",
    icon: "calendar",
    personas: ["student"],
    lists: [
      [
        "Matérias",
        [
          title("Matéria"),
          f("professor", "Professor"),
          f("horario", "Dia e horário"),
          f("nota", "Média", "number"),
          f("faltas", "Faltas", "number"),
          status("Cursando", "Aprovada", "Reprovada"),
        ],
        S,
      ],
      [
        "Provas e trabalhos",
        [
          title(),
          f("materia", "Matéria"),
          f("data", "Data", "date"),
          f("nota", "Nota", "number"),
          status("A fazer", "Em andamento", "Entregue"),
          notes,
        ],
        S,
      ],
    ],
  },
  {
    key: "estudos",
    name: "Estudos",
    description: "Fichamentos, resumos, simulados e jurisprudência.",
    icon: "target",
    personas: ["student"],
    lists: [
      [
        "Fichamentos e resumos",
        [
          title("Tema"),
          f("materia", "Matéria"),
          f("fonte", "Livro ou artigo"),
          f("resumo", "Resumo", "longtext"),
          status("Ler", "Lendo", "Resumido", "Revisado"),
          link,
        ],
        S,
      ],
      [
        "Simulados",
        [
          title("Simulado"),
          pick("prova", "Prova", "OAB 1ª fase", "OAB 2ª fase", "Concurso", "Faculdade"),
          f("data", "Data", "date"),
          f("questoes", "Questões", "number"),
          f("acertos", "Acertos", "number"),
          f("erros", "O que revisar", "longtext"),
        ],
      ],
      [
        "Jurisprudência estudada",
        [
          title("Tese"),
          f("tribunal", "Tribunal"),
          f("numero", "Número"),
          f("resumo", "O que decidiu", "longtext"),
          link,
        ],
      ],
      [
        "Metas de estudo",
        [
          title("Meta"),
          due,
          f("horas", "Horas planejadas", "number"),
          f("feitas", "Horas feitas", "number"),
          status("Em andamento", "Cumprida"),
        ],
        S,
      ],
    ],
  },
  {
    key: "tcc",
    name: "TCC e pesquisa",
    description: "Capítulos, referências e orientação.",
    icon: "folder",
    personas: ["student", "teacher"],
    lists: [
      [
        "Capítulos",
        [
          title("Capítulo"),
          due,
          status("Ideia", "Escrevendo", "Com o orientador", "Pronto"),
          notes,
          link,
        ],
        S,
      ],
      [
        "Referências",
        [
          title("Obra"),
          f("autor", "Autor"),
          f("ano", "Ano"),
          f("uso", "Onde usar", "longtext"),
          link,
        ],
      ],
    ],
  },
  {
    key: "ensino",
    name: "Turmas e aulas",
    description: "Turmas, alunos, aulas e materiais.",
    icon: "users",
    personas: ["teacher", "institution"],
    lists: [
      [
        "Turmas",
        [
          title("Turma"),
          f("materia", "Matéria"),
          f("periodo", "Período"),
          f("horario", "Dia e horário"),
          f("alunos", "Quantidade de alunos", "number"),
          status("Planejada", "Em curso", "Encerrada"),
        ],
        S,
      ],
      [
        "Alunos",
        [
          title(),
          f("turma", "Turma"),
          f("email", "E-mail", "email"),
          f("media", "Média", "number"),
          f("faltas", "Faltas", "number"),
          notes,
        ],
      ],
      [
        "Plano de aulas",
        [
          title("Tema"),
          f("turma", "Turma"),
          f("data", "Data", "date"),
          f("roteiro", "Roteiro", "longtext"),
          link,
          status("Preparar", "Pronta", "Dada"),
        ],
        S,
      ],
    ],
  },
  {
    key: "avaliacoes",
    name: "Questões e avaliações",
    description: "Banco de questões, provas e correções.",
    icon: "target",
    personas: ["teacher", "institution"],
    lists: [
      [
        "Banco de questões",
        [
          title("Enunciado"),
          f("materia", "Matéria"),
          f("alternativas", "Alternativas", "longtext"),
          f("gabarito", "Gabarito"),
          f("comentario", "Comentário", "longtext"),
          pick("dificuldade", "Dificuldade", "Fácil", "Média", "Difícil"),
        ],
        "dificuldade",
      ],
      [
        "Avaliações",
        [
          title("Avaliação"),
          f("turma", "Turma"),
          f("data", "Data", "date"),
          f("peso", "Peso", "number"),
          status("Preparar", "Aplicada", "Corrigida"),
          link,
        ],
        S,
      ],
    ],
  },
  {
    key: "pesquisa-academica",
    name: "Projetos e publicações",
    description: "Pesquisa, orientações e artigos.",
    icon: "rocket",
    personas: ["teacher", "institution"],
    lists: [
      [
        "Projetos de pesquisa",
        [
          title("Projeto"),
          owner,
          f("inicio", "Início", "date"),
          due,
          f("financiamento", "Financiamento", "money"),
          status("Proposta", "Em andamento", "Concluído"),
          notes,
        ],
        S,
      ],
      [
        "Orientações",
        [
          title("Orientando"),
          f("tema", "Tema"),
          f("proxima", "Próximo encontro", "date"),
          status("Em andamento", "Qualificado", "Concluído"),
        ],
        S,
      ],
      [
        "Publicações",
        [
          title("Título"),
          f("veiculo", "Revista ou editora"),
          f("data", "Data", "date"),
          status("Escrevendo", "Enviada", "Aceita", "Publicada"),
          link,
        ],
        S,
      ],
    ],
  },
  {
    key: "instituicao",
    name: "Gestão acadêmica",
    description: "Cursos, professores, convênios e núcleo de prática.",
    icon: "server",
    personas: ["institution"],
    lists: [
      [
        "Cursos",
        [title("Curso"), f("coordenador", "Coordenador"), f("vagas", "Vagas", "number"), notes],
      ],
      [
        "Professores",
        [
          title(),
          f("titulacao", "Titulação"),
          f("email", "E-mail", "email"),
          f("carga", "Carga horária", "number"),
        ],
      ],
      [
        "Núcleo de prática jurídica",
        [
          title("Atendimento"),
          f("aluno", "Aluno"),
          f("supervisor", "Advogado supervisor"),
          f("data", "Data", "date"),
          status("Triagem", "Em atendimento", "Encerrado"),
          notes,
        ],
        S,
      ],
      [
        "Convênios e estágios",
        [
          title("Empresa ou escritório"),
          f("contato", "Contato"),
          f("validade", "Validade", "date"),
          f("vagas", "Vagas", "number"),
          status("Em negociação", "Vigente", "Encerrado"),
        ],
        S,
      ],
    ],
  },
  {
    key: "servicos",
    name: "Serviços e entregas",
    description: "Orçamentos, trabalhos e recebimentos.",
    icon: "workflow",
    personas: ["partner_service"],
    lists: [
      [
        "Trabalhos",
        [
          title("Trabalho"),
          f("cliente", "Cliente"),
          f("valor", "Valor", "money"),
          due,
          status("Orçamento", "Aprovado", "Em andamento", "Entregue", "Recebido"),
          notes,
          link,
        ],
        S,
      ],
      [
        "Disponibilidade",
        [
          title("Período"),
          f("inicio", "De", "date"),
          f("fim", "Até", "date"),
          status("Livre", "Ocupado"),
        ],
        S,
      ],
    ],
  },
  {
    key: "minha-vida",
    name: "Meus processos e benefícios",
    description: "O que você acompanha, provas e despesas.",
    icon: "heart",
    personas: ["client_pf"],
    lists: [
      [
        "O que acompanho",
        [
          title("Processo, pedido ou benefício"),
          f("numero", "Número ou protocolo"),
          f("orgao", "Tribunal ou órgão"),
          f("proximo", "Próxima data", "date"),
          status("Em andamento", "Esperando resposta", "Resolvido"),
          notes,
          link,
        ],
        S,
      ],
      [
        "Provas e despesas",
        [
          title("O que é"),
          f("data", "Data", "date"),
          f("valor", "Valor", "money"),
          f("onde", "Onde está guardado"),
          notes,
        ],
      ],
    ],
  },
  {
    key: "empresa",
    name: "Rotina da empresa",
    description: "Contratos, documentos a vencer e pedidos ao jurídico.",
    icon: "briefcase",
    personas: ["client_pj"],
    lists: [
      [
        "Documentos e licenças",
        [
          title("Documento"),
          f("orgao", "Órgão"),
          f("validade", "Validade", "date"),
          owner,
          status("Em dia", "Renovar", "Vencido"),
          link,
        ],
        S,
      ],
      [
        "Pedidos ao jurídico",
        [
          title("Pedido"),
          due,
          owner,
          status("Aberto", "Em andamento", "Concluído"),
          f("detalhe", "Detalhe", "longtext"),
        ],
        S,
      ],
    ],
  },
];
