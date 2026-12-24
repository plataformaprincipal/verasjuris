/**
 * Especialistas de IA vendidos por módulo. Cada um é um modo do Juris One com método, ferramentas e
 * créditos próprios. O método completo fica só no servidor.
 */
export type AiModule = {
  sku: string;
  name: string;
  priceReais: number;
  /** Créditos mensais inclusos, no mesmo valor do pacote avulso (R$ 0,20 cada). */
  credits: number;
  group: "Pesquisa" | "Escrita" | "Cálculos e prazos" | "Processos" | "Atendimento" | "Gestão";
  text: string;
  points: [string, string, string];
  ideas: [string, string];
  /** Liga a pesquisa na internet ao abrir. */
  web?: boolean;
  /** Tela da plataforma que trabalha junto. */
  link?: [href: string, label: string];
};

const make = (
  sku: string,
  name: string,
  priceReais: number,
  group: AiModule["group"],
  text: string,
  points: AiModule["points"],
  ideas: AiModule["ideas"],
  extra: Pick<AiModule, "web" | "link"> = {},
): AiModule => ({
  sku,
  name,
  priceReais,
  credits: Math.round((priceReais * 5) / 50) * 50,
  group,
  text,
  points,
  ideas,
  ...extra,
});

export const AI_MODULES: AiModule[] = [
  make(
    "AI_ASSISTENTE",
    "Veras Assistente",
    29.9,
    "Atendimento",
    "Organiza o seu dia: prazos, agenda, tarefas e mensagens.",
    [
      "Resumo do dia com prioridades",
      "Tarefas e compromissos prontos para confirmar",
      "E-mails e mensagens no seu tom",
    ],
    [
      "Monte o meu dia: prazos, agenda e tarefas",
      "Escreva um e-mail pedindo documentos ao cliente",
    ],
    { link: ["/app/agenda", "Agenda"] },
  ),
  make(
    "AI_PESQUISA",
    "Veras Pesquisa",
    59.9,
    "Pesquisa",
    "Pesquisa jurídica com a fonte de cada afirmação.",
    [
      "Lei, doutrina aberta e notícias oficiais",
      "Separa o que é certo do que falta conferir",
      "Relatório em Word ou PDF",
    ],
    [
      "Pesquise a regra atual sobre distrato de imóvel na planta",
      "Quais projetos de lei tratam de inteligência artificial?",
    ],
    { web: true, link: ["/app/consultas", "Consultas oficiais"] },
  ),
  make(
    "AI_JURISPRUDENCIA",
    "Veras Jurisprudência",
    59.9,
    "Pesquisa",
    "Procura decisões nos sites dos tribunais e monta o quadro de teses.",
    [
      "Só cita decisão com link",
      "Quadro com teses a favor e contra",
      "Confere o processo no Datajud, do CNJ",
    ],
    [
      "Decisões do STJ sobre dano moral por voo atrasado",
      "Teses a favor e contra revisão de juros abusivos",
    ],
    { web: true },
  ),
  make(
    "AI_PROCESSO",
    "Veras Processo",
    99.9,
    "Processos",
    "Lê o processo e explica em que pé está.",
    [
      "Andamentos direto do Datajud, do CNJ",
      "Linha do tempo e próximos passos",
      "Resumo para o cliente em linguagem simples",
    ],
    [
      "Explique o andamento do processo número:",
      "Resuma os autos que vou anexar em linha do tempo",
    ],
    { link: ["/app/casos", "Casos"] },
  ),
  make(
    "AI_PROVAS",
    "Veras Provas",
    79.9,
    "Processos",
    "Liga cada fato alegado à prova que existe.",
    [
      "Matriz de fatos e provas em planilha",
      "Aponta contradições e o que falta",
      "Perguntas para testemunha e perito",
    ],
    [
      "Monte a matriz de provas com os documentos anexados",
      "Prepare perguntas para a testemunha da outra parte",
    ],
    { link: ["/app/documentos", "Documentos"] },
  ),
  make(
    "AI_PECAS",
    "Veras Peças",
    99.9,
    "Escrita",
    "Escreve a peça completa, em Word, a partir dos fatos.",
    [
      "Petições, recursos e contestações",
      "Pergunta o que falta antes de escrever",
      "Marca o que precisa ser conferido",
    ],
    ["Escreva uma petição inicial de cobrança", "Faça a contestação da inicial que vou anexar"],
    { link: ["/app/peticionar", "Peticionar"] },
  ),
  make(
    "AI_REVISAO",
    "Veras Revisão",
    69.9,
    "Escrita",
    "Revisa peças e contratos antes de você assinar.",
    [
      "Erros, lacunas e contradições por gravidade",
      "Citações que precisam ser conferidas",
      "Versão corrigida em Word",
    ],
    ["Revise a petição que vou anexar", "O que a outra parte vai atacar neste texto?"],
  ),
  make(
    "AI_CONTRATOS",
    "Veras Contratos",
    89.9,
    "Escrita",
    "Escreve, compara e analisa contratos.",
    [
      "Riscos por cláusula, com sugestão de texto",
      "Compara duas versões",
      "Lista de vencimentos e multas",
    ],
    [
      "Analise os riscos do contrato que vou anexar",
      "Escreva um contrato de prestação de serviços",
    ],
    { link: ["/app/contratos", "Contratos"] },
  ),
  make(
    "AI_CALCULOS",
    "Veras Cálculos",
    79.9,
    "Cálculos e prazos",
    "Corrige valores com os índices do Banco Central.",
    ["IPCA, INPC, IGP-M e Selic", "Juros, multa e honorários", "Memória de cálculo em Excel"],
    [
      "Corrija R$ 10.000 pelo IPCA de 01/2024 a 11/2026, com juros de 1% ao mês",
      "Monte a memória de cálculo de uma dívida de aluguel",
    ],
  ),
  make(
    "AI_PRAZOS",
    "Veras Prazos",
    49.9,
    "Cálculos e prazos",
    "Conta prazos e deixa o registro pronto para confirmar.",
    [
      "Dias úteis, feriados nacionais e recesso",
      "Lê intimações do DJEN",
      "Mostra como contou, para você conferir",
    ],
    [
      "Fui intimado hoje, 15 dias úteis. Quando vence?",
      "Quais intimações novas precisam de prazo?",
    ],
    { link: ["/app/prazos", "Prazos"] },
  ),
  make(
    "AI_ATENDIMENTO",
    "Veras Atendimento",
    39.9,
    "Atendimento",
    "Prepara a triagem e as respostas aos clientes.",
    [
      "Roteiro de perguntas por assunto",
      "Respostas prontas para enviar",
      "Cadastro do cliente para confirmar",
    ],
    ["Quem está esperando retorno no funil?", "Monte as perguntas de triagem para um divórcio"],
    { link: ["/app/crm", "Clientes"] },
  ),
  make(
    "AI_VOZ",
    "Veras Voz",
    49.9,
    "Atendimento",
    "Transforma reunião e audiência em ata.",
    [
      "Grava até uma hora ou recebe o áudio",
      "Ata com decisões e tarefas",
      "Lê as respostas em voz alta",
    ],
    ["Faça a ata da gravação acima", "Liste as tarefas combinadas na reunião"],
  ),
  make(
    "AI_BENEFICIOS",
    "Veras Benefícios",
    99.9,
    "Processos",
    "Analisa CNIS e prepara o pedido ao INSS.",
    [
      "Vínculos, lacunas e pendências do CNIS",
      "Regras de aposentadoria e documentos",
      "Pedido e recurso em Word",
    ],
    ["Analise o CNIS que vou anexar", "Escreva o recurso contra o indeferimento do benefício"],
    { web: true, link: ["/app/assistido/inss", "Pedidos ao INSS"] },
  ),
  make(
    "AI_ADMINISTRATIVO",
    "Veras Administrativo",
    99.9,
    "Processos",
    "Defesas, recursos e licitações.",
    [
      "Editais e contratos do PNCP",
      "Defesa de multa e auto de infração",
      "Prazos e requisitos do órgão",
    ],
    ["Procure licitações abertas na Paraíba", "Escreva a defesa do auto de infração anexado"],
    { web: true },
  ),
  make(
    "AI_CARTORIOS",
    "Veras Cartórios",
    69.9,
    "Processos",
    "Inventário, registro, protesto e outros atos em cartório.",
    ["Lê matrícula e certidões", "Lista de documentos e etapas", "Minutas e requerimentos em Word"],
    ["O que preciso para um inventário em cartório?", "Analise a matrícula que vou anexar"],
    { web: true, link: ["/app/extrajudicial", "Extrajudicial"] },
  ),
  make(
    "AI_COMPLIANCE",
    "Veras Compliance",
    119.9,
    "Gestão",
    "LGPD, políticas internas e controles.",
    [
      "Mapa de dados e de riscos",
      "Políticas prontas para adaptar",
      "Plano de ação com responsáveis",
    ],
    ["Monte um plano de adequação à LGPD para um escritório", "Escreva uma política de uso de IA"],
    { web: true, link: ["/app/control/compliance", "Compliance"] },
  ),
  make(
    "AI_RISCO",
    "Veras Risco",
    99.9,
    "Gestão",
    "Mede o risco do caso ou do negócio e explica o porquê.",
    [
      "Provável, possível ou remoto, com motivo",
      "Cenários com valores",
      "Estatística real do Datajud quando houver",
    ],
    ["Avalie o risco do caso que vou descrever", "Compare fazer acordo agora ou seguir com a ação"],
  ),
  make(
    "AI_VISION",
    "Veras Vision",
    49.9,
    "Escrita",
    "Lê fotos, manuscritos e documentos digitalizados.",
    [
      "Texto e tabelas viram Word ou Excel",
      "Descreve fotos do caso sem supor",
      "Marca o que está ilegível",
    ],
    ["Transcreva o documento da foto", "Transforme a tabela da imagem em planilha"],
  ),
  make(
    "AI_TRADUCAO",
    "Veras Tradução",
    39.9,
    "Escrita",
    "Traduz textos jurídicos mantendo o sentido técnico.",
    ["Português, inglês, espanhol e outros", "Glossário dos termos", "Arquivo traduzido em Word"],
    [
      "Traduza para o inglês o contrato que vou anexar",
      "Explique este contrato em espanhol, em português simples",
    ],
  ),
  make(
    "AI_ESTUDOS",
    "Veras Estudos",
    39.9,
    "Pesquisa",
    "Tutor de Direito com simulados que você responde na tela.",
    ["Explicação no seu nível", "Simulado com correção na hora", "Plano de estudos"],
    [
      "Faça um simulado de Direito Civil com 5 questões",
      "Explique controle de constitucionalidade com exemplos",
    ],
  ),
  make(
    "AI_DUE_DILIGENCE",
    "Veras Due Diligence",
    149.9,
    "Gestão",
    "Levanta riscos de uma empresa ou imóvel em bases oficiais.",
    [
      "CNPJ, IBAMA, contratos públicos e diários",
      "Lista do que falta pedir",
      "Relatório com achados e gravidade",
    ],
    ["Faça o levantamento do CNPJ:", "Monte a lista de documentos para comprar uma empresa"],
    { web: true },
  ),
  make(
    "AI_JURIMETRIA",
    "Veras Jurimetria",
    149.9,
    "Pesquisa",
    "Estatística de processos com dados do CNJ.",
    [
      "Quantidade, resultado e duração por assunto",
      "Compara tribunais e varas",
      "Gráficos e o tamanho da amostra",
    ],
    ["Como o TJPB julga ações de dano moral?", "Quanto tempo leva uma ação de alimentos no TJPB?"],
  ),
  make(
    "AI_BI",
    "Veras BI",
    149.9,
    "Gestão",
    "Mostra os números do escritório em gráficos.",
    [
      "Casos, prazos, financeiro e contratos",
      "Gráficos e planilha para reunião",
      "O que mudou e onde agir",
    ],
    ["Como está o escritório neste mês?", "Monte uma apresentação com os números do escritório"],
    { link: ["/app/control/analytics", "Indicadores"] },
  ),
  make(
    "AI_AGENT",
    "Veras Agent",
    249.9,
    "Gestão",
    "Faz tarefas longas, em várias etapas, e pede o seu sim.",
    [
      "Junta as ferramentas dos outros especialistas",
      "Até 30 rotinas agendadas",
      "Nada é enviado, pago ou apagado sem você",
    ],
    [
      "Revise meus casos e proponha as próximas tarefas",
      "Toda segunda, prepare o resumo da semana",
    ],
    { web: true, link: ["/app/juris-one/work", "Agente e rotinas"] },
  ),
];

export const findAiModule = (sku: string) => AI_MODULES.find((item) => item.sku === sku);
/** Direito que libera o especialista. */
export const moduleFeature = (sku: string) => `module.${sku}`;
