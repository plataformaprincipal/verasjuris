/**
 * Áreas do direito e casos mais comuns, em linguagem de quem procura ajuda.
 * Fonte única: tela "Conte seu caso", cadastro do advogado, encaminhamento e kits.
 */
export type KitKey = "simples" | "completo" | "empresarial";
export type LegalCase = {
  key: string;
  name: string;
  /** Só o que este caso pede além da área. */
  questions: string[];
  documents: string[];
};
export type LegalArea = {
  key: string;
  name: string;
  group: string;
  /** Kit indicado; nulo = precisa de advogado, sem kit à venda. */
  kit: KitKey | null;
  cases: LegalCase[];
  questions: string[];
  documents: string[];
  /** Caminhos gratuitos ou oficiais. */
  paths: string[];
  /** Pedidos com passo a passo que já existem na plataforma. */
  guides: string[];
  /** Mostrado antes de tudo quando há risco. */
  urgent: string | null;
};

type CaseInput = string | [name: string, questions: string[], documents: string[]];
const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
const area = (
  group: string,
  name: string,
  kit: KitKey | null,
  cases: CaseInput[],
  rest: {
    ask: string[];
    docs: string[];
    paths: string[];
    guides?: string[];
    urgent?: string;
  },
): LegalArea => ({
  key: slug(name),
  name,
  group,
  kit,
  cases: cases.map((item) => {
    const [title, questions, documents] = typeof item === "string" ? [item, [], []] : item;
    return { key: slug(title), name: title, questions, documents };
  }),
  questions: rest.ask,
  documents: rest.docs,
  paths: rest.paths,
  guides: rest.guides ?? [],
  urgent: rest.urgent ?? null,
});

const PEOPLE = "Pessoas e família";
const WORK = "Trabalho e benefícios";
const MONEY = "Consumo e dinheiro";
const GOODS = "Bens e contratos";
const COMPANY = "Empresas e tributos";
const PUBLIC = "Público e especiais";

const DEFENDER = "Defensoria Pública: gratuita para quem não pode pagar advogado.";
const SMALL =
  "Juizado Especial Cível: causas de até 20 salários mínimos podem começar sem advogado.";
const FEDERAL =
  "Juizado Especial Federal: causas de até 60 salários mínimos contra órgãos federais.";
const ID = "Documento de identidade e CPF";
const HOME = "Comprovante de endereço";
const VIOLENCE =
  "Em perigo agora, ligue 190. Para violência contra a mulher, ligue 180, de graça, 24 horas.";
const ARREST =
  "Se alguém foi preso ou intimado, procure um advogado ou a Defensoria Pública agora. A pessoa tem o direito de ficar em silêncio e de falar com um advogado antes de depor.";
const LIFE = "Se há risco de vida, ligue 192 (SAMU) ou vá ao pronto-socorro.";

export const LEGAL_AREAS: LegalArea[] = [
  area(
    PEOPLE,
    "Família",
    "completo",
    [
      [
        "Divórcio",
        [
          "Os dois concordam com o divórcio?",
          "Há filhos menores ou incapazes?",
          "Há bens ou dívidas a dividir?",
        ],
        ["Certidão de casamento atualizada", "Documentos dos bens (matrícula, veículo, extratos)"],
      ],
      [
        "Pensão alimentícia",
        [
          "Quem precisa da pensão e qual a idade?",
          "Quanto custam as despesas por mês?",
          "O que você sabe da renda de quem vai pagar?",
        ],
        [
          "Certidão de nascimento do filho",
          "Comprovantes das despesas (escola, saúde, alimentação)",
        ],
      ],
      [
        "Pensão atrasada",
        ["Quantos meses estão atrasados?", "Já existe decisão ou acordo homologado?"],
        [
          "Cópia da decisão ou do acordo",
          "Extratos que mostrem os pagamentos feitos e os que faltam",
        ],
      ],
      [
        "Revisão de pensão",
        ["O que mudou na renda ou nas despesas, e desde quando?"],
        ["Decisão que fixou a pensão", "Prova da mudança (demissão, novo filho, laudo)"],
      ],
      [
        "Guarda",
        ["Com quem a criança mora hoje?", "Quem cuida da rotina de escola e saúde?"],
        [
          "Certidão de nascimento",
          "Declaração da escola",
          "Fotos, mensagens e outros registros da rotina",
        ],
      ],
      [
        "Visitas",
        ["Como são as visitas hoje?", "Alguém impede o contato? Desde quando?"],
        ["Certidão de nascimento", "Mensagens sobre as visitas"],
      ],
      [
        "União estável",
        [
          "Quando a união começou e, se for o caso, terminou?",
          "Quer reconhecer, dissolver ou os dois?",
        ],
        ["Provas da vida em comum (contas, fotos, plano de saúde, filhos)"],
      ],
      [
        "Partilha de bens",
        ["Qual é o regime de bens?", "Quando cada bem foi comprado?"],
        [
          "Certidão de casamento ou contrato de união",
          "Matrículas, documentos de veículo e extratos",
        ],
      ],
    ],
    {
      ask: [
        "Já existe processo ou acordo?",
        "Há medida urgente, como falta de alimento ou risco à criança?",
      ],
      docs: [ID, HOME, "Certidões de casamento e de nascimento"],
      paths: [
        DEFENDER,
        "Cartório: divórcio e união estável com acordo podem ser feitos por escritura, com advogado.",
        "CEJUSC do seu tribunal: conciliação gratuita para acordos de família.",
      ],
      guides: ["crc_nacional", "e_notariado"],
      urgent: `${VIOLENCE} Para risco a criança, ligue 100.`,
    },
  ),
  area(
    PEOPLE,
    "Sucessões",
    "completo",
    [
      "Inventário",
      "Partilha entre herdeiros",
      "Testamento",
      "Alvará para sacar valores",
      "Renúncia à herança",
      "Dívidas de quem faleceu",
      "Bem descoberto depois do inventário",
    ],
    {
      ask: [
        "Quando a pessoa faleceu?",
        "Quem são os herdeiros? Há menor de idade?",
        "Quais bens e dívidas ela deixou?",
        "Existe testamento?",
        "Todos os herdeiros concordam?",
      ],
      docs: [
        "Certidão de óbito",
        "Documentos dos herdeiros",
        "Documentos dos bens",
        "Certidão sobre testamento",
      ],
      paths: [
        "Cartório: inventário com acordo pode ser feito por escritura, com advogado.",
        "Há prazo para abrir o inventário e para pagar o imposto. Confira na Secretaria da Fazenda do estado.",
        DEFENDER,
      ],
      guides: ["censec", "e_notariado", "crc_nacional"],
    },
  ),
  area(
    PEOPLE,
    "Infância e juventude",
    "completo",
    [
      "Vaga em creche ou escola",
      "Adoção",
      "Tutela",
      "Autorização de viagem",
      "Medida de proteção",
      "Ato infracional",
      "Acolhimento institucional",
    ],
    {
      ask: [
        "Qual a idade da criança ou do adolescente?",
        "Quem é o responsável hoje?",
        "Já procurou o Conselho Tutelar?",
      ],
      docs: [
        "Certidão de nascimento",
        "Documento do responsável",
        "Protocolos e respostas já recebidos",
      ],
      paths: [
        "Conselho Tutelar da sua cidade: gratuito.",
        "Vara da Infância e Juventude e Ministério Público.",
        DEFENDER,
      ],
      guides: ["e_notariado"],
      urgent: "Criança em risco: ligue 100 (Direitos Humanos), 24 horas, ou 190.",
    },
  ),
  area(
    PEOPLE,
    "Pessoa idosa",
    "simples",
    [
      "Golpe ou desvio de dinheiro",
      "Abandono ou maus-tratos",
      "Curatela",
      "Prioridade não respeitada",
      "Reajuste do plano por idade",
      "Instituição de longa permanência",
      "Transporte gratuito negado",
    ],
    {
      ask: [
        "Qual a idade da pessoa?",
        "Quem cuida dela hoje?",
        "Quando aconteceu e quem está envolvido?",
      ],
      docs: [ID, "Extratos, contratos ou laudos ligados ao caso", "Protocolos de atendimento"],
      paths: [
        "Ministério Público e Delegacia do Idoso, onde houver.",
        "CRAS e CREAS da sua cidade.",
        DEFENDER,
      ],
      guides: ["ans"],
      urgent: "Violência ou abandono de pessoa idosa: ligue 100, ou 190 se for agora.",
    },
  ),
  area(
    PEOPLE,
    "Pessoa com deficiência",
    "simples",
    [
      "BPC",
      "Apoio escolar",
      "Isenção de imposto na compra de veículo",
      "Vaga reservada",
      "Falta de acessibilidade",
      "Tratamento ou terapia negada",
      "Curatela e decisão apoiada",
    ],
    {
      ask: [
        "Qual a deficiência e desde quando há laudo?",
        "Qual direito foi negado e por quem?",
        "Qual a renda da família?",
      ],
      docs: [ID, "Laudo médico atualizado", "Resposta por escrito de quem negou"],
      paths: [
        "CRAS, para o Cadastro Único e o BPC.",
        "Ministério Público, para educação e acessibilidade.",
        DEFENDER,
      ],
      guides: ["inss", "cadunico", "ans"],
    },
  ),
  area(
    PEOPLE,
    "Violência doméstica",
    null,
    [
      "Medida protetiva",
      "Afastar o agressor de casa",
      "Descumprimento de medida",
      "Perseguição (stalking)",
      "Pensão e guarda depois da violência",
      "Violência patrimonial",
      "Divulgação de imagem íntima",
    ],
    {
      ask: [
        "Você está em segurança agora?",
        "Há crianças na casa?",
        "Já registrou ocorrência ou tem medida protetiva?",
      ],
      docs: ["Boletim de ocorrência, se houver", "Mensagens, fotos, áudios e laudos", ID],
      paths: [
        "Delegacia da Mulher ou qualquer delegacia: a medida protetiva pode ser pedida ali, sem advogado e sem custo.",
        "Casa da Mulher Brasileira e CREAS.",
        DEFENDER,
      ],
      urgent: VIOLENCE,
    },
  ),
  area(
    PEOPLE,
    "Registro civil",
    "simples",
    [
      "Corrigir nome ou data",
      "Nome social e gênero",
      "Mudança de nome",
      "Registro tardio",
      "Reconhecimento de paternidade",
      "Segunda via de certidão",
      "Erro no registro de óbito",
    ],
    {
      ask: ["O que está errado ou precisa mudar?", "Em qual cartório foi feito o registro?"],
      docs: [ID, "Certidão atual", "Documentos com a informação certa"],
      paths: [
        "Cartório de Registro Civil: muitas correções são feitas lá, sem processo.",
        DEFENDER,
      ],
      guides: ["crc_nacional", "serp"],
    },
  ),
  area(
    WORK,
    "Trabalhista",
    "completo",
    [
      "Verbas rescisórias",
      "Horas extras",
      "Insalubridade ou periculosidade",
      "FGTS não depositado",
      "Vínculo sem carteira assinada",
      "Rescisão indireta",
      "Assédio moral ou sexual",
      "Acidente de trabalho",
      "Justa causa contestada",
      "Estabilidade da gestante",
    ],
    {
      ask: [
        "Quando entrou e quando saiu?",
        "Qual era o salário e a função?",
        "Qual era o horário de verdade?",
        "Como o contrato terminou?",
        "O que não foi pago?",
      ],
      docs: [
        "Carteira de trabalho",
        "Contracheques",
        "Termo de rescisão",
        "Extrato do FGTS",
        "Mensagens e registros de horário",
      ],
      paths: [
        "Justiça do Trabalho: há atendimento para reclamação verbal, sem advogado.",
        "Sindicato da categoria.",
        "Em regra, a ação precisa ser proposta em até 2 anos depois do fim do contrato.",
      ],
      guides: ["ministerio_trabalho", "mpt", "fgts_digital"],
    },
  ),
  area(
    WORK,
    "Trabalho doméstico e por aplicativo",
    "simples",
    [
      "Doméstica sem registro",
      "Rescisão de doméstica",
      "Horas e folgas",
      "Bloqueio no aplicativo",
      "Acidente em entrega ou corrida",
      "Diarista ou empregada?",
      "Cobrança da plataforma",
    ],
    {
      ask: [
        "Quantos dias por semana trabalhava?",
        "Quem dava as ordens e o horário?",
        "Quando começou e terminou?",
      ],
      docs: [ID, "Mensagens, recibos e comprovantes de Pix", "Telas do aplicativo com o bloqueio"],
      paths: [
        "Sindicato das trabalhadoras domésticas, onde houver.",
        "Atendimento da Justiça do Trabalho.",
        SMALL,
      ],
      guides: ["ministerio_trabalho"],
    },
  ),
  area(
    WORK,
    "Sindical",
    "empresarial",
    [
      "Convenção coletiva",
      "Contribuição sindical",
      "Greve",
      "Eleição sindical",
      "Representação da categoria",
      "Dissídio coletivo",
    ],
    {
      ask: [
        "Você fala pelo sindicato, pela empresa ou pelo trabalhador?",
        "Qual a categoria e a cidade?",
        "Qual o prazo mais próximo?",
      ],
      docs: ["Convenção ou acordo coletivo", "Estatuto e atas", "Notificações recebidas"],
      paths: [
        "Sistema Mediador do Ministério do Trabalho, para consultar convenções.",
        "Mediação no Tribunal Regional do Trabalho.",
      ],
      guides: ["ministerio_trabalho"],
    },
  ),
  area(
    WORK,
    "Previdenciário",
    "completo",
    [
      "Aposentadoria",
      "Auxílio por incapacidade",
      "BPC/LOAS",
      "Pensão por morte",
      "Salário-maternidade",
      "Revisão de benefício",
      "Recurso contra o INSS",
      "Benefício cortado",
      "Tempo especial ou rural",
    ],
    {
      ask: [
        "Qual benefício você quer ou perdeu?",
        "Já pediu ao INSS? Qual foi a resposta e a data?",
        "Quanto tempo contribuiu, mais ou menos?",
      ],
      docs: [ID, "Extrato CNIS", "Carta de decisão do INSS", "Laudos, se for por doença"],
      paths: [
        "O pedido no INSS é gratuito, pelo Meu INSS ou pelo telefone 135.",
        FEDERAL,
        DEFENDER,
      ],
      guides: ["inss", "crps", "dataprev", "cadunico"],
    },
  ),
  area(
    WORK,
    "Servidor público",
    "completo",
    [
      "Processo disciplinar",
      "Aposentadoria do servidor",
      "Progressão e gratificação",
      "Licença negada",
      "Desconto indevido",
      "Remoção",
      "Desvio de função",
    ],
    {
      ask: [
        "Qual o órgão e o cargo?",
        "É efetivo, comissionado ou temporário?",
        "Há prazo de defesa ou recurso correndo?",
      ],
      docs: ["Contracheques", "Portarias e decisões", "Cópia do processo administrativo"],
      paths: ["Pedido ou recurso no próprio órgão.", "Sindicato da categoria."],
      guides: ["sei", "fala_br"],
    },
  ),
  area(
    WORK,
    "Militar",
    "completo",
    [
      "Reforma por doença",
      "Pensão militar",
      "Promoção",
      "Licença negada",
      "Processo disciplinar militar",
      "Crime militar",
      "Serviço militar obrigatório",
    ],
    {
      ask: [
        "Qual a força e o posto?",
        "Há prazo de defesa correndo?",
        "O que foi decidido e quando?",
      ],
      docs: ["Boletins e portarias", "Laudos da junta médica", "Cópia do processo"],
      paths: ["Recurso na própria força.", "Para crime militar, Defensoria Pública da União."],
    },
  ),
  area(
    MONEY,
    "Consumidor",
    "simples",
    [
      "Produto com defeito",
      "Cobrança indevida",
      "Nome negativado",
      "Atraso ou falta de entrega",
      "Cancelamento e devolução",
      "Garantia negada",
      "Serviço mal feito",
      "Propaganda enganosa",
    ],
    {
      ask: [
        "O que comprou, de quem e quando?",
        "Quanto pagou?",
        "O que a empresa respondeu?",
        "O que você quer: troca, dinheiro de volta ou conserto?",
      ],
      docs: ["Nota fiscal ou comprovante", "Conversas e protocolos", "Fotos do problema"],
      paths: [
        "Consumidor.gov.br: a empresa responde em até 10 dias.",
        "Procon da sua cidade ou estado.",
        SMALL,
      ],
      guides: ["serasa_experian", "spc_brasil"],
    },
  ),
  area(
    MONEY,
    "Bancário",
    "completo",
    [
      "Consignado não contratado",
      "Golpe do Pix",
      "Juros abusivos",
      "Busca e apreensão de veículo",
      "Superendividamento",
      "Tarifa indevida",
      "Conta bloqueada",
      "Fraude no cartão",
    ],
    {
      ask: [
        "Qual o banco e o tipo de contrato?",
        "Quando aconteceu?",
        "Já avisou o banco? Qual o protocolo?",
        "Quanto perdeu ou deve?",
      ],
      docs: [
        "Contrato",
        "Extratos",
        "Boletim de ocorrência, se houve golpe",
        "Protocolos do banco",
      ],
      paths: [
        "Golpe do Pix: avise o banco agora e peça a devolução pelo mecanismo do próprio Pix.",
        "Registrato, do Banco Central, mostra contas e empréstimos no seu CPF.",
        "Banco Central, Procon e Consumidor.gov.br recebem reclamações.",
        SMALL,
      ],
      guides: ["serasa_experian", "spc_brasil", "cenprot"],
    },
  ),
  area(
    MONEY,
    "Seguros",
    "simples",
    [
      "Indenização negada",
      "Demora para pagar",
      "Seguro de veículo",
      "Seguro de vida",
      "Seguro residencial",
      "Seguro prestamista",
      "Cancelamento da apólice",
    ],
    {
      ask: [
        "Qual a seguradora e o tipo de seguro?",
        "Quando foi o acontecimento?",
        "Qual o motivo da negativa?",
      ],
      docs: ["Apólice", "Aviso de sinistro", "Carta de negativa", "Boletim de ocorrência ou laudo"],
      paths: ["Ouvidoria da seguradora e Susep.", "Consumidor.gov.br e Procon.", SMALL],
      guides: ["susep"],
    },
  ),
  area(
    MONEY,
    "Transporte e turismo",
    "simples",
    [
      "Voo cancelado ou atrasado",
      "Bagagem perdida ou danificada",
      "Embarque negado",
      "Reembolso de passagem",
      "Problema com hotel",
      "Pacote de viagem",
      "Ônibus interestadual",
    ],
    {
      ask: [
        "Qual a empresa, a data e o trecho?",
        "Quanto tempo atrasou?",
        "Que ajuda recebeu?",
        "Quanto gastou por causa disso?",
      ],
      docs: [
        "Passagem ou reserva",
        "Comprovantes de gastos",
        "Registro de bagagem",
        "Mensagens da empresa",
      ],
      paths: [
        "ANAC, para avião, e ANTT, para ônibus interestadual.",
        "Juizados nos aeroportos, onde houver.",
        SMALL,
      ],
      guides: ["anac"],
    },
  ),
  area(
    MONEY,
    "Telefonia e energia",
    "simples",
    [
      "Corte indevido",
      "Conta muito alta",
      "Internet que não funciona",
      "Multa de fidelidade",
      "Portabilidade",
      "Aparelho queimado",
      "Cobrança depois de cancelar",
    ],
    {
      ask: ["Qual a empresa e o serviço?", "Desde quando?", "Quais protocolos você tem?"],
      docs: ["Últimas contas", "Protocolos", "Teste de velocidade ou laudo do aparelho"],
      paths: [
        "Ouvidoria da empresa, depois Anatel ou Aneel.",
        "Consumidor.gov.br e Procon.",
        SMALL,
      ],
      guides: ["anatel"],
    },
  ),
  area(
    MONEY,
    "Saúde",
    "completo",
    [
      "Plano negou tratamento",
      "Remédio de alto custo",
      "Cirurgia pelo SUS",
      "Vaga de UTI",
      "Reajuste do plano",
      "Plano cancelado",
      "Erro médico",
      "Home care",
    ],
    {
      ask: [
        "O que foi negado e por quem?",
        "O médico disse que é urgente?",
        "Há resposta por escrito?",
      ],
      docs: [
        "Pedido e relatório do médico",
        "Negativa por escrito",
        "Carteirinha e contrato do plano",
        "Exames",
      ],
      paths: [
        "ANS, para plano de saúde.",
        "Ouvidoria do SUS, telefone 136.",
        "Defensoria Pública: atende urgência de saúde.",
      ],
      guides: ["ans", "anvisa"],
      urgent: `${LIFE} A Justiça tem plantão para pedidos urgentes de saúde.`,
    },
  ),
  area(
    MONEY,
    "Trânsito",
    "simples",
    [
      "Defesa de multa",
      "Suspensão da CNH",
      "Cassação da CNH",
      "Acidente sem vítima",
      "Veículo apreendido",
      "Transferência não feita",
      "Pontos de outra pessoa",
    ],
    {
      ask: [
        "Qual a data da infração e da notificação?",
        "Qual o órgão que multou?",
        "Qual o prazo na notificação?",
      ],
      docs: ["Notificação", "Documento do veículo", "CNH", "Fotos e testemunhas"],
      paths: [
        "Defesa prévia e recurso à JARI no órgão que multou, sem custo.",
        "Carteira Digital de Trânsito, para ver multas.",
      ],
      guides: ["sei"],
    },
  ),
  area(
    GOODS,
    "Cível e contratos",
    "completo",
    [
      [
        "Dano moral",
        ["O que aconteceu e quem fez?", "Quem viu ou o que prova?", "Como isso afetou a sua vida?"],
        [
          "Mensagens, fotos, vídeos e publicações",
          "Nomes e contatos de testemunhas",
          "Laudos ou atendimentos, se houver",
        ],
      ],
      [
        "Dano material",
        ["O que foi danificado e quanto custa o conserto?", "Quem causou?"],
        ["Fotos do dano", "Três orçamentos ou a nota do conserto", "Comprovantes do prejuízo"],
      ],
      [
        "Acidente com ferimento",
        [
          "Quando, onde e como foi?",
          "Houve internação ou afastamento do trabalho?",
          "Havia seguro?",
        ],
        [
          "Boletim de ocorrência",
          "Prontuário, laudos e receitas",
          "Comprovantes de gastos e de renda perdida",
        ],
      ],
      [
        "Dano estético ou perda de capacidade",
        ["Qual a sequela?", "O que você deixou de fazer?"],
        ["Laudo médico com a sequela", "Fotos com data", "Prova do trabalho e da renda"],
      ],
      [
        "Ofensa ou exposição",
        ["Onde foi publicado ou dito?", "Ainda está no ar?"],
        ["Capturas com endereço e data", "Ata notarial, se possível"],
      ],
      [
        "Cobrança de dívida",
        ["Há contrato ou promessa por escrito?"],
        ["Contrato, nota promissória ou mensagens", "Comprovante de entrega ou pagamento"],
      ],
      [
        "Quebra de contrato",
        ["Qual cláusula não foi cumprida?"],
        ["Contrato e aditivos", "Mensagens e notificações"],
      ],
      "Devolução de valores",
      "Defesa em execução",
      "Penhora ou bloqueio de conta",
    ],
    {
      ask: [
        "Quando aconteceu?",
        "Qual o valor do prejuízo?",
        "Já tentou resolver? Qual foi a resposta?",
        "O que você quer?",
      ],
      docs: [ID, HOME, "Tudo o que prove o fato e o prejuízo"],
      paths: [
        SMALL,
        "Notificação extrajudicial, antes do processo.",
        "CEJUSC: conciliação gratuita.",
        DEFENDER,
      ],
      guides: ["rtdpj_brasil", "cenprot"],
    },
  ),
  area(
    GOODS,
    "Imobiliário",
    "completo",
    [
      "Atraso na entrega da obra",
      "Desistência da compra",
      "Defeito na construção",
      "Compra e venda sem registro",
      "Usucapião",
      "Financiamento e leilão",
      "Bloqueio na matrícula",
    ],
    {
      ask: [
        "Onde fica o imóvel?",
        "Qual a data e o valor do contrato?",
        "Está registrado em nome de quem?",
      ],
      docs: ["Contrato", "Matrícula atualizada", "Comprovantes de pagamento", "Fotos e laudos"],
      paths: [
        "Cartório de Registro de Imóveis: usucapião e adjudicação podem ser feitas lá, com advogado.",
        "Procon, para problema com construtora.",
      ],
      guides: ["onr_saec", "cnib", "spu"],
      urgent: "Leilão marcado? O tempo é curto. Procure um advogado hoje.",
    },
  ),
  area(
    GOODS,
    "Locação",
    "simples",
    [
      "Despejo",
      "Devolução da caução",
      "Reajuste do aluguel",
      "Conserto do imóvel",
      "Multa por sair antes",
      "Aluguel atrasado",
      "Venda do imóvel alugado",
    ],
    {
      ask: [
        "Você é inquilino ou proprietário?",
        "Qual o prazo e o valor do contrato?",
        "O que a outra parte disse?",
      ],
      docs: ["Contrato de locação", "Recibos", "Laudo de vistoria", "Conversas"],
      paths: ["Notificação por escrito.", "CEJUSC e Juizado, conforme o caso.", DEFENDER],
      guides: ["rtdpj_brasil"],
    },
  ),
  area(
    GOODS,
    "Condomínio",
    "simples",
    [
      "Taxa atrasada",
      "Multa",
      "Barulho",
      "Vazamento",
      "Obra irregular",
      "Assembleia e contas",
      "Animais",
    ],
    {
      ask: [
        "Você é morador, síndico ou proprietário?",
        "O que diz a convenção?",
        "Já falou com o síndico?",
      ],
      docs: ["Convenção e regimento", "Atas", "Boletos", "Fotos e vídeos"],
      paths: ["Pedido por escrito ao síndico e à assembleia.", "Mediação no CEJUSC.", SMALL],
      guides: ["rtdpj_brasil"],
    },
  ),
  area(
    GOODS,
    "Agrário e rural",
    "completo",
    [
      "Regularização de terra",
      "Disputa de posse",
      "Arrendamento e parceria",
      "ITR",
      "CCIR e cadastro",
      "Crédito rural",
      "Georreferenciamento",
    ],
    {
      ask: [
        "Qual o município e o tamanho da área?",
        "Quem ocupa e desde quando?",
        "Há matrícula, CCIR e CAR?",
      ],
      docs: ["Matrícula ou contrato", "CCIR, ITR e CAR", "Provas da posse"],
      paths: ["Incra e instituto de terras do estado.", "Sindicato rural.", DEFENDER],
      guides: ["incra", "sigef", "sncr"],
    },
  ),
  area(
    GOODS,
    "Ambiental",
    "empresarial",
    [
      "Defesa de multa ambiental",
      "Embargo",
      "Licença ambiental",
      "Reserva legal e APP",
      "Uso da água",
      "Dano ambiental",
      "Apreensão de bens",
    ],
    {
      ask: [
        "Qual órgão autuou e em que data você recebeu?",
        "Qual o prazo de defesa?",
        "Há licença ou CAR?",
      ],
      docs: ["Auto de infração", "Licenças", "CAR e mapa da área", "Fotos com data"],
      paths: [
        "Defesa no próprio órgão ambiental.",
        "Conversão da multa e acordo, quando o órgão oferece.",
      ],
      guides: ["icmbio", "ana"],
    },
  ),
  area(
    COMPANY,
    "Empresarial",
    "empresarial",
    [
      "Abrir empresa",
      "Saída de sócio",
      "Briga entre sócios",
      "Cobrança de cliente",
      "Contrato com fornecedor",
      "Franquia",
      "Encerrar empresa",
    ],
    {
      ask: [
        "Qual o tipo da empresa e o ramo?",
        "Quem são os sócios e a parte de cada um?",
        "Qual o valor envolvido?",
      ],
      docs: ["Contrato social", "Contratos ligados ao caso", "Cartão CNPJ", "Balanço, se houver"],
      paths: ["Sebrae: orientação gratuita.", "Junta Comercial e Redesim."],
      guides: ["redesim", "juntas_comerciais", "cenprot"],
    },
  ),
  area(
    COMPANY,
    "Recuperação e falência",
    null,
    [
      "Recuperação judicial",
      "Acordo com credores",
      "Pedido de falência recebido",
      "Habilitar crédito",
      "Bens do sócio atingidos",
      "Execuções em andamento",
    ],
    {
      ask: [
        "Quanto a empresa deve e a quem?",
        "Há execução ou bloqueio?",
        "A empresa ainda funciona?",
      ],
      docs: ["Balanços dos últimos 3 anos", "Lista de credores", "Processos em andamento"],
      paths: ["Mediação com credores antes do processo.", "Sebrae, para pequenos negócios."],
      urgent: "Pedido de falência tem prazo curto de defesa. Procure um advogado hoje.",
    },
  ),
  area(
    COMPANY,
    "Tributário",
    "completo",
    [
      "Dívida ativa",
      "Malha fina",
      "IPTU",
      "Simples Nacional",
      "Restituição",
      "Execução fiscal",
      "ITBI e ITCMD",
      "Isenção por doença grave",
      "Protesto de imposto",
    ],
    {
      ask: [
        "Qual o imposto e o ano?",
        "Recebeu notificação? Em que data?",
        "Já pagou ou parcelou alguma parte?",
      ],
      docs: [
        "Notificação ou certidão da dívida",
        "Comprovantes de pagamento",
        "Declarações entregues",
      ],
      paths: [
        "Regularize, da PGFN, para dívida federal.",
        "e-CAC, da Receita Federal.",
        "Prefeitura e Secretaria da Fazenda.",
      ],
      guides: ["pgfn_regularize", "simples_nacional", "cenprot"],
    },
  ),
  area(
    COMPANY,
    "Propriedade intelectual",
    "empresarial",
    [
      "Registrar marca",
      "Oposição de marca",
      "Uso indevido de marca",
      "Direito autoral",
      "Patente",
      "Plágio",
      "Licença e cessão",
    ],
    {
      ask: [
        "O que você criou e quando?",
        "Já tem registro ou pedido no INPI?",
        "Quem está usando sem autorização?",
      ],
      docs: [
        "Prova da criação com data",
        "Pedido ou certificado do INPI",
        "Capturas do uso indevido",
      ],
      paths: [
        "INPI: o registro é feito direto no órgão.",
        "Notificação extrajudicial a quem usa sem autorização.",
      ],
      guides: ["rtdpj_brasil"],
    },
  ),
  area(
    COMPANY,
    "Digital e LGPD",
    "simples",
    [
      "Conta invadida",
      "Perfil falso",
      "Vazamento de dados",
      "Apagar meus dados",
      "Uso da minha imagem",
      "Golpe pela internet",
      "Adequação à LGPD",
    ],
    {
      ask: [
        "Em qual site ou aplicativo?",
        "Quando percebeu?",
        "Já pediu ajuda à empresa? Qual a resposta?",
      ],
      docs: [
        "Capturas com endereço e data",
        "E-mails e protocolos",
        "Boletim de ocorrência, se houve golpe",
      ],
      paths: [
        "Canal de privacidade da empresa e, depois, ANPD.",
        "Delegacia de crimes cibernéticos ou delegacia on-line.",
        SMALL,
      ],
      guides: ["anpd"],
    },
  ),
  area(
    COMPANY,
    "Compliance e licitações",
    "empresarial",
    [
      "Impugnar edital",
      "Recurso em licitação",
      "Inabilitação",
      "Sanção em contrato público",
      "Reequilíbrio de contrato",
      "Atraso de pagamento do governo",
      "Programa de integridade",
    ],
    {
      ask: [
        "Qual o órgão e o número do edital?",
        "Qual o prazo mais próximo?",
        "O que foi decidido?",
      ],
      docs: [
        "Edital e anexos",
        "Atas e decisões",
        "Contrato e aditivos",
        "Documentos de habilitação",
      ],
      paths: ["Impugnação e recurso no próprio órgão, no prazo do edital.", "Tribunal de Contas."],
      guides: ["tces", "sei", "fala_br"],
      urgent: "Prazos de licitação são de poucos dias. Confira a data antes de tudo.",
    },
  ),
  area(
    PUBLIC,
    "Administrativo",
    "completo",
    [
      "Concurso público",
      "Pedido parado no órgão",
      "Auto de infração",
      "Desapropriação",
      "Dano causado pelo poder público",
      "Alvará negado",
      "Acesso à informação",
    ],
    {
      ask: ["Qual o órgão?", "Qual o número do protocolo e a data?", "Qual o prazo para recorrer?"],
      docs: ["Protocolo e decisões", "Edital, se for concurso", "Fotos e laudos"],
      paths: ["Recurso no próprio órgão.", "Fala.BR e ouvidoria.", FEDERAL, DEFENDER],
      guides: ["sei", "fala_br", "tces"],
    },
  ),
  area(
    PUBLIC,
    "Criminal",
    null,
    [
      [
        "Intimação da polícia",
        ["Você foi chamado como testemunha, vítima ou investigado?", "Qual a data e a delegacia?"],
        ["Intimação", ID],
      ],
      [
        "Prisão em flagrante",
        [
          "Quando e onde foi a prisão?",
          "Em qual delegacia ou presídio a pessoa está?",
          "Já houve audiência de custódia?",
        ],
        [
          "Documento da pessoa presa",
          "Comprovantes de residência e de trabalho",
          "Laudos de saúde, se houver",
        ],
      ],
      [
        "Audiência marcada",
        ["Qual a data, a vara e o número do processo?", "Já tem defensor?"],
        ["Intimação da audiência", "Nomes e contatos de testemunhas"],
      ],
      [
        "Furto ou roubo",
        ["Você é vítima ou acusado?", "Há imagens ou testemunhas?"],
        ["Boletim de ocorrência", "Notas dos bens", "Imagens"],
      ],
      [
        "Drogas",
        ["Qual a acusação: uso ou tráfico?", "Há processo?"],
        ["Auto de prisão ou denúncia", "Comprovantes de residência e de trabalho"],
      ],
      [
        "Ameaça ou lesão",
        ["Você é vítima ou acusado?", "Quando foi?"],
        ["Boletim de ocorrência", "Laudo do IML", "Mensagens"],
      ],
      [
        "Calúnia, difamação ou injúria",
        ["O que foi dito, onde e quando?", "Quando você soube quem foi?"],
        ["Capturas com data", "Ata notarial", "Testemunhas"],
      ],
      [
        "Estelionato",
        ["Você é vítima ou acusado?", "Quanto foi perdido?"],
        ["Comprovantes de pagamento", "Conversas", "Boletim de ocorrência"],
      ],
      [
        "Execução penal",
        ["Qual o regime e o tempo já cumprido?", "Há trabalho ou estudo a descontar?"],
        ["Atestado de pena", "Certidões de trabalho e estudo"],
      ],
      [
        "Limpar antecedentes",
        ["Qual o processo e como terminou?"],
        ["Certidões criminais", "Decisão final"],
      ],
    ],
    {
      ask: ["Há prazo, audiência ou prisão agora?", "Existe número de inquérito ou processo?"],
      docs: [ID, "Tudo o que recebeu da polícia ou da Justiça"],
      paths: [
        "Defensoria Pública: gratuita, com plantão para prisões.",
        "OAB da sua cidade: indica advogado dativo, onde houver.",
        "Vítima pode registrar ocorrência em qualquer delegacia ou, em muitos casos, pela delegacia on-line.",
      ],
      urgent: ARREST,
    },
  ),
  area(
    PUBLIC,
    "Educação, eleitoral e desportivo",
    "simples",
    [
      "Diploma não entregue",
      "Matrícula negada",
      "Mensalidade abusiva",
      "Fies e Prouni",
      "Registro de candidatura",
      "Prestação de contas eleitoral",
      "Contrato de atleta",
    ],
    {
      ask: [
        "Qual a instituição, o partido ou o clube?",
        "Qual o prazo mais próximo?",
        "O que foi respondido?",
      ],
      docs: ["Contrato", "Protocolos e respostas", "Histórico, edital ou registro"],
      paths: [
        "Ouvidoria da instituição, MEC e Procon.",
        "Cartório eleitoral, para título e quitação.",
        SMALL,
      ],
      guides: ["fala_br"],
    },
  ),
  area(
    PUBLIC,
    "Internacional e migração",
    "completo",
    [
      "Visto e residência",
      "Naturalização",
      "Refúgio",
      "Sentença estrangeira",
      "Documento estrangeiro",
      "Casamento com estrangeiro",
      "Extradição e expulsão",
    ],
    {
      ask: [
        "Qual a nacionalidade e a situação hoje?",
        "Há prazo vencendo?",
        "Em que país foi feito o documento ou a decisão?",
      ],
      docs: ["Passaporte ou RNM", "Certidões com apostila e tradução", "Decisões e protocolos"],
      paths: [
        "Polícia Federal e Ministério da Justiça.",
        "Defensoria Pública da União.",
        "Tradução juramentada pelo Marketplace.",
      ],
      guides: ["e_notariado"],
    },
  ),
];

export const LEGAL_AREA_KEYS = LEGAL_AREAS.map((item) => item.key);
export const LEGAL_AREA_GROUPS = [...new Set(LEGAL_AREAS.map((item) => item.group))];
export const findLegalArea = (key: string | null | undefined) =>
  LEGAL_AREAS.find((item) => item.key === key) ?? null;
export const legalAreaName = (key: string | null | undefined) => findLegalArea(key)?.name ?? null;

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Palavras do dia a dia que apontam a área. Vale quando a IA não está disponível. */
const HINTS: Record<string, string> = {
  familia:
    "divorci separa pensao guarda visita uniao_estavel marido esposa ex-marido ex-esposa filho",
  sucessoes: "inventario heranc herdeir testamento falec morreu",
  infancia_e_juventude: "creche adocao adotar tutela conselho_tutelar",
  pessoa_idosa: "idos curatela asilo",
  pessoa_com_deficiencia: "deficien autis cadeirante",
  violencia_domestica:
    "me_bateu bateu_em_mim me_agrediu agressor medida_protetiva perseguindo me_ameaca",
  registro_civil: "certidao_de_nascimento nome_errado paternidade nome_social",
  trabalhista:
    "demit patrao salario hora_extra horas_extras ferias fgts rescis carteira_assinada justa_causa assedio insalubr",
  trabalho_domestico_e_por_aplicativo:
    "domestica diarista uber ifood aplicativo entregador motorista",
  previdenciario: "inss aposent auxilio-doenca auxilio_doenca bpc loas pericia beneficio cnis",
  servidor_publico: "servidor processo_disciplinar",
  consumidor: "comprei defeito loja garantia entrega troca produto",
  bancario: "banco pix emprestimo consignado juros cartao_de_credito financiamento",
  seguros: "seguro seguradora sinistro apolice",
  transporte_e_turismo: "voo aerea bagagem passagem hotel viagem",
  telefonia_e_energia: "internet celular energia conta_de_luz operadora",
  saude: "plano_de_saude remedio cirurgia sus uti hospital medico tratamento",
  transito: "multa_de_transito cnh detran radar carteira_de_motorista",
  civel_e_contratos: "dano_moral acidente bateu_no_meu bateram_no contrato divida indeniza ofens",
  imobiliario: "imovel construtora apartamento usucapiao terreno escritura",
  locacao: "aluguel inquilino despejo caucao proprietario",
  condominio: "condominio sindico vizinho barulho vazamento",
  agrario_e_rural: "fazenda rural posse sitio itr",
  ambiental: "ambiental ibama icmbio desmat embargo",
  empresarial: "empresa socio cnpj franquia",
  recuperacao_e_falencia: "falencia recuperacao_judicial credores",
  tributario: "imposto iptu receita_federal divida_ativa simples_nacional malha_fina",
  propriedade_intelectual: "marca patente plagio direito_autoral inpi",
  digital_e_lgpd: "instagram whatsapp hacke invadi perfil_falso lgpd vazaram",
  compliance_e_licitacoes: "licitacao edital pregao",
  administrativo: "prefeitura concurso orgao_publico desapropria alvara",
  criminal: "preso prisao policia delegacia crime droga furto roubo trafico acusad inquerito",
  educacao_eleitoral_e_desportivo: "faculdade diploma escola matricula candidat eleic atleta",
  internacional_e_migracao: "visto estrangeiro passaporte naturaliza refugi",
  militar: "exercito marinha aeronautica policial_militar",
  sindical: "sindicato greve convencao_coletiva",
};

/** Áreas prováveis pela história, da mais à menos provável. */
export function guessLegalAreas(text: string): string[] {
  const story = plain(text);
  return Object.entries(HINTS)
    .map(([key, words]) => {
      const own = plain(
        findLegalArea(key)!
          .cases.map((item) => item.name)
          .join("|"),
      )
        .split("|")
        .filter((name) => name.length > 5 && story.includes(name)).length;
      const hits = words
        .split(" ")
        .filter((word) => story.includes(word.replaceAll("_", " "))).length;
      // Violência nunca pode ficar atrás de outra área no palpite.
      const danger = key === "violencia_domestica" && hits > 0 ? 10 : 0;
      return { key, score: hits + own * 3 + danger };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.key);
}
