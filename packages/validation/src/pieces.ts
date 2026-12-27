/**
 * Peças do criador de petições. Cada tipo tem um roteiro de escrita, e cada peça acrescenta o que é
 * só dela. A pessoa vê e muda o roteiro; as travas de segurança ficam no servidor.
 */
export const PIECE_GROUPS = {
  civel: "Cível",
  recursos: "Recursos",
  execucao: "Execução e cumprimento",
  familia: "Família e sucessões",
  consumidor: "Consumidor e bancário",
  imobiliario: "Imobiliário e condomínio",
  empresarial: "Empresarial",
  trabalhista: "Trabalhista",
  previdenciario: "Previdenciário",
  criminal: "Criminal",
  tributario: "Tributário",
  publico: "Administrativo e público",
  constitucional: "Ações constitucionais",
  maritimo: "Marítimo e portuário",
  aeronautico: "Aeronáutico",
  ambiental: "Ambiental",
  minerario: "Minerário",
  energia: "Energia, petróleo e telecomunicações",
  agrario: "Agrário e rural",
  eleitoral: "Eleitoral",
  militar: "Militar",
  desportivo: "Desportivo",
  digital: "Digital e LGPD",
  intelectual: "Propriedade intelectual",
  internacional: "Internacional e migração",
  humanos: "Direitos humanos",
  medico: "Médico e da saúde",
  infancia: "Infância e juventude",
  contas: "Tribunais de contas",
  extrajudicial: "Extrajudicial",
  contratos: "Contratos e documentos",
  andamento: "Andamento do processo",
} as const;
export type PieceGroup = keyof typeof PIECE_GROUPS;

type Kind =
  | "inicial"
  | "defesa"
  | "recurso"
  | "contrarrazoes"
  | "simples"
  | "constitucional"
  | "contrato"
  | "extrajudicial"
  | "parecer";

const COMMON =
  "Use só os fatos informados. Linguagem clara e formal, parágrafos curtos, sem repetir argumento.";
const GUIDE: Record<Kind, string> = {
  inicial: `Escreva a peça completa nesta ordem:
1. Endereçamento e qualificação das partes.
2. Preliminares e pedidos de urgência ou de gratuidade, se os fatos pedirem.
3. Fatos em ordem de data, cada um ligado à prova que existe.
4. Fundamentos: a regra que se aplica e por que ela serve a estes fatos.
5. Pedidos numerados, certos e determinados.
6. Provas, valor da causa, local, data e assinatura.`,
  defesa: `Escreva a peça completa nesta ordem:
1. Endereçamento, número do processo e partes.
2. Resumo do que a outra parte alega.
3. Tempestividade e preliminares cabíveis.
4. Mérito: responda cada fato e cada pedido, um por um. Diga o que é negado e o que não é provado.
5. Pedidos numerados, provas, local, data e assinatura.`,
  recurso: `Escreva a folha de interposição e as razões:
1. Decisão atacada, data da intimação, prazo e preparo.
2. Cabimento e demais requisitos deste recurso.
3. Resumo do processo.
4. Erro da decisão, ponto por ponto, com o trecho atacado.
5. Pedido de efeito suspensivo ou ativo, se couber.
6. Pedido final de reforma ou anulação, local, data e assinatura.`,
  contrarrazoes: `Escreva a peça completa nesta ordem:
1. Endereçamento, processo e partes.
2. Motivos para o recurso não ser conhecido, se houver.
3. Resposta a cada argumento do recurso.
4. Por que a decisão deve ser mantida.
5. Pedido final, local, data e assinatura.`,
  simples: `Escreva uma petição curta:
1. Endereçamento, processo e partes.
2. O que aconteceu, em poucas linhas.
3. O que se pede e por quê.
4. Local, data e assinatura.`,
  constitucional: `Escreva a peça completa nesta ordem:
1. Endereçamento, partes e autoridade ou órgão responsável.
2. Cabimento e prova já existente.
3. Fatos em ordem de data.
4. Direito violado e por que o ato é ilegal.
5. Pedido de liminar com urgência explicada.
6. Pedidos finais, local, data e assinatura.`,
  contrato: `Escreva o documento completo em cláusulas numeradas:
1. Partes e objeto.
2. Obrigações de cada lado, preço, prazo e forma de pagamento.
3. Garantias, multa, rescisão e proteção de dados, quando fizerem sentido.
4. Solução de conflitos, foro, local, data, assinaturas e testemunhas.`,
  extrajudicial: `Escreva o documento completo:
1. Quem envia, quem recebe e a referência.
2. Fatos em ordem de data.
3. O que se pede, com prazo de resposta.
4. Documentos anexos, local, data e assinatura.`,
  parecer: `Escreva o parecer completo:
1. Consulta e fatos considerados.
2. Questões a responder.
3. Análise de cada questão, com argumentos a favor e contra.
4. Riscos e conclusão objetiva.`,
};

export const PIECE_KINDS = {
  initial_petition: "Petição inicial ou ação",
  defense: "Defesa",
  motion: "Petição no processo",
  appeal: "Recurso",
  contract: "Contrato",
  administrative_request: "Requerimento a órgão",
  notice: "Notificação",
  legal_opinion: "Parecer",
  other: "Outro documento",
} as const;
type DraftType =
  | "initial_petition"
  | "defense"
  | "reply"
  | "motion"
  | "appeal"
  | "counter_arguments"
  | "legal_opinion"
  | "administrative_request"
  | "contract"
  | "notice"
  | "power_of_attorney"
  | "declaration"
  | "settlement"
  | "other";
const DRAFT_TYPE: Record<Kind, DraftType> = {
  inicial: "initial_petition",
  defesa: "defense",
  recurso: "appeal",
  contrarrazoes: "counter_arguments",
  simples: "motion",
  constitucional: "initial_petition",
  contrato: "contract",
  extrajudicial: "notice",
  parecer: "legal_opinion",
};

/** Nome, e o que só esta peça pede depois da barra. `~` no começo troca o tipo da minuta. */
const LIST: Record<PieceGroup, Partial<Record<Kind, string[]>>> = {
  civel: {
    inicial: [
      "Petição inicial (procedimento comum)|Diga o interesse ou não em audiência de conciliação.",
      "Ação de cobrança|Mostre a dívida, o vencimento e a memória do cálculo.",
      "Ação de indenização por danos morais|Separe o fato, o dano e a ligação entre eles.",
      "Ação de indenização por danos materiais|Liste cada prejuízo com valor e comprovante.",
      "Ação de obrigação de fazer|Peça prazo e multa por atraso.",
      "Ação de obrigação de não fazer|Descreva a conduta a impedir e peça multa.",
      "Ação monitória|Aponte a prova escrita sem força de título executivo.",
      "Ação declaratória de inexistência de débito|Peça a retirada de restrição de crédito, se houver.",
      "Ação de rescisão contratual|Diga quem descumpriu, o quê e as consequências pedidas.",
      "Ação de revisão contratual|Aponte a cláusula, o valor correto e o valor incontroverso.",
      "Ação de consignação em pagamento|Explique a recusa e peça o depósito.",
      "Ação de exigir contas|Mostre a relação que obriga a prestar contas.",
      "Ação de anulação de negócio jurídico|Aponte o vício e quando foi descoberto.",
      "Ação de reparação por acidente de trânsito|Inclua local, dinâmica, danos e orçamentos.",
      "Ação de responsabilidade civil médica|Separe o que foi feito, o que se esperava e o dano.",
      "Ação contra plano de saúde|Peça urgência com base no relatório médico informado.",
      "Produção antecipada de provas|Explique por que a prova não pode esperar.",
      "Tutela antecipada antecedente|Indique o pedido final e o prazo para completar a inicial.",
      "Tutela cautelar antecedente|Diga qual ação principal será proposta.",
      "Ação rescisória|Aponte a hipótese, o trânsito em julgado, o prazo e o depósito.",
      "Embargos de terceiro|Mostre a posse ou a propriedade do bem atingido.",
      "Oposição|Explique o direito próprio sobre a coisa disputada.",
      "Petição inicial no Juizado Especial Cível|Seja simples e confira o limite de valor.",
    ],
    defesa: [
      "Contestação cível|Inclua a impugnação ao valor da causa e à gratuidade, se couber.",
      "Contestação com reconvenção|Abra um capítulo próprio para a reconvenção, com valor da causa.",
      "Contestação no Juizado Especial|Inclua o pedido contraposto, se couber.",
      "~reply Réplica à contestação|Rebata preliminares, documentos novos e cada tese da defesa.",
      "Resposta à reconvenção|Responda só aos fatos da reconvenção.",
    ],
  },
  recursos: {
    recurso: [
      "Apelação cível",
      "Agravo de instrumento|Aponte a hipótese de cabimento e liste as peças do instrumento.",
      "Agravo interno|Ataque todos os fundamentos da decisão do relator.",
      "Embargos de declaração|Aponte a omissão, a contradição, a obscuridade ou o erro material, com o trecho.",
      "Recurso especial|Trate de prequestionamento, relevância da questão federal e de que não se discute prova.",
      "Recurso extraordinário|Trate de prequestionamento e de repercussão geral em tópico próprio.",
      "Agravo em recurso especial|Ataque cada motivo da decisão que barrou o recurso.",
      "Agravo em recurso extraordinário|Ataque cada motivo da decisão que barrou o recurso.",
      "Recurso ordinário constitucional",
      "Recurso adesivo|Mostre a derrota de ambas as partes.",
      "Recurso inominado (Juizado Especial)",
      "Embargos de divergência|Compare os casos em tabela.",
      "Pedido de uniformização de interpretação|Compare as decisões divergentes.",
      "Reclamação ao tribunal|Aponte a decisão desrespeitada.",
      "Pedido de efeito suspensivo",
    ],
    contrarrazoes: [
      "Contrarrazões de apelação",
      "Contrarrazões de recurso especial",
      "Contrarrazões de recurso extraordinário",
      "Contrarrazões de recurso inominado",
      "Contraminuta de agravo de instrumento",
      "Resposta a embargos de declaração",
    ],
    parecer: [
      "~motion Memoriais para julgamento|Faça no máximo duas páginas, com os pontos decisivos.",
      "~other Roteiro de sustentação oral|Divida por minuto e termine com o pedido.",
    ],
  },
  execucao: {
    inicial: [
      "Execução de título extrajudicial|Descreva o título e a memória do cálculo.",
      "Execução de alimentos|Separe as prestações por rito.",
      "Cumprimento de sentença|Inclua a memória do cálculo e o pedido de penhora on-line.",
      "Cumprimento provisório de sentença|Trate da caução, se for o caso.",
      "Cumprimento de sentença contra a Fazenda Pública|Peça precatório ou requisição de pequeno valor.",
      "Liquidação de sentença",
      "Incidente de desconsideração da personalidade jurídica|Aponte fatos concretos de abuso.",
      "Habilitação de crédito",
    ],
    defesa: [
      "Embargos à execução|Inclua o valor que se entende correto, se alegar excesso.",
      "Impugnação ao cumprimento de sentença|Inclua o cálculo, se alegar excesso.",
      "Exceção de pré-executividade|Use só o que se prova de imediato.",
      "Impugnação à penhora|Mostre por que o bem não pode ser penhorado.",
      "Impugnação aos cálculos|Compare os cálculos em tabela.",
    ],
    simples: [
      "Pedido de penhora on-line",
      "Pedido de pesquisa de bens",
      "Pedido de penhora de imóvel",
      "Pedido de adjudicação",
      "Pedido de alienação em leilão",
      "Pedido de substituição de penhora",
      "Pedido de expedição de alvará",
    ],
  },
  familia: {
    inicial: [
      "Divórcio consensual|Trate de guarda, convivência, alimentos, nome e partilha.",
      "Divórcio litigioso|Trate de guarda, convivência, alimentos, nome e partilha.",
      "Reconhecimento e dissolução de união estável",
      "Ação de alimentos|Mostre necessidade e possibilidade e peça valor provisório.",
      "Alimentos gravídicos",
      "Revisional de alimentos|Compare a situação de antes e a de agora.",
      "Exoneração de alimentos",
      "Oferta de alimentos",
      "Guarda e convivência|Coloque o interesse da criança no centro.",
      "Regulamentação de visitas",
      "Investigação de paternidade",
      "Negatória de paternidade",
      "Adoção",
      "Tutela de criança ou adolescente",
      "Curatela|Descreva os limites da medida.",
      "Tomada de decisão apoiada",
      "Partilha de bens",
      "Inventário judicial|Liste herdeiros, bens e dívidas em tabela.",
      "Arrolamento de bens",
      "Alvará judicial para levantamento de valores",
      "Abertura e registro de testamento",
      "Anulação de testamento",
      "Petição de herança",
      "Sobrepartilha",
      "Medida protetiva de urgência|Descreva o risco atual e as medidas pedidas.",
      "Retificação de registro civil",
    ],
    defesa: [
      "Contestação em ação de alimentos",
      "Contestação em divórcio",
      "Contestação em ação de guarda",
      "Impugnação às primeiras declarações",
    ],
    simples: ["Primeiras declarações no inventário|Use tabela de herdeiros, bens e dívidas."],
  },
  consumidor: {
    inicial: [
      "Ação por cobrança indevida|Trate da devolução em dobro.",
      "Ação por negativação indevida",
      "Ação por produto com defeito",
      "Ação por serviço mal prestado",
      "Ação por atraso ou cancelamento de voo",
      "Ação por fraude bancária ou golpe do Pix|Descreva horários, valores e o contato com o banco.",
      "Ação por empréstimo não contratado",
      "Ação revisional de financiamento|Compare as taxas em tabela.",
      "Busca e apreensão em alienação fiduciária",
      "Repactuação de dívidas por superendividamento|Apresente renda, despesas, dívidas e plano.",
      "Ação contra seguradora por negativa de cobertura",
      "Ação por falha de energia, água ou telefonia",
      "Ação por compra não entregue",
    ],
    defesa: [
      "Contestação em ação de consumo",
      "Contestação em busca e apreensão",
      "Contestação de instituição financeira",
    ],
  },
  imobiliario: {
    inicial: [
      "Usucapião judicial|Trate do tempo, do tipo de posse e dos confrontantes.",
      "Reintegração de posse|Diga a data da perda da posse.",
      "Manutenção de posse",
      "Interdito proibitório",
      "Ação reivindicatória",
      "Imissão na posse",
      "Despejo por falta de pagamento|Junte o cálculo do débito.",
      "Despejo por fim do contrato",
      "Ação renovatória de locação comercial|Confira o prazo e os requisitos.",
      "Revisional de aluguel",
      "Adjudicação compulsória",
      "Distrato e devolução de valores de imóvel na planta",
      "Atraso na entrega de imóvel",
      "Extinção de condomínio",
      "Divisão e demarcação de terras",
      "Nunciação de obra nova",
      "Cobrança de cota de condomínio",
      "Anulação de assembleia de condomínio",
      "Anulação de leilão extrajudicial",
      "Dúvida registral",
    ],
    defesa: ["Contestação em despejo", "Contestação em ação possessória", "Defesa em usucapião"],
  },
  empresarial: {
    inicial: [
      "Recuperação judicial|Liste os documentos obrigatórios e as causas da crise.",
      "Homologação de recuperação extrajudicial",
      "Pedido de falência",
      "Autofalência",
      "Dissolução parcial de sociedade com apuração de haveres",
      "Exclusão de sócio",
      "Ação de responsabilidade de administrador",
      "Ação por uso indevido de marca",
      "Ação por concorrência desleal",
      "Ação de nulidade de marca ou patente",
      "Execução de duplicata ou cheque",
    ],
    defesa: [
      "Contestação em pedido de falência",
      "Impugnação de crédito na recuperação",
      "Objeção ao plano de recuperação",
    ],
  },
  trabalhista: {
    inicial: [
      "Reclamação trabalhista|Peça cada verba com valor estimado e reflexos.",
      "Reclamação trabalhista de rito sumaríssimo",
      "Reclamação de reconhecimento de vínculo",
      "Reclamação com pedido de rescisão indireta",
      "Reclamação por acidente ou doença do trabalho",
      "Reclamação por assédio moral ou sexual",
      "Reclamação de empregado doméstico",
      "Homologação de acordo extrajudicial trabalhista",
      "Inquérito para apuração de falta grave",
      "Ação de consignação em pagamento trabalhista",
      "Ação de cumprimento de norma coletiva",
      "Tutela inibitória trabalhista",
    ],
    defesa: [
      "Contestação trabalhista|Impugne cada pedido e cada valor.",
      "Contestação com reconvenção trabalhista",
      "~reply Réplica trabalhista",
      "Exceção de incompetência territorial",
      "Embargos à execução trabalhista",
      "Impugnação à sentença de liquidação",
    ],
    recurso: [
      "Recurso ordinário trabalhista",
      "Recurso de revista|Trate da transcendência e transcreva o trecho atacado.",
      "Agravo de instrumento em recurso de revista",
      "Agravo de petição|Delimite as matérias e os valores.",
      "Embargos de declaração trabalhistas",
      "Embargos ao TST",
    ],
    contrarrazoes: [
      "Contrarrazões de recurso ordinário trabalhista",
      "Contrarrazões de recurso de revista",
    ],
  },
  previdenciario: {
    inicial: [
      "Aposentadoria por idade|Use tabela de vínculos e contribuições.",
      "Aposentadoria por tempo de contribuição|Compare as regras de transição.",
      "Aposentadoria especial|Liste a exposição por período e o PPP.",
      "Aposentadoria por incapacidade permanente",
      "Auxílio por incapacidade temporária",
      "Auxílio-acidente",
      "BPC para pessoa idosa|Mostre a renda e as pessoas da casa.",
      "BPC para pessoa com deficiência|Mostre os impedimentos e a renda da casa.",
      "Pensão por morte",
      "Salário-maternidade",
      "Aposentadoria rural|Liste o início de prova material por ano.",
      "Revisão de benefício|Compare o valor pago e o devido.",
      "Restabelecimento de benefício",
      "Concessão com reafirmação da data de entrada",
      "Averbação de tempo de contribuição",
      "Aposentadoria da pessoa com deficiência",
    ],
    recurso: ["Recurso inominado previdenciário"],
    extrajudicial: [
      "~administrative_request Requerimento administrativo ao INSS",
      "~administrative_request Recurso ao Conselho de Recursos da Previdência",
      "~administrative_request Cumprimento de exigência do INSS",
    ],
  },
  criminal: {
    inicial: [
      "Queixa-crime|Confira o prazo e a procuração com poderes especiais.",
      "Representação criminal",
      "Notícia-crime",
      "Revisão criminal",
    ],
    constitucional: [
      "Habeas corpus|Descreva o constrangimento e peça liminar.",
      "Habeas corpus preventivo",
    ],
    defesa: [
      "Resposta à acusação|Separe preliminares, absolvição sumária e testemunhas.",
      "Defesa prévia na Lei de Drogas",
      "Alegações finais em memoriais|Trate de provas, tese principal e teses menores.",
      "Defesa no júri: alegações da primeira fase",
      "Resposta em procedimento da Lei Maria da Penha",
    ],
    recurso: [
      "Apelação criminal",
      "Recurso em sentido estrito",
      "Agravo em execução penal",
      "Embargos infringentes e de nulidade",
      "Embargos de declaração criminais",
      "Recurso ordinário em habeas corpus",
    ],
    contrarrazoes: ["Contrarrazões de apelação criminal"],
    simples: [
      "Pedido de liberdade provisória",
      "Relaxamento de prisão em flagrante",
      "Revogação de prisão preventiva",
      "Substituição por prisão domiciliar",
      "Progressão de regime",
      "Livramento condicional",
      "Remição de pena",
      "Indulto ou comutação",
      "Restituição de coisa apreendida",
      "Pedido de acordo de não persecução penal",
      "Habilitação como assistente de acusação",
      "Reabilitação criminal",
      "Pedido de vista de inquérito",
    ],
  },
  tributario: {
    inicial: [
      "Ação anulatória de débito fiscal",
      "Ação declaratória de inexistência de relação tributária",
      "Repetição de indébito|Use tabela com cada pagamento.",
      "Isenção de imposto de renda por doença grave",
      "Ação de consignação tributária",
    ],
    constitucional: ["Mandado de segurança tributário"],
    defesa: ["Embargos à execução fiscal", "Exceção de pré-executividade fiscal"],
    extrajudicial: [
      "~administrative_request Impugnação administrativa de auto de infração",
      "~administrative_request Recurso administrativo tributário",
      "~administrative_request Pedido de restituição ou compensação",
      "~administrative_request Pedido de isenção de IPVA ou IPTU",
    ],
  },
  publico: {
    inicial: [
      "Ação contra o Estado por responsabilidade civil",
      "Ação de fornecimento de medicamento|Use o relatório médico e a negativa informados.",
      "Ação de servidor público por verbas",
      "Anulação de ato administrativo",
      "Anulação de questão ou de etapa de concurso",
      "Nomeação em concurso público",
      "Desapropriação indireta",
      "Anulação de multa de trânsito",
      "Ação por falta de vaga em creche",
      "Ação civil pública",
    ],
    defesa: [
      "Defesa em ação de improbidade",
      "~administrative_request Defesa em processo administrativo disciplinar",
      "~administrative_request Defesa prévia de multa de trânsito",
      "~administrative_request Defesa em processo de licitação",
    ],
    recurso: [
      "~administrative_request Recurso à JARI",
      "~administrative_request Recurso administrativo",
      "~administrative_request Recurso em concurso público",
      "~administrative_request Recurso em licitação",
    ],
    extrajudicial: [
      "~administrative_request Pedido de acesso à informação",
      "~administrative_request Impugnação de edital de licitação",
      "~administrative_request Representação ao tribunal de contas",
      "~administrative_request Requerimento a órgão público",
    ],
  },
  constitucional: {
    constitucional: [
      "Mandado de segurança|Trate do prazo, do direito líquido e certo e da autoridade.",
      "Mandado de segurança coletivo",
      "Habeas data|Mostre a recusa do órgão.",
      "Mandado de injunção",
      "Ação popular|Mostre o título de eleitor e o ato lesivo.",
      "Ação direta de inconstitucionalidade|Trate da legitimidade e da norma atacada.",
      "Arguição de descumprimento de preceito fundamental|Trate da falta de outro meio eficaz.",
    ],
  },
  maritimo: {
    inicial: [
      "Ação de indenização por avaria de carga marítima|Trate de conhecimento de embarque, vistoria, protesto e prazo.",
      "Ação de cobrança de sobre-estadia de contêiner|Junte o termo de devolução e a memória dos dias.",
      "Ação de cobrança de frete marítimo",
      "Ação por falta ou extravio de carga",
      "Ação de regulação de avaria grossa|Separe avaria grossa de avaria simples.",
      "Ação de indenização por abalroação|Use a conclusão do Tribunal Marítimo, se informada.",
      "Arresto de embarcação|Mostre o crédito, o risco de saída e a localização do navio.",
      "Ação de ressarcimento de seguradora por sinistro marítimo",
      "Ação sobre contrato de afretamento",
      "Ação de salvamento e assistência marítima",
      "Reclamação trabalhista de marítimo ou tripulante",
      "Reclamação trabalhista de portuário avulso",
      "Ação contra operador portuário por dano à carga",
    ],
    defesa: [
      "Contestação em cobrança de sobre-estadia",
      "Contestação em avaria de carga",
      "Defesa no Tribunal Marítimo",
    ],
    recurso: ["Embargos de nulidade ou infringentes no Tribunal Marítimo"],
    simples: [
      "Protesto marítimo judicial|Descreva o fato da navegação e a data.",
      "Pedido de vistoria judicial de embarcação",
    ],
    extrajudicial: [
      "Carta de protesto por avaria de carga|Reserve direitos e fixe prazo.",
      "~administrative_request Defesa em auto de infração da ANTAQ",
      "~administrative_request Requerimento à Capitania dos Portos",
      "~administrative_request Defesa em auto de infração aduaneiro no porto",
    ],
    contrato: [
      "Contrato de afretamento por viagem",
      "Contrato de afretamento por tempo",
      "Contrato de operação portuária",
      "Contrato de arrendamento portuário (minuta)",
    ],
  },
  aeronautico: {
    inicial: [
      "Ação por extravio de bagagem|Trate de voo nacional ou internacional e do limite aplicável.",
      "Ação por overbooking ou preterição de embarque",
      "Ação de indenização por acidente aéreo",
      "Ação por avaria de carga aérea",
      "Busca e apreensão de aeronave",
      "Ação sobre arrendamento de aeronave",
    ],
    defesa: ["Contestação de companhia aérea"],
    extrajudicial: [
      "~administrative_request Defesa em auto de infração da ANAC",
      "~administrative_request Requerimento ao Registro Aeronáutico Brasileiro",
    ],
    contrato: ["Contrato de arrendamento de aeronave", "Contrato de compra e venda de aeronave"],
  },
  ambiental: {
    inicial: [
      "Ação anulatória de auto de infração ambiental",
      "Ação de reparação de dano ambiental",
      "Ação contra embargo de área",
      "Ação sobre licença ambiental negada ou atrasada",
    ],
    constitucional: ["Mandado de segurança em matéria ambiental"],
    defesa: ["Contestação em ação civil pública ambiental", "Defesa em ação penal ambiental"],
    extrajudicial: [
      "~administrative_request Defesa administrativa de auto de infração ambiental",
      "~administrative_request Recurso administrativo ambiental",
      "~administrative_request Pedido de conversão de multa ambiental",
      "~administrative_request Pedido de licenciamento ambiental",
      "~settlement Minuta de termo de ajustamento de conduta ambiental",
    ],
  },
  minerario: {
    inicial: [
      "Ação de renda e indenização ao dono do solo por mineração",
      "Ação anulatória de ato da ANM",
      "Ação possessória em área de mineração",
    ],
    extrajudicial: [
      "~administrative_request Requerimento de pesquisa mineral",
      "~administrative_request Requerimento de lavra",
      "~administrative_request Defesa em auto de infração da ANM",
      "~administrative_request Defesa em cobrança de CFEM",
    ],
    contrato: ["Contrato de cessão de direito minerário", "Contrato de arrendamento de lavra"],
  },
  energia: {
    inicial: [
      "Ação por suspensão indevida de energia",
      "Ação sobre cobrança de recuperação de consumo",
      "Ação sobre atraso de conexão de energia solar",
      "Ação sobre contrato no mercado livre de energia",
      "Ação sobre participação em petróleo e gás",
      "Ação sobre instalação de antena ou torre",
    ],
    extrajudicial: [
      "~administrative_request Reclamação à ANEEL",
      "~administrative_request Defesa em processo da ANP",
      "~administrative_request Defesa em processo da ANATEL",
    ],
    contrato: [
      "Contrato de compra e venda de energia",
      "Contrato de locação de telhado para energia solar",
    ],
  },
  agrario: {
    inicial: [
      "Ação de retomada de imóvel arrendado",
      "Ação de indenização por benfeitorias rurais",
      "Ação de prorrogação de dívida rural",
      "Ação de preferência do arrendatário",
      "Usucapião rural",
      "Ação contra desapropriação para reforma agrária",
      "Execução de cédula de produto rural",
    ],
    contrato: [
      "Contrato de arrendamento rural",
      "Contrato de parceria agrícola",
      "Contrato de parceria pecuária",
      "Contrato de integração vertical",
      "Cédula de produto rural (minuta)",
    ],
  },
  eleitoral: {
    inicial: [
      "Ação de investigação judicial eleitoral|Trate do abuso, da gravidade e das provas.",
      "Ação de impugnação de mandato eletivo|Confira o prazo e trate do segredo de justiça.",
      "Impugnação de registro de candidatura|Confira o prazo.",
      "Representação por propaganda irregular",
      "Representação por captação ilícita de voto",
      "Representação por conduta vedada",
      "Representação por pesquisa eleitoral irregular",
      "Pedido de direito de resposta|Transcreva a ofensa e a resposta pretendida.",
      "Ação de perda de mandato por infidelidade partidária",
    ],
    defesa: [
      "Defesa em ação de investigação judicial eleitoral",
      "Contestação à impugnação de registro",
      "Defesa em representação por propaganda",
      "Defesa em prestação de contas eleitorais",
    ],
    recurso: [
      "Recurso eleitoral",
      "Recurso especial eleitoral",
      "Recurso ordinário eleitoral",
      "Recurso contra expedição de diploma",
    ],
    simples: [
      "Pedido de registro de candidatura",
      "Prestação de contas eleitorais",
      "Pedido de quitação eleitoral",
      "Consulta à Justiça Eleitoral",
    ],
  },
  militar: {
    inicial: [
      "Ação de reforma militar por doença",
      "Ação de reintegração de militar",
      "Ação de promoção em ressarcimento de preterição",
      "Ação de pensão militar",
      "Ação de anulação de licenciamento militar",
    ],
    constitucional: ["Habeas corpus na Justiça Militar"],
    defesa: [
      "Defesa prévia na Justiça Militar",
      "Alegações escritas na Justiça Militar",
      "~administrative_request Defesa em conselho de disciplina ou justificação",
      "~administrative_request Defesa em processo disciplinar militar",
    ],
    recurso: [
      "Apelação ao Superior Tribunal Militar",
      "Embargos no Superior Tribunal Militar",
      "~administrative_request Recurso disciplinar militar",
    ],
  },
  desportivo: {
    inicial: [
      "Ação de atleta por salários e direito de imagem",
      "Ação de rescisão indireta de contrato de atleta",
      "Ação sobre cláusula indenizatória desportiva",
      "Ação sobre direito de arena",
    ],
    defesa: [
      "~administrative_request Defesa na Justiça Desportiva",
      "~administrative_request Defesa em caso de doping",
    ],
    recurso: [
      "~administrative_request Recurso voluntário ao STJD",
      "~administrative_request Pedido de efeito suspensivo na Justiça Desportiva",
      "~administrative_request Recurso à Corte Arbitral do Esporte (minuta)",
    ],
    constitucional: ["~administrative_request Mandado de garantia na Justiça Desportiva"],
    contrato: [
      "Contrato especial de trabalho desportivo",
      "Contrato de licença de imagem de atleta",
      "Contrato de patrocínio esportivo",
      "Contrato de agente de atleta",
    ],
  },
  digital: {
    inicial: [
      "Ação de remoção de conteúdo e identificação de autor",
      "Ação por vazamento de dados pessoais",
      "Ação de recuperação de conta em rede social",
      "Ação por perfil falso",
      "Ação sobre inteligência artificial e uso de imagem ou voz",
      "Ação de fornecimento de registros de acesso",
    ],
    defesa: [
      "Contestação de provedor de internet",
      "~administrative_request Defesa em processo da ANPD",
    ],
    extrajudicial: [
      "~administrative_request Petição de titular à ANPD",
      "~administrative_request Comunicação de incidente de segurança",
    ],
    contrato: [
      "Contrato entre controlador e operador de dados",
      "Contrato de desenvolvimento de software",
      "Contrato de influenciador digital",
    ],
    parecer: ["Relatório de impacto à proteção de dados", "Parecer de adequação à LGPD"],
  },
  intelectual: {
    inicial: [
      "Ação por violação de direito autoral",
      "Ação por violação de patente",
      "Ação por violação de desenho industrial",
      "Ação de adjudicação de marca",
      "Ação de abstenção de uso de nome empresarial",
      "Ação por pirataria de software",
    ],
    defesa: ["Contestação em ação de marca", "Contestação em ação de patente"],
    extrajudicial: [
      "~administrative_request Oposição a pedido de marca",
      "~administrative_request Manifestação à oposição de marca",
      "~administrative_request Recurso contra indeferimento de marca",
      "~administrative_request Nulidade administrativa de marca",
      "~administrative_request Pedido de caducidade de marca",
      "Notificação por uso indevido de marca",
    ],
    contrato: [
      "Contrato de licença de marca",
      "Contrato de cessão de direitos autorais",
      "Contrato de transferência de tecnologia",
      "Contrato de franquia",
    ],
  },
  internacional: {
    inicial: [
      "Homologação de decisão estrangeira|Confira tradução juramentada, trânsito e apostila.",
      "Ação sobre contrato internacional",
      "Ação de restituição internacional de criança",
      "Ação de nacionalidade brasileira",
      "Ação sobre visto ou residência negada",
    ],
    constitucional: ["Habeas corpus contra expulsão ou deportação"],
    defesa: [
      "Defesa em processo de extradição",
      "Contestação à homologação de decisão estrangeira",
    ],
    simples: ["Pedido de carta rogatória", "Pedido de cooperação jurídica internacional"],
    extrajudicial: [
      "~administrative_request Pedido de refúgio",
      "~administrative_request Pedido de autorização de residência",
      "~administrative_request Pedido de naturalização",
      "~administrative_request Requerimento de arbitragem internacional",
    ],
  },
  humanos: {
    extrajudicial: [
      "~administrative_request Petição à Comissão Interamericana de Direitos Humanos|Trate de esgotamento dos recursos internos e de prazo.",
      "~administrative_request Pedido de medida cautelar à Comissão Interamericana",
      "~administrative_request Escrito de petições, argumentos e provas à Corte Interamericana",
      "~administrative_request Comunicação individual a comitê da ONU|Trate do comitê competente e da admissibilidade.",
      "~administrative_request Manifestação como amigo da corte",
      "~administrative_request Denúncia ao Conselho Nacional de Direitos Humanos",
    ],
    inicial: [
      "Ação por discriminação",
      "Ação de reparação por tortura ou violência do Estado",
      "Ação de demarcação ou proteção de território tradicional",
    ],
  },
  medico: {
    inicial: [
      "Ação por erro médico",
      "Ação por erro hospitalar",
      "Ação por reajuste abusivo de plano de saúde",
      "Ação por cancelamento de plano de saúde",
      "Ação por tratamento fora da lista do plano",
      "Ação por cirurgia estética malsucedida",
    ],
    defesa: [
      "Contestação em ação de erro médico",
      "~administrative_request Defesa em sindicância no conselho de medicina",
      "~administrative_request Defesa em processo ético profissional",
    ],
    recurso: ["~administrative_request Recurso ao Conselho Federal de Medicina"],
    contrato: ["Termo de consentimento informado", "Contrato de prestação de serviços médicos"],
    simples: ["Pedido de prontuário médico em juízo"],
  },
  infancia: {
    inicial: [
      "Ação de destituição do poder familiar",
      "Ação de guarda por avós",
      "Ação de acolhimento familiar",
      "Ação de vaga em escola especial",
    ],
    defesa: [
      "Defesa em ação de destituição do poder familiar",
      "Defesa prévia em ato infracional",
      "Alegações finais em ato infracional",
    ],
    recurso: ["Apelação em ato infracional"],
    simples: [
      "Pedido de autorização de viagem",
      "Pedido de alvará para trabalho artístico",
      "Pedido de substituição de medida socioeducativa",
    ],
  },
  contas: {
    defesa: [
      "~administrative_request Defesa em tomada de contas especial",
      "~administrative_request Defesa em prestação de contas",
      "~administrative_request Alegações de defesa em citação do tribunal de contas",
    ],
    recurso: [
      "~administrative_request Recurso de reconsideração no tribunal de contas",
      "~administrative_request Pedido de reexame no tribunal de contas",
      "~administrative_request Embargos de declaração no tribunal de contas",
      "~administrative_request Recurso de revisão no tribunal de contas",
    ],
    extrajudicial: [
      "~administrative_request Denúncia ao tribunal de contas",
      "~administrative_request Representação sobre licitação ao tribunal de contas",
      "~administrative_request Consulta ao tribunal de contas",
    ],
  },
  extrajudicial: {
    extrajudicial: [
      "Notificação extrajudicial",
      "Contranotificação extrajudicial",
      "Notificação de cobrança",
      "Notificação para desocupação de imóvel",
      "Notificação de rescisão de contrato",
      "~administrative_request Reclamação ao Procon",
      "~administrative_request Reclamação ao Banco Central ou à agência reguladora",
      "~administrative_request Requerimento ao cartório",
      "~administrative_request Minuta de inventário extrajudicial",
      "~administrative_request Minuta de divórcio extrajudicial",
      "~administrative_request Requerimento de usucapião extrajudicial",
      "~administrative_request Requerimento de adjudicação compulsória extrajudicial",
      "~administrative_request Requerimento de retificação de registro",
      "~administrative_request Manifestação ao INPI",
      "~administrative_request Pedido do titular de dados (LGPD)",
      "Pedido de remoção de conteúdo na internet",
    ],
    parecer: ["Parecer jurídico", "Relatório de análise de riscos", "Memorando jurídico"],
  },
  contratos: {
    contrato: [
      "Contrato de honorários advocatícios|Diga o que está fora do contrato e as despesas.",
      "Contrato de prestação de serviços",
      "Contrato de compra e venda de imóvel",
      "Contrato de compra e venda de veículo",
      "Contrato de locação residencial",
      "Contrato de locação comercial",
      "Contrato de trabalho",
      "Contrato social",
      "Acordo de sócios",
      "Contrato de confidencialidade",
      "Contrato de parceria",
      "Contrato de licença de uso de software",
      "Contrato de empréstimo entre pessoas",
      "Contrato de união estável",
      "Pacto antenupcial (minuta)",
      "Contrato de doação",
      "Contrato de comodato",
      "Distrato",
      "Aditivo contratual",
      "~settlement Confissão de dívida",
      "~settlement Acordo extrajudicial",
      "~settlement Acordo para homologação judicial",
      "~power_of_attorney Procuração para advogado",
      "~power_of_attorney Procuração com poderes especiais",
      "~power_of_attorney Substabelecimento",
      "~declaration Declaração de hipossuficiência",
      "~declaration Declaração de residência",
      "~declaration Declaração de união estável",
      "~other Termo de uso e política de privacidade",
      "~other Testamento (minuta para o cartório)",
      "~other Ata de assembleia",
    ],
  },
  andamento: {
    simples: [
      "Juntada de documentos",
      "Habilitação nos autos",
      "Renúncia ao mandato",
      "Pedido de prazo",
      "Pedido de gratuidade da justiça",
      "Especificação de provas|Diga o que cada prova vai mostrar.",
      "Rol de testemunhas",
      "Quesitos para perícia|Faça perguntas objetivas e numeradas.",
      "Manifestação sobre laudo pericial",
      "Impugnação a documentos",
      "Alegações finais",
      "Pedido de julgamento antecipado",
      "Pedido de tutela de urgência no processo",
      "Pedido de reconsideração",
      "Pedido de redesignação de audiência",
      "Pedido de audiência por vídeo",
      "Pedido de citação por edital ou por WhatsApp",
      "Informação de novo endereço",
      "Pedido de desistência",
      "Pedido de extinção por pagamento",
      "Pedido de suspensão do processo",
      "Pedido de prioridade de tramitação",
      "Pedido de segredo de justiça",
      "Pedido de certidão de trânsito em julgado",
      "Pedido de desarquivamento",
      "Pedido de despacho ou de andamento",
      "Exceção de suspeição ou impedimento",
      "Conflito de competência",
      "Denunciação da lide",
      "Chamamento ao processo",
      "Pedido de ingresso como terceiro interessado",
      "Memorial para despachar com o juiz|Faça uma página, com o pedido no começo.",
      "Petição livre|Descreva no pedido como quer a peça.",
    ],
  },
};

export type Piece = {
  key: string;
  group: PieceGroup;
  name: string;
  documentType: DraftType;
  /** Roteiro que a pessoa pode mudar. */
  prompt: string;
};
const slug = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 70);

export const PIECES: Piece[] = (Object.keys(LIST) as PieceGroup[]).flatMap((group) =>
  (Object.entries(LIST[group]) as Array<[Kind, string[]]>).flatMap(([kind, items]) =>
    items.map((item) => {
      const [head = "", extra = ""] = item.split("|");
      const [, type, name = head] = /^~(\w+) (.+)$/.exec(head) ?? [];
      return {
        key: slug(name),
        group,
        name,
        documentType: (type as DraftType | undefined) ?? DRAFT_TYPE[kind],
        prompt: [`Peça: ${name}.`, GUIDE[kind], extra, COMMON].filter(Boolean).join("\n\n"),
      };
    }),
  ),
);
/** Peça criada pela pessoa. */
export const CUSTOM_PIECE = "minha:";
export const findPiece = (key: string) => PIECES.find((item) => item.key === key);
