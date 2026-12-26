/**
 * Catálogo extrajudicial: preço de partida de cada serviço conduzido pela equipe.
 * O Admin muda tudo depois; aqui fica só o ponto de partida e o que se pede ao cliente.
 */
export const SHARE_BASES = {
  none: "Sem percentual",
  gain: "Valor recebido ou economizado",
  property: "Valor do imóvel",
  auction: "Valor arrematado",
  tender: "Valor pago pelo órgão, por 12 meses",
  sale: "Valor da venda",
} as const;
export type ShareBase = keyof typeof SHARE_BASES;
export const FILING_PROFESSIONALS = {
  none: "Equipe",
  tecnico: "Técnico habilitado",
  contador: "Contador",
  advogado: "Advogado",
} as const;
export type FilingProfessional = keyof typeof FILING_PROFESSIONALS;

export type FilingSeed = {
  key: string;
  number: number;
  groupKey: string;
  name: string;
  /** Nulo = preço sob orçamento. Zero = só percentual. */
  fixedCents: number | null;
  shareBps: number;
  shareBase: ShareBase;
  minCents: number | null;
  capCents: number | null;
  professional: FilingProfessional;
  /** O pedido é gratuito no canal oficial: o cliente precisa saber antes de pagar. */
  freeOfficial: boolean;
  dueDays: number;
  documents: string[];
};

export const FILING_GROUPS = [
  { key: "imoveis", name: "Imóveis", areas: ["imobiliario", "agrario_e_rural", "locacao"] },
  {
    key: "escrituras",
    name: "Escrituras e atos de notas",
    areas: ["familia", "sucessoes", "imobiliario", "pessoa_idosa"],
  },
  {
    key: "registro_civil",
    name: "Nome e registro civil",
    areas: ["registro_civil", "familia", "infancia_e_juventude"],
  },
  { key: "inpi", name: "INPI e criações", areas: ["propriedade_intelectual"] },
  { key: "dividas", name: "Dívidas e documentos", areas: ["civel_e_contratos", "bancario"] },
  { key: "empresas", name: "Empresas", areas: ["empresarial", "recuperacao_e_falencia"] },
  {
    key: "orgaos",
    name: "INSS, impostos e órgãos",
    areas: ["previdenciario", "tributario", "administrativo"],
  },
  { key: "familia", name: "Família e herança", areas: ["sucessoes", "familia", "imobiliario"] },
  { key: "saude", name: "Saúde", areas: ["saude", "pessoa_com_deficiencia", "pessoa_idosa"] },
  { key: "tributaria", name: "Tributária", areas: ["tributario"] },
  { key: "desportiva", name: "Desportiva", areas: ["educacao_eleitoral_e_desportivo"] },
  {
    key: "trabalhista",
    name: "Trabalhista",
    areas: ["trabalhista", "trabalho_domestico_e_por_aplicativo", "sindical"],
  },
  {
    key: "previdenciaria",
    name: "Previdenciária",
    areas: ["previdenciario", "pessoa_com_deficiencia", "pessoa_idosa"],
  },
  {
    key: "consumidor",
    name: "Consumidor, bancos e seguros",
    areas: ["consumidor", "bancario", "seguros", "transporte_e_turismo", "telefonia_e_energia"],
  },
  { key: "transito", name: "Trânsito", areas: ["transito"] },
  { key: "ambiental", name: "Ambiental e rural", areas: ["ambiental", "agrario_e_rural"] },
  { key: "condominio", name: "Condomínio", areas: ["condominio"] },
  { key: "digital", name: "Digital e LGPD", areas: ["digital_e_lgpd"] },
  {
    key: "educacao",
    name: "Educação, concurso e servidor",
    areas: ["educacao_eleitoral_e_desportivo", "servidor_publico"],
  },
  {
    key: "migracao",
    name: "Migração, militar e eleitoral",
    areas: ["internacional_e_migracao", "militar"],
  },
  {
    key: "outros",
    name: "Inclusão, locação e outros",
    areas: ["pessoa_com_deficiencia", "locacao", "administrativo"],
  },
  {
    key: "leiloes",
    name: "Leilões, licitações e vendas",
    areas: ["compliance_e_licitacoes", "imobiliario"],
  },
] as const;
export type FilingGroupKey = (typeof FILING_GROUPS)[number]["key"];
export const FILING_GROUP_KEYS = FILING_GROUPS.map((group) => group.key) as [
  FilingGroupKey,
  ...FilingGroupKey[],
];
export const filingGroupName = (key: string) =>
  FILING_GROUPS.find((group) => group.key === key)?.name ?? "Outros";

/**
 * Marcas: g = 10% sobre o ganho; T, C, A = técnico, contador, advogado; f = gratuito no canal oficial.
 * Todo serviço nasce com 10% guardado; sem a marca g, não há ganho em dinheiro para calcular.
 */
type Row = [number: number, name: string, reais: number | null, marks: string, documents: string];
const ID = "Documento com foto e CPF";
const rows: Array<[FilingGroupKey, Row[]]> = [
  [
    "imoveis",
    [
      [1, "Certidão de matrícula", 39.9, "", "Número da matrícula ou endereço do imóvel"],
      [2, "Pesquisa de imóveis por CPF ou CNPJ", 59.9, "", "Motivo da pesquisa"],
      [
        3,
        "Registro de escritura ou contrato",
        349,
        "p",
        "Escritura ou contrato assinado;Matrícula atualizada;Comprovante do ITBI ou do imposto de doação;Certidão de casamento, se houver",
      ],
      [
        4,
        "Registro de financiamento",
        349,
        "p",
        "Contrato do banco assinado;Matrícula atualizada;Comprovante do ITBI",
      ],
      [
        5,
        "Averbação de construção ou demolição",
        399,
        "",
        "Matrícula atualizada;Habite-se ou certidão da prefeitura;Certidão da obra na Receita",
      ],
      [
        6,
        "Averbação de casamento, divórcio ou óbito",
        199,
        "",
        "Matrícula atualizada;Certidão do registro civil",
      ],
      [
        7,
        "Baixa de hipoteca ou alienação quitada",
        249,
        "",
        "Matrícula atualizada;Termo de quitação do banco",
      ],
      [
        8,
        "Cancelamento de usufruto",
        249,
        "",
        "Matrícula atualizada;Certidão de óbito ou renúncia ao usufruto",
      ],
      [
        9,
        "Retificação de matrícula",
        499,
        "T",
        "Matrícula atualizada;Planta e memorial, se já existirem;Nomes dos vizinhos",
      ],
      [
        10,
        "Unificação ou desmembramento",
        699,
        "T",
        "Matrículas atualizadas;Aprovação da prefeitura;Planta e memorial",
      ],
      [
        11,
        "Instituição de condomínio e convenção",
        1490,
        "T",
        "Matrícula atualizada;Projeto aprovado;Lista de unidades e donos",
      ],
      [12, "Loteamento", null, "T", "Matrícula da área;Projeto ou estudo existente"],
      [
        13,
        "Liberação de bloqueio (CNIB)",
        299,
        "",
        "Matrícula com o bloqueio;Decisão ou documento que permite liberar",
      ],
      [
        14,
        "Registro de contrato de locação",
        199,
        "",
        "Contrato assinado com testemunhas;Matrícula atualizada",
      ],
      [15, "CCIR e cadastro rural", 249, "f", "Matrícula ou documento da posse;CCIR anterior"],
      [
        16,
        "Certificação de imóvel rural (SIGEF)",
        699,
        "T",
        "Matrícula atualizada;CCIR;Planta e memorial, se já existirem",
      ],
      [
        17,
        "Transferência de imóvel da União",
        499,
        "",
        "Matrícula ou RIP do imóvel;Escritura;Comprovante do laudêmio, se já pago",
      ],
      [18, "Regularização fundiária (Reurb)", null, "T", "Documento da posse;Fotos e endereço"],
    ],
  ],
  [
    "escrituras",
    [
      [
        19,
        "Escritura de compra e venda",
        399,
        "",
        "Matrícula atualizada;Documentos de comprador e vendedor;Certidões de casamento;Valor e forma de pagamento",
      ],
      [
        20,
        "Escritura de doação",
        399,
        "",
        "Matrícula ou documento do bem;Documentos de quem doa e de quem recebe;Certidões de casamento",
      ],
      [
        21,
        "Doação com usufruto",
        449,
        "",
        "Matrícula atualizada;Documentos de quem doa e de quem recebe;Certidões de casamento",
      ],
      [22, "Escritura de permuta", 399, "", "Matrículas dos imóveis;Documentos das partes"],
      [
        23,
        "Procuração pública",
        149,
        "",
        "Dados de quem recebe os poderes;Quais poderes você quer dar",
      ],
      [24, "Revogação de procuração", 99, "", "Cópia da procuração"],
      [
        25,
        "Testamento público",
        399,
        "",
        "Certidão de casamento, se houver;Lista de bens;Dados dos herdeiros;Dados de duas testemunhas",
      ],
      [26, "Ata notarial", 249, "", "Endereço, arquivo ou conversa a registrar"],
      [
        27,
        "Escritura de união estável",
        249,
        "",
        "Documentos do casal;Certidões de nascimento ou casamento;Regime de bens escolhido",
      ],
      [28, "Pacto antenupcial", 249, "", "Documentos do casal;Regime de bens escolhido"],
      [29, "Diretivas de saúde", 249, "", "Suas escolhas;Dados de quem vai representar você"],
      [
        30,
        "Autorização de viagem",
        79.9,
        "",
        "Documentos da criança e dos pais;Destino e datas;Dados do acompanhante",
      ],
      [31, "Firma e autenticação digital", 59.9, "", "Documento a assinar ou autenticar"],
      [32, "Apostila de Haia", 149, "", "Documento original;País de destino"],
      [33, "Emancipação", 199, "", "Documentos do filho e dos pais;Certidão de nascimento"],
    ],
  ],
  [
    "registro_civil",
    [
      [34, "Segunda via de certidão", 49.9, "", "Nome completo, data e cidade do registro"],
      [
        35,
        "Certidão de inteiro teor",
        69.9,
        "",
        "Nome completo, data e cidade do registro;Motivo do pedido",
      ],
      [
        36,
        "Correção de erro simples no registro",
        199,
        "",
        "Certidão com o erro;Documento que mostra o dado certo",
      ],
      [
        37,
        "Mudança de primeiro nome",
        299,
        "",
        "Certidão de nascimento ou casamento;Comprovante de endereço;Nome escolhido",
      ],
      [
        38,
        "Inclusão ou retirada de sobrenome",
        299,
        "",
        "Certidão de nascimento ou casamento;Certidões da família com o sobrenome",
      ],
      [
        39,
        "Mudança de nome e gênero",
        299,
        "",
        "Certidão de nascimento ou casamento;Comprovante de endereço;Certidões pedidas pelo cartório",
      ],
      [
        40,
        "Reconhecimento de paternidade",
        199,
        "f",
        "Certidão de nascimento do filho;Documentos dos pais",
      ],
      [
        41,
        "Registro tardio de nascimento",
        249,
        "f",
        "Documentos que você tiver;Dados de duas testemunhas",
      ],
      [
        42,
        "Habilitação de casamento",
        249,
        "",
        "Certidões atualizadas do casal;Dados de duas testemunhas;Regime de bens",
      ],
      [
        43,
        "Conversão de união estável em casamento",
        299,
        "",
        "Certidões atualizadas do casal;Prova da união;Dados de duas testemunhas",
      ],
      [
        44,
        "Averbação de divórcio estrangeiro simples",
        399,
        "",
        "Sentença estrangeira;Apostila;Tradução juramentada;Certidão de casamento",
      ],
      [
        45,
        "Traslado de certidão estrangeira",
        399,
        "",
        "Certidão estrangeira;Apostila;Tradução juramentada",
      ],
    ],
  ],
  [
    "inpi",
    [
      [46, "Busca de marca", 99, "", "Nome ou logotipo;O que você vende ou faz"],
      [
        47,
        "Registro de marca, por classe",
        499,
        "",
        "Nome ou logotipo em boa qualidade;O que você vende ou faz;CNPJ ou prova da atividade",
      ],
      [48, "Resposta a exigência do INPI", 249, "", "Número do processo;Texto da exigência"],
      [49, "Oposição a marca", 490, "A", "Número do processo;Provas de uso da sua marca"],
      [
        50,
        "Defesa contra oposição",
        490,
        "A",
        "Número do processo;Texto da oposição;Provas de uso",
      ],
      [51, "Recurso no INPI", 690, "A", "Número do processo;Decisão do INPI"],
      [52, "Renovação de marca", 299, "", "Número do registro"],
      [53, "Transferência de titular", 349, "", "Número do registro;Contrato de cessão assinado"],
      [54, "Acompanhamento de marca, por ano", 299, "", "Número do processo ou nome da marca"],
      [
        55,
        "Patente de invenção",
        1990,
        "T",
        "Descrição da invenção;Desenhos ou fotos;Nome dos inventores",
      ],
      [56, "Modelo de utilidade", 1490, "T", "Descrição da melhoria;Desenhos ou fotos;Autores"],
      [57, "Desenho industrial", 790, "", "Imagens de todos os lados;Autores"],
      [
        58,
        "Registro de software",
        490,
        "",
        "Nome e autores;Resumo do código-fonte;Data de criação",
      ],
      [59, "Averbação de licença", 790, "", "Contrato de licença;Número do registro"],
      [
        60,
        "Indicação geográfica",
        null,
        "T",
        "Nome do produto e da região;Associação de produtores",
      ],
      [61, "Registro de direito autoral", 249, "", "Obra completa;Dados dos autores"],
      [62, "Domínio .br", 99, "", "Nome desejado;CPF ou CNPJ do titular"],
    ],
  ],
  [
    "dividas",
    [
      [
        63,
        "Notificação extrajudicial",
        149,
        "",
        "Nome e endereço de quem vai receber;O que aconteceu;Contrato ou prova",
      ],
      [64, "Registro de documento", 149, "", "Documento assinado"],
      [
        65,
        "Protesto de título",
        149,
        "",
        "Título, cheque, contrato ou nota;Dados e endereço do devedor",
      ],
      [66, "Cancelamento de protesto", 129, "", "Certidão do protesto;Carta de quitação do credor"],
      [67, "Certidão de protesto", 39.9, "", "Cidade ou estado da pesquisa"],
      [
        68,
        "Contestação de negativação",
        99,
        "f",
        "Consulta que mostra a dívida;Prova de que ela é indevida",
      ],
      [69, "Consignação em banco", 199, "", "Contrato;Valor que você quer pagar;Dados do credor"],
    ],
  ],
  [
    "empresas",
    [
      [
        70,
        "Abertura de empresa",
        499,
        "C",
        "Documentos dos sócios;Endereço e IPTU;Atividades;Capital de cada sócio",
      ],
      [71, "Alteração de empresa", 399, "C", "Contrato social atual;O que vai mudar"],
      [72, "Encerramento de empresa", 499, "C", "Contrato social atual;Situação dos impostos"],
      [
        73,
        "Associação ou fundação",
        690,
        "",
        "Ata de fundação ou lista de fundadores;Objetivo;Endereço",
      ],
      [74, "Registro de ata", 199, "", "Ata assinada;Lista de presença;Edital de convocação"],
      [75, "Autenticação de livros", 199, "C", "Livros digitais ou em papel;CNPJ"],
      [76, "Pacote de certidões negativas", 149, "f", "CNPJ ou CPF;Para que você precisa"],
    ],
  ],
  [
    "orgaos",
    [
      [
        77,
        "Pedido no INSS",
        199,
        "gf",
        "Carteira de trabalho;Laudos, se houver doença;Comprovante de endereço",
      ],
      [
        78,
        "Reclamação em agência reguladora",
        99,
        "f",
        "Protocolo da empresa;Conta ou contrato;Provas",
      ],
      [
        79,
        "Negociação de dívida ativa",
        249,
        "gf",
        "CPF ou CNPJ do devedor;Aviso ou número da dívida",
      ],
      [
        80,
        "Regularização de CPF",
        79,
        "f",
        "Título de eleitor;Certidão de nascimento ou casamento",
      ],
      [
        81,
        "Declaração de imposto de herança ou doação",
        299,
        "",
        "Lista de bens com valores;Documentos das partes",
      ],
      [82, "Guia de imposto na compra de imóvel", 149, "", "Contrato ou proposta;Matrícula;IPTU"],
      [
        83,
        "Transferência de veículo",
        199,
        "",
        "Documento do veículo;Dados do comprador e do vendedor",
      ],
      [84, "Pedido de informação pública", 49, "f", "O que você quer saber;Órgão"],
    ],
  ],
  [
    "familia",
    [
      [
        85,
        "Inventário em cartório",
        690,
        "A",
        "Certidão de óbito;Documentos dos herdeiros;Lista de bens e dívidas;Certidão de testamento",
      ],
      [86, "Partilha de bem esquecido", 390, "A", "Inventário anterior;Documento do bem"],
      [87, "Inventário negativo", 299, "A", "Certidão de óbito;Documentos dos herdeiros"],
      [88, "Nomeação de inventariante", 199, "A", "Certidão de óbito;Documentos dos herdeiros"],
      [
        89,
        "Cessão de direitos de herança",
        249,
        "",
        "Certidão de óbito;Documentos das partes;Lista de bens",
      ],
      [
        90,
        "Divórcio em cartório",
        490,
        "A",
        "Certidão de casamento atualizada;Lista de bens;Documentos dos filhos, se houver",
      ],
      [91, "Separação de fato por escritura", 249, "", "Certidão de casamento atualizada"],
      [
        92,
        "Fim de união estável",
        390,
        "A",
        "Escritura ou prova da união;Lista de bens;Documentos dos filhos, se houver",
      ],
      [
        93,
        "Usucapião em cartório",
        990,
        "A",
        "Provas do tempo de posse;Planta e memorial;Contas e IPTU;Nomes dos vizinhos",
      ],
      [
        94,
        "Adjudicação compulsória",
        790,
        "A",
        "Contrato de compra;Comprovantes de pagamento;Matrícula atualizada",
      ],
    ],
  ],
  [
    "saude",
    [
      [
        95,
        "Cópia de prontuário e exames",
        79.9,
        "f",
        "Nome do hospital ou clínica;Datas de atendimento",
      ],
      [
        96,
        "Cobertura negada pelo plano",
        149,
        "f",
        "Carteirinha;Pedido médico;Negativa por escrito ou protocolo",
      ],
      [97, "Reembolso do plano", 129, "gf", "Notas e recibos;Pedido médico;Resposta do plano"],
      [
        98,
        "Portabilidade de carência",
        149,
        "f",
        "Contrato atual;Três últimos boletos;Plano desejado",
      ],
      [
        99,
        "Reajuste ou cancelamento do plano",
        129,
        "gf",
        "Contrato;Boletos antes e depois;Avisos",
      ],
      [
        100,
        "Medicamento ou tratamento pelo SUS",
        149,
        "f",
        "Cartão SUS;Receita e laudo recentes;Comprovante de endereço",
      ],
      [101, "Tratamento fora do domicílio", 149, "f", "Cartão SUS;Laudo;Encaminhamento"],
      [102, "Importação de medicamento", 149, "f", "Receita;Laudo;Nome e fabricante do produto"],
      [103, "Reclamação em ouvidoria de saúde", 79.9, "f", "O que aconteceu, onde e quando;Provas"],
      [
        104,
        "Denúncia a conselho profissional",
        149,
        "f",
        "Nome do profissional;Relato com datas;Prontuário e provas",
      ],
      [
        105,
        "Organização de provas de erro médico",
        299,
        "",
        "Prontuário;Exames;Notas e recibos;Linha do tempo",
      ],
      [
        106,
        "Regularização de clínica ou consultório",
        690,
        "T",
        "CNPJ;Registro do responsável técnico;Planta ou fotos do local",
      ],
    ],
  ],
  [
    "tributaria",
    [
      [107, "Parcelamento de tributos", 199, "f", "CPF ou CNPJ;Débitos ou avisos"],
      [108, "Restituição ou compensação", 299, "gC", "Comprovantes de pagamento;Declarações"],
      [
        109,
        "Isenção de IR por doença grave",
        299,
        "gf",
        "Laudo médico;Comprovante da aposentadoria ou pensão;Declarações dos últimos 5 anos",
      ],
      [110, "Isenção de IPTU", 199, "gf", "Carnê do IPTU;Prova do motivo da isenção"],
      [111, "Isenção de IPVA", 199, "gf", "Documento do veículo;Laudo ou prova do motivo"],
      [
        112,
        "Isenção na compra de carro PcD",
        349,
        "gf",
        "Laudo;CNH ou dados do condutor;Carro desejado",
      ],
      [113, "Revisão de IPTU", 249, "g", "Carnê do IPTU;Matrícula;Fotos e medidas do imóvel"],
      [114, "Revisão de ITBI ou ITCMD", 249, "g", "Guia ou cobrança;Contrato;Avaliação, se houver"],
      [115, "Malha fina", 249, "gC", "Declaração;Aviso da Receita;Recibos e informes"],
      [
        116,
        "Correção da declaração de IR",
        199,
        "C",
        "Declaração enviada;Documentos do que faltou",
      ],
      [
        117,
        "Pendência que impede certidão negativa",
        249,
        "",
        "CPF ou CNPJ;Relatório de pendências",
      ],
      [
        118,
        "Defesa de auto de infração",
        690,
        "A",
        "Auto de infração;Data em que recebeu;Documentos fiscais",
      ],
      [
        119,
        "Cancelamento de protesto fiscal",
        199,
        "",
        "Certidão do protesto;Comprovante de pagamento",
      ],
      [120, "Entrada ou exclusão do Simples", 299, "C", "CNPJ;Termo de exclusão, se houver"],
      [
        121,
        "Levantamento de tributos pagos a mais",
        null,
        "gC",
        "CNPJ;Declarações dos últimos 5 anos",
      ],
    ],
  ],
  [
    "desportiva",
    [
      [
        122,
        "Bolsa Atleta",
        199,
        "f",
        "Resultados do ano anterior;Declaração do clube e da entidade",
      ],
      [123, "Prestação de contas da bolsa", 149, "f", "Termo de adesão;Comprovantes"],
      [
        124,
        "Projeto na Lei de Incentivo ao Esporte",
        1490,
        "",
        "Estatuto e CNPJ da entidade;Objetivo, público e orçamento",
      ],
      [
        125,
        "Autorização de uso terapêutico",
        199,
        "f",
        "Receita;Laudo e exames;Modalidade e calendário",
      ],
      [
        126,
        "Criação ou regularização de clube",
        890,
        "",
        "Lista de fundadores;Estatuto atual;Endereço",
      ],
      [127, "Registro de academia", 399, "T", "CNPJ;Registro do responsável técnico"],
      [
        128,
        "Registro de contrato de patrocínio ou imagem",
        149,
        "",
        "Contrato assinado pelas partes",
      ],
      [
        129,
        "Documentos de transferência de atleta",
        299,
        "",
        "Contrato atual;Dados dos clubes;Documento do atleta",
      ],
      [130, "Reclamação de ingresso ou evento", 79, "gf", "Ingresso;Comprovante de pagamento"],
      [131, "Processo na Justiça Desportiva", 299, "A", "Súmula ou denúncia;Vídeos;Data da sessão"],
    ],
  ],
  [
    "trabalhista",
    [
      [
        132,
        "Saque ou correção do FGTS",
        129,
        "gf",
        "Carteira de trabalho;Extrato do FGTS;Rescisão",
      ],
      [
        133,
        "Seguro-desemprego: pedido ou recurso",
        129,
        "gf",
        "Rescisão;Requerimento;Motivo da negativa",
      ],
      [134, "Correção da carteira de trabalho", 99, "f", "Carteira digital;Contrato ou holerites"],
      [135, "Denúncia trabalhista", 79, "f", "Nome e endereço da empresa;O que acontece;Provas"],
      [
        136,
        "Mediação no Ministério do Trabalho",
        199,
        "gf",
        "Dados da empresa;Contrato e holerites;O que você pede",
      ],
      [137, "Organização da rescisão", 99, "", "Rescisão;Holerites;Extrato do FGTS;Ponto"],
    ],
  ],
  [
    "previdenciaria",
    [
      [
        138,
        "Correção do cadastro (CNIS)",
        199,
        "f",
        "CNIS;Carteira de trabalho;Holerites ou carnês",
      ],
      [139, "Recurso no INSS", 249, "gf", "Carta de negativa;Laudos ou provas;Cópia do processo"],
      [
        140,
        "Certidão de tempo de contribuição",
        199,
        "f",
        "CNIS;Carteira de trabalho;Órgão de destino",
      ],
      [141, "Revisão de benefício", 249, "gf", "Carta de concessão;CNIS;Provas do que faltou"],
      [142, "BPC/LOAS", 199, "f", "CadÚnico atualizado;Laudos;Renda da família"],
      [
        143,
        "Previdência de servidor",
        299,
        "g",
        "Ficha funcional;Contracheques;Pedido ou negativa",
      ],
    ],
  ],
  [
    "consumidor",
    [
      [144, "Reclamação no Procon", 79, "gf", "Nota ou contrato;Protocolos;Conversas"],
      [
        145,
        "Problema com voo ou bagagem",
        99,
        "gf",
        "Bilhete e cartão de embarque;Recibos;Protocolos",
      ],
      [146, "Cancelamento de contrato ou telefonia", 79, "gf", "Contrato ou conta;Protocolos"],
      [147, "Troca ou devolução de compra", 79, "gf", "Nota ou pedido;Fotos do problema;Conversas"],
      [148, "Cobrança bancária indevida", 129, "gf", "Extratos com a cobrança;Protocolo do banco"],
      [
        149,
        "Consignado não contratado",
        149,
        "gf",
        "Extrato do INSS;Extratos bancários;Protocolos",
      ],
      [
        150,
        "Golpe do Pix",
        129,
        "gf",
        "Comprovante do Pix;Conversas;Boletim de ocorrência;Data e hora",
      ],
      [
        151,
        "Portabilidade de crédito",
        99,
        "f",
        "Contrato e saldo devedor;Proposta do outro banco",
      ],
      [
        152,
        "Renegociação por superendividamento",
        299,
        "gf",
        "Lista de dívidas;Comprovante de renda;Gastos do mês",
      ],
      [153, "Seguro negado", 149, "gf", "Apólice;Aviso do sinistro;Negativa"],
      [154, "Consórcio", 129, "gf", "Contrato;Extrato da cota;Pedido de saída"],
      [155, "Valores esquecidos", 49, "gf", "Conta gov.br em nível prata ou ouro"],
    ],
  ],
  [
    "transito",
    [
      [156, "Defesa prévia de multa", 99, "gf", "Notificação;Documento do veículo;CNH;Provas"],
      [157, "Recurso à Jari", 129, "gf", "Notificação da multa;Defesa anterior;CNH"],
      [158, "Recurso em segunda instância", 129, "gf", "Decisão da Jari;Recurso anterior;CNH"],
      [159, "Defesa na suspensão da CNH", 249, "f", "Notificação;CNH;Histórico de multas"],
      [160, "Indicação de condutor", 59, "f", "Notificação;CNH e assinatura do condutor"],
      [161, "Baixa de veículo", 149, "", "Documento do veículo;Placas e recorte do chassi"],
    ],
  ],
  [
    "ambiental",
    [
      [162, "Cadastro Ambiental Rural", 399, "Tf", "Documento do imóvel;Mapa ou coordenadas"],
      [163, "Licença ambiental simples", 990, "T", "CNPJ;Atividade;Endereço e planta"],
      [164, "Outorga de água", 490, "T", "Documento do imóvel;Vazão e uso;Coordenadas"],
      [
        165,
        "Defesa de auto ambiental",
        490,
        "g",
        "Auto de infração;Data em que recebeu;Licenças e fotos",
      ],
      [166, "Declaração de ITR", 199, "C", "CAFIR ou NIRF;Área e uso do imóvel"],
      [167, "Regularização de posse rural", 690, "f", "Provas da posse;Mapa;CCIR, se houver"],
    ],
  ],
  [
    "condominio",
    [
      [168, "Registro de convenção ou regimento", 299, "", "Convenção assinada;Ata de aprovação"],
      [169, "Notificação a condômino", 149, "", "Convenção;O que aconteceu;Unidade"],
      [
        170,
        "Cobrança amigável de cotas",
        149,
        "g",
        "Planilha de atrasos;Convenção;Dados do devedor",
      ],
      [171, "Eleição e registro de síndico", 199, "", "Ata;Edital;Lista de presença"],
    ],
  ],
  [
    "digital",
    [
      [172, "Acesso ou exclusão de dados", 79, "f", "Nome da empresa;Seu cadastro ou e-mail usado"],
      [173, "Reclamação na ANPD", 99, "f", "Pedido feito à empresa;Resposta ou prazo vencido"],
      [174, "Recuperação de conta", 99, "f", "Rede e usuário;E-mail e telefone antigos;Prints"],
      [
        175,
        "Pedido de remoção de conteúdo",
        149,
        "f",
        "Endereço do conteúdo;Prints;Por que deve sair",
      ],
      [176, "Preservação de prova digital", 99, "", "Endereço, conversa ou arquivo"],
    ],
  ],
  [
    "educacao",
    [
      [177, "Diploma atrasado", 149, "f", "Comprovante de conclusão;Protocolo do pedido"],
      [
        178,
        "Revalidação de diploma estrangeiro",
        490,
        "",
        "Diploma e histórico;Apostila;Tradução;Programa das matérias",
      ],
      [179, "Fies ou Prouni", 149, "f", "Contrato ou inscrição;Mensagem de erro ou negativa"],
      [180, "Matrícula ou transferência", 129, "f", "Histórico;Pedido e resposta da escola"],
      [181, "Recurso em concurso", 199, "", "Edital;Resultado;Prazo do recurso"],
      [
        182,
        "Licença, verba ou abono de servidor",
        199,
        "g",
        "Ficha funcional;Contracheques;Lei ou norma",
      ],
      [183, "Defesa em processo disciplinar", 490, "A", "Portaria;Citação;Documentos do processo"],
    ],
  ],
  [
    "migracao",
    [
      [
        184,
        "Autorização de residência",
        690,
        "",
        "Passaporte;Certidões;Antecedentes criminais;Motivo da residência",
      ],
      [185, "Renovação do registro migratório", 299, "", "CRNM;Passaporte;Comprovante de endereço"],
      [
        186,
        "Naturalização",
        790,
        "f",
        "CRNM;Comprovante de residência;Prova de português;Antecedentes",
      ],
      [187, "Documentos para outra cidadania", 990, "", "Certidões da família;País e parentesco"],
      [188, "Documentos para visto", 399, "", "Passaporte;Destino e motivo;Renda e vínculos"],
      [189, "Alistamento e reservista", 99, "f", "Certidão de nascimento;Comprovante de endereço"],
      [190, "Pensão militar", 299, "g", "Certidão de óbito;Título do militar;Prova do parentesco"],
      [191, "Título e quitação eleitoral", 59, "f", "Comprovante de endereço;Título, se houver"],
    ],
  ],
  [
    "outros",
    [
      [192, "Carteira PcD ou passe livre", 99, "f", "Laudo;Foto;Comprovante de renda"],
      [193, "Carteira da pessoa autista", 99, "f", "Laudo com CID;Foto;Dados do responsável"],
      [
        194,
        "Credencial de estacionamento",
        79,
        "f",
        "Laudo ou prova da idade;Comprovante de endereço",
      ],
      [195, "Registro em conselho profissional", 149, "", "Diploma;Foto;Comprovante de endereço"],
      [
        196,
        "Notificação e devolução de imóvel alugado",
        149,
        "",
        "Contrato;Fotos ou vistoria;Contas",
      ],
      [197, "Revisão amigável de aluguel", 149, "g", "Contrato;Recibos;Anúncios parecidos"],
      [
        198,
        "Mediação em cartório ou câmara",
        349,
        "",
        "Dados da outra parte;O que está em discussão",
      ],
      [199, "Cobrança amigável", 149, "g", "Contrato ou prova da dívida;Dados do devedor"],
      [200, "Pedido em órgão fora da lista", null, "g", "Órgão e pedido;Documentos que você tem"],
      [
        206,
        "Acompanhar caso de outro profissional por 90 dias",
        99,
        "",
        "Número do processo ou protocolo;Nome do órgão ou cartório;Contrato ou procuração, se tiver",
      ],
    ],
  ],
  [
    "leiloes",
    [
      [201, "Assessoria em leilão", 0, "l", "Edital ou endereço do lote;Valor máximo do lance"],
      [
        202,
        "Participação em licitação",
        0,
        "o",
        "Edital;Contrato social;Certidões negativas;Atestados de capacidade",
      ],
      [203, "Venda de outros bens", 0, "v", "Fotos e descrição;Documento do bem;Preço desejado"],
      [204, "Relatório do lote, simples", 149, "", "Edital ou endereço do lote"],
      [
        205,
        "Relatório do lote, completo",
        349,
        "",
        "Edital ou endereço do lote;Matrícula, se você tiver",
      ],
    ],
  ],
];

/** Caso feito fora daqui: a equipe acompanha e avisa, sem assumir a defesa. */
export const EXTERNAL_CASE_KEY = "s206";

const BASE: Record<string, [ShareBase, number]> = {
  g: ["gain", 1_000],
  p: ["property", 100],
  l: ["auction", 500],
  o: ["tender", 500],
  v: ["sale", 500],
};
/** Serviço mais longo de preparar dá mais dias à equipe. */
const dueDays = (reais: number | null) => (reais === null || reais >= 390 ? 10 : 5);

export const FILING_CATALOG: FilingSeed[] = rows.flatMap(([groupKey, items]) =>
  items.map(([number, name, reais, marks, documents]) => {
    const professional: FilingProfessional = marks.includes("A")
      ? "advogado"
      : marks.includes("C")
        ? "contador"
        : marks.includes("T")
          ? "tecnico"
          : "none";
    const [shareBase, shareBps] = BASE[[...marks].find((mark) => mark in BASE) ?? ""] ?? [
      "none" as const,
      // Guardado e desligado: basta o Admin escolher a base para começar a valer.
      professional === "advogado" ? 0 : 1_000,
    ];
    return {
      key: `s${String(number).padStart(3, "0")}`,
      number,
      groupKey,
      name,
      fixedCents: reais === null ? null : Math.round(reais * 100),
      shareBps,
      shareBase,
      minCents: shareBase === "property" ? 34_900 : null,
      capCents: shareBase === "property" ? 490_000 : null,
      professional,
      freeOfficial: marks.includes("f"),
      dueDays: dueDays(reais),
      documents: [ID, ...documents.split(";")],
    };
  }),
);
