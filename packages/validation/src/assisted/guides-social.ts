import type { AssistedGuide } from "./schema.js";
import {
  choice,
  day,
  doc,
  FACTS,
  followUp,
  guide,
  ID,
  long,
  myDeadline,
  NAME,
  petition,
  PROXY,
  RECEIPT,
  service,
  text,
  theirDeadline,
  WANT,
} from "./build.js";

const MEU_INSS = "https://meu.inss.gov.br";
const GOV = "https://www.gov.br/pt-br/servicos";
const START = "Entre no Meu INSS com a sua conta gov.br (CPF e senha).";
const search = (term: string) => `Em "Do que você precisa?", digite "${term}" e escolha o serviço.`;
const FOLLOW = 'Acompanhe em "Consultar Pedidos". Se aparecer exigência, registre aqui.';
const INSS = { buttonLabel: "Dar entrada no INSS" };
const inss45 = theirDeadline(
  "resposta",
  "Tempo médio de resposta do INSS",
  45,
  "Média de 45 dias corridos informada pelo INSS na página do serviço.",
);
const requirement = myDeadline(
  "exigencia",
  "Cumprir a exigência do INSS",
  30,
  "Prazo usual de 30 dias. Confira a data no próprio aviso do Meu INSS.",
);
const base = [inss45, requirement];
const CNIS = doc("cnis", "Extrato de contribuição (CNIS), baixado no Meu INSS");
const WORK = doc("ctps", "Carteira de trabalho e carnês, se algum período faltar no CNIS", false);
const FAMILY = doc("familia", "Identidade e CPF de todos que moram na mesma casa");
const CADUNICO = doc("cadunico", "Cadastro Único atualizado há menos de dois anos");

export const INSS_GUIDE = guide(
  "inss",
  "Previdenciário",
  [
    `${GOV}/solicitar-aposentadoria-por-idade-trabalhador-urbano`,
    `${GOV}/solicitar-beneficio-assistencial-a-pessoa-com-deficiencia`,
    `${GOV}/solicitar-beneficio-por-incapacidade-temporaria-auxilio-doenca`,
    `${GOV}/solicitar-pensao-por-morte-urbana`,
  ],
  [
    service(
      "aposentadoria",
      "Aposentadoria",
      "Por idade ou pelas regras de transição. Na regra geral por idade urbana: 65 anos (homem) ou 62 (mulher), com o tempo de contribuição exigido.",
      MEU_INSS,
      {
        ...INSS,
        questions: [
          NAME,
          day("nascimento", "Data de nascimento"),
          choice("tipo", "Como você trabalhou na maior parte da vida?", [
            "Na cidade",
            "No campo",
            "Na cidade e no campo",
            "Exposto a agentes nocivos",
          ]),
          long("faltando", "Algum período de trabalho não aparece no CNIS?", {
            optional: true,
            help: "Diga a empresa e as datas.",
          }),
        ],
        documents: [
          ID,
          CNIS,
          WORK,
          doc("especial", "PPP, se trabalhou exposto a agente nocivo", false),
          doc("rural", "Provas do trabalho rural, se for o caso", false),
          PROXY,
        ],
        steps: [
          "Baixe o CNIS no Meu INSS e confira se todos os seus empregos aparecem.",
          START,
          search("Aposentadoria"),
          "Confira seus dados, responda às perguntas e anexe os documentos.",
          "Se faltar período no CNIS, cole o texto abaixo no campo de observações e anexe a prova.",
          RECEIPT,
          FOLLOW,
        ],
        template: [
          "Requeiro a análise do meu pedido de aposentadoria, com a concessão da regra mais vantajosa a que eu tiver direito.",
          "Nome: {{nome}}",
          "Data de nascimento: {{nascimento}}",
          "Atividade predominante: {{tipo}}",
          "Peço a inclusão dos períodos que não constam no CNIS, conforme os documentos anexos: {{faltando}}",
        ].join("\n"),
        deadlines: base,
      },
    ),
    service(
      "bpc_idoso",
      "BPC para pessoa idosa (LOAS)",
      "Um salário mínimo por mês a partir dos 65 anos, para família de baixa renda. Não exige contribuição.",
      `${GOV}/solicitar-beneficio-assistencial-ao-idoso`,
      {
        ...INSS,
        questions: [
          NAME,
          day("nascimento", "Data de nascimento"),
          text("moradores", "Quantas pessoas moram na casa?"),
          text("renda", "Soma da renda mensal da casa"),
          day("cadunico_em", "Última atualização do Cadastro Único"),
        ],
        documents: [ID, FAMILY, CADUNICO, PROXY],
        steps: [
          "Atualize o Cadastro Único no CRAS, se ele tiver mais de dois anos.",
          START,
          search("Benefício assistencial ao idoso"),
          "Informe todas as pessoas da casa, com o CPF de cada uma.",
          RECEIPT,
          FOLLOW,
        ],
        template: [
          "Requeiro o benefício assistencial à pessoa idosa (Lei 8.742/1993, art. 20).",
          "Nome: {{nome}}",
          "Data de nascimento: {{nascimento}}",
          "Pessoas na casa: {{moradores}}",
          "Renda mensal total da casa: {{renda}}",
          "Cadastro Único atualizado em {{cadunico_em}}.",
        ].join("\n"),
        deadlines: base,
      },
    ),
    service(
      "bpc_deficiencia",
      "BPC para pessoa com deficiência (LOAS)",
      "Um salário mínimo por mês para a pessoa com deficiência de baixa renda, em qualquer idade. Não exige contribuição.",
      `${GOV}/solicitar-beneficio-assistencial-a-pessoa-com-deficiencia`,
      {
        ...INSS,
        questions: [
          NAME,
          text("moradores", "Quantas pessoas moram na casa?"),
          text("renda", "Soma da renda mensal da casa"),
          long("dificuldades", "Quais dificuldades a deficiência traz no dia a dia?", {
            help: "Fale de estudo, trabalho, locomoção e cuidados. É o que a avaliação observa.",
          }),
          day("cadunico_em", "Última atualização do Cadastro Único"),
        ],
        documents: [ID, FAMILY, CADUNICO, doc("laudos", "Laudos, relatórios e exames"), PROXY],
        steps: [
          "Atualize o Cadastro Único no CRAS, se ele tiver mais de dois anos.",
          START,
          search("Benefício assistencial à pessoa com deficiência"),
          "Informe as pessoas da casa e anexe os laudos.",
          "Vá à avaliação social e à perícia nas datas marcadas. Faltar pode encerrar o pedido.",
          RECEIPT,
          FOLLOW,
        ],
        template: [
          "Requeiro o benefício assistencial à pessoa com deficiência (Lei 8.742/1993, art. 20).",
          "Nome: {{nome}}",
          "Pessoas na casa: {{moradores}}",
          "Renda mensal total da casa: {{renda}}",
          "Dificuldades no dia a dia: {{dificuldades}}",
          "Cadastro Único atualizado em {{cadunico_em}}.",
        ].join("\n"),
        deadlines: base,
      },
    ),
    service(
      "incapacidade",
      "Auxílio por incapacidade temporária",
      "Para quem está sem condições de trabalhar por mais de 15 dias. Pode ser analisado só com o atestado (Atestmed), por até 90 dias, ou por perícia.",
      `${GOV}/solicitar-beneficio-por-incapacidade-temporaria-auxilio-doenca`,
      {
        ...INSS,
        questions: [
          NAME,
          text("atividade", "Qual é o seu trabalho?"),
          day("inicio", "Desde quando não consegue trabalhar?"),
          text("dias", "Quantos dias de afastamento o atestado dá?"),
          choice("acidente", "Foi acidente de trabalho?", ["Não", "Sim"]),
        ],
        documents: [
          ID,
          doc(
            "atestado",
            "Atestado legível e sem rasura: nome, data, tempo de afastamento, doença ou CID, assinatura e registro do profissional",
          ),
          doc("exames", "Exames e relatórios", false),
          doc("cat", "CAT, se foi acidente de trabalho", false),
          PROXY,
        ],
        steps: [
          "Confira se o atestado tem todos os dados da lista. Falta de dado é causa comum de recusa.",
          START,
          search("Benefício por incapacidade"),
          'Escolha "Pedir Novo Benefício" e anexe o atestado.',
          "Se o INSS marcar perícia, leve os documentos originais.",
          RECEIPT,
          FOLLOW,
        ],
        template: [
          "Requeiro o auxílio por incapacidade temporária.",
          "Nome: {{nome}}",
          "Atividade habitual: {{atividade}}",
          "Incapacidade desde {{inicio}}, com afastamento indicado de {{dias}} dias, conforme atestado anexo.",
          "Acidente de trabalho: {{acidente}}",
        ].join("\n"),
        deadlines: base,
      },
    ),
    service(
      "pensao",
      "Pensão por morte",
      "Para dependentes de quem contribuía ou já recebia benefício. Peça logo: passados 90 dias da morte (180 para filho menor de 16 anos), o pagamento conta só do pedido.",
      `${GOV}/solicitar-pensao-por-morte-urbana`,
      {
        ...INSS,
        questions: [
          NAME,
          text("falecido", "Nome de quem faleceu"),
          day("obito", "Data da morte"),
          choice("vinculo", "Qual era o seu vínculo?", [
            "Marido, esposa ou companheiro(a)",
            "Filho(a)",
            "Pai ou mãe",
            "Irmão ou irmã",
          ]),
          long("uniao", "Se havia união estável, desde quando e como provar?", { optional: true }),
        ],
        documents: [
          ID,
          doc("obito_doc", "Certidão de óbito"),
          doc("identidade_falecido", "Identidade e CPF de quem faleceu"),
          doc("dependencia", "Prova do vínculo: casamento, nascimento ou união estável"),
          PROXY,
        ],
        steps: [
          START,
          search("Pensão por morte"),
          "Informe os dados de quem faleceu e de todos os dependentes.",
          "Na união estável, anexe prova de que a relação existia antes da morte.",
          RECEIPT,
          FOLLOW,
        ],
        template: [
          "Requeiro a pensão por morte de {{falecido}}, falecido(a) em {{obito}}.",
          "Requerente: {{nome}}",
          "Vínculo: {{vinculo}}",
          "União estável: {{uniao}}",
        ].join("\n"),
        deadlines: base,
      },
    ),
    service(
      "maternidade",
      "Salário-maternidade",
      "Por nascimento, adoção ou guarda. A empregada com carteira costuma pedir direto à empresa; as demais pedem ao INSS.",
      MEU_INSS,
      {
        ...INSS,
        questions: [
          NAME,
          choice("motivo", "Qual é o motivo?", ["Nascimento", "Adoção ou guarda", "Outro"]),
          day("evento", "Data do nascimento, da guarda ou do atestado"),
          choice("trabalho", "Qual era a sua situação de trabalho?", [
            "Autônoma ou MEI",
            "Desempregada",
            "Empregada doméstica",
            "Trabalhadora rural",
            "Outra",
          ]),
        ],
        documents: [
          ID,
          doc("certidao", "Certidão de nascimento, termo de guarda ou atestado médico"),
          CNIS,
          doc("rural", "Provas do trabalho rural, se for o caso", false),
          PROXY,
        ],
        steps: [
          START,
          search("Salário-maternidade"),
          'Escolha "Iniciar" se já tiver a certidão, ou "Iniciar sem certidão".',
          "Confira os dados, escolha a agência e onde quer receber, e confirme.",
          RECEIPT,
          FOLLOW,
        ],
        template: [
          "Requeiro o salário-maternidade.",
          "Nome: {{nome}}",
          "Motivo: {{motivo}}, em {{evento}}",
          "Situação de trabalho: {{trabalho}}",
        ].join("\n"),
        deadlines: base,
      },
    ),
    service(
      "exigencia",
      "Cumprir uma exigência",
      "O INSS pediu documento ou informação. Sem resposta no prazo, o pedido é decidido com o que já existe.",
      MEU_INSS,
      {
        buttonLabel: "Abrir o Meu INSS",
        questions: [
          NAME,
          text("requerimento", "Número do pedido no INSS"),
          long("exigido", "O que o INSS pediu?"),
          long("resposta", "O que você está enviando?"),
        ],
        documents: [doc("resposta_doc", "Documentos pedidos na exigência"), PROXY],
        steps: [
          START,
          'Abra "Consultar Pedidos" e entre no pedido que está "Em Exigência".',
          'Toque em "Cumprir exigência", anexe os documentos e cole o texto.',
          RECEIPT,
        ],
        template: [
          "Em resposta à exigência do pedido {{requerimento}}:",
          "Foi solicitado: {{exigido}}",
          "Envio: {{resposta}}",
          "Requerente: {{nome}}",
        ].join("\n"),
        deadlines: [requirement],
      },
    ),
  ],
  [
    "Pedir benefício no INSS é gratuito. Você pode fazer tudo sozinho pelo Meu INSS ou pelo telefone 135.",
    "O VerasJuris organiza o pedido, mas quem decide é o INSS. Não garantimos o resultado e não substituímos um advogado.",
    "Nunca informe a sua senha gov.br a ninguém, nem aqui.",
  ],
);

const CRPS = guide(
  "crps",
  "Previdenciário",
  [`${GOV}/apresentar-recurso-ordinario-inicial`],
  [
    service(
      "recurso_ordinario",
      "Recurso contra decisão do INSS",
      "O INSS negou, cortou ou pagou menos do que devia. Você tem 30 dias a partir do dia em que soube.",
      `${GOV}/apresentar-recurso-ordinario-inicial`,
      {
        buttonLabel: "Abrir o Meu INSS",
        questions: [
          NAME,
          text("beneficio", "Número do benefício ou do pedido"),
          day("ciencia", "Quando você soube da decisão?"),
          long("motivo", "Qual motivo o INSS deu?"),
          long("razoes", "Por que a decisão está errada?", {
            help: "Aponte o documento que prova cada ponto.",
          }),
        ],
        documents: [
          ID,
          doc("decisao", "Carta com a decisão do INSS"),
          doc("provas", "Documentos que contrariam a decisão"),
          PROXY,
        ],
        steps: [
          START,
          search("Recurso ordinário"),
          "Escolha o benefício e cole as razões do recurso.",
          "Anexe a decisão e as provas.",
          RECEIPT,
        ],
        template: [
          "À Junta de Recursos do Conselho de Recursos da Previdência Social",
          "",
          "Recorrente: {{nome}}",
          "Benefício ou pedido: {{beneficio}}",
          "Ciência da decisão: {{ciencia}}",
          "",
          "1. Decisão recorrida",
          "{{motivo}}",
          "",
          "2. Razões do recurso",
          "{{razoes}}",
          "",
          "3. Pedido",
          "Peço a reforma da decisão, com a análise dos documentos anexos.",
        ].join("\n"),
        deadlines: [
          myDeadline(
            "recurso",
            "Apresentar o recurso",
            30,
            "30 dias da ciência da decisão, segundo a página do serviço no gov.br.",
          ),
        ],
      },
    ),
  ],
  [
    "O recurso é gratuito e não exige advogado.",
    "Se você entrar na Justiça pelo mesmo motivo, o recurso no CRPS pode ser encerrado.",
  ],
);

const CAD = guide(
  "cadunico",
  "Previdenciário",
  [`${GOV}/inscrever-se-no-cadastro-unico-para-programas-sociais-do-governo-federal`],
  [
    service(
      "inscricao",
      "Fazer ou atualizar o Cadastro Único",
      "É exigido para o BPC, o Bolsa Família e outros programas. A entrevista é presencial e gratuita.",
      `${GOV}/inscrever-se-no-cadastro-unico-para-programas-sociais-do-governo-federal`,
      {
        questions: [
          text("responsavel", "Nome do responsável pela família", {
            help: "Tem 16 anos ou mais e, de preferência, é mulher.",
          }),
          text("moradores", "Quantas pessoas moram na casa?"),
          text("renda", "Soma da renda mensal da casa"),
          choice("motivo", "O que você precisa?", [
            "Primeira inscrição",
            "Atualização dos dois anos",
            "Mudança de endereço, renda ou família",
          ]),
        ],
        documents: [
          doc("responsavel_doc", "CPF ou título de eleitor do responsável, com foto"),
          doc("moradores_doc", "Um documento de cada pessoa da casa, de preferência o CPF"),
          doc("endereco", "Comprovante de endereço ou declaração de residência"),
        ],
        steps: [
          "Encontre o posto do Cadastro Único ou o CRAS mais perto da sua casa.",
          "O responsável pela família vai pessoalmente, com os documentos de todos.",
          "Responda à entrevista. Ela leva cerca de uma hora.",
          "Peça a folha-resumo e guarde aqui: o INSS costuma pedir.",
        ],
        template: [
          "Leve estas informações à entrevista:",
          "Responsável pela família: {{responsavel}}",
          "Pessoas na casa: {{moradores}}",
          "Renda mensal total: {{renda}}",
          "Motivo: {{motivo}}",
        ].join("\n"),
        deadlines: [
          followUp(
            "atualizacao",
            "Atualizar o Cadastro Único de novo",
            730,
            "A cada dois anos, ou antes se mudar endereço, renda ou família.",
          ),
        ],
      },
    ),
  ],
  ["O cadastro é gratuito. Ninguém pode cobrar pela inscrição."],
);

const DATAPREV = guide(
  "dataprev",
  "Previdenciário",
  [
    "https://www.gov.br/trabalho-e-emprego/pt-br/servicos/trabalhador/carteira-de-trabalho/perguntas-frequentes-carteira-de-trabalho-digital",
  ],
  [
    service(
      "vinculo",
      "Corrigir emprego ou salário errado",
      "O vínculo aparece errado, ou não aparece, no CNIS ou na Carteira de Trabalho Digital.",
      MEU_INSS,
      {
        buttonLabel: "Abrir o Meu INSS",
        questions: [
          NAME,
          text("empresa", "Empresa e CNPJ"),
          text("periodo", "Período trabalhado"),
          long("erro", "O que está errado ou faltando?"),
          choice("epoca", "O erro é de que época?", [
            "Depois de setembro de 2019",
            "Antes de setembro de 2019",
          ]),
        ],
        documents: [
          ID,
          CNIS,
          doc("provas", "Carteira de trabalho, contracheques, rescisão ou extrato do FGTS"),
        ],
        steps: [
          "Erro depois de setembro de 2019: peça primeiro que a empresa corrija no eSocial. Use o texto abaixo.",
          "Erro anterior, ou empresa que não corrige: entre no Meu INSS com a sua conta gov.br.",
          search("Atualizar vínculos e remunerações"),
          "Anexe as provas do período.",
          "Nome ou nascimento errado: corrija na Receita Federal e depois no INSS.",
          RECEIPT,
        ],
        template: [
          "Solicito a correção do meu registro de trabalho.",
          "Trabalhador(a): {{nome}}",
          "Empresa: {{empresa}}",
          "Período: {{periodo}}",
          "Correção necessária: {{erro}}",
          "Época do erro: {{epoca}}",
          "Os documentos que comprovam o vínculo seguem anexos.",
        ].join("\n"),
        deadlines: [requirement],
      },
    ),
  ],
  ["O serviço é gratuito. A Dataprev guarda os dados; quem corrige é a empresa ou o INSS."],
);

const FGTS = guide(
  "fgts_digital",
  "Trabalhista",
  [
    "https://www.gov.br/trabalho-e-emprego/pt-br/servicos/empregador/fgtsdigital/perguntas-frequentes",
  ],
  [
    service(
      "guia",
      "Emitir ou corrigir a guia do FGTS",
      "Para empregadores: guia mensal ou da rescisão, a partir de março de 2024. Períodos anteriores continuam na Caixa.",
      "https://www.gov.br/trabalho-e-emprego/pt-br/servicos/empregador/fgtsdigital",
      {
        questions: [
          text("empresa", "Empresa e CNPJ"),
          text("competencia", "Mês de referência"),
          choice("tipo", "Qual guia?", ["Mensal", "Rescisão", "Os dois"]),
          long("problema", "Há algo para corrigir?", { optional: true }),
        ],
        documents: [
          doc("folha", "Eventos do eSocial fechados e conferidos"),
          doc("procuracao_spe", "Procuração no sistema próprio (SPE), se for procurador", false),
        ],
        steps: [
          "Corrija no eSocial o que estiver errado. O FGTS Digital usa os dados de lá.",
          "Entre com a conta gov.br prata ou ouro. Procurador entra com certificado digital.",
          'Use "Guia Rápida" para o mês inteiro ou "Guia Parametrizada" para escolher trabalhador e vencimento.',
          "Se pagou a mais, peça o estorno e depois a restituição.",
          RECEIPT,
        ],
        template: [
          "Empresa: {{empresa}}",
          "Competência: {{competencia}}",
          "Guia: {{tipo}}",
          "Correção: {{problema}}",
        ].join("\n"),
      },
    ),
  ],
  [
    "Trabalhador: consulte o seu saldo no aplicativo FGTS. Depósito que falta pode ser denunciado ao Ministério do Trabalho.",
  ],
);

const MTE = guide(
  "ministerio_trabalho",
  "Trabalhista",
  [
    `${GOV}/realizar-denuncia-trabalhista`,
    `${GOV}/cadastrar-recurso-relativo-ao-seguro-desemprego`,
    "https://eprocesso.sit.trabalho.gov.br/Instrucoes/ComoProtocolar/Defesa",
  ],
  [
    service(
      "denuncia",
      "Denunciar irregularidade no trabalho",
      "Falta de registro, salário atrasado, FGTS, jornada ou segurança. Seus dados ficam em sigilo na fiscalização.",
      "https://denuncia.sit.trabalho.gov.br",
      {
        buttonLabel: "Fazer a denúncia",
        questions: [
          text("empresa", "Empresa, CNPJ (se souber) e endereço"),
          FACTS,
          text("quantos", "Quantas pessoas são afetadas?", { optional: true }),
        ],
        documents: [doc("provas", "Mensagens, fotos, contracheques ou escala", false)],
        steps: [
          "Entre com a sua conta gov.br. A denúncia não é anônima, mas a sua identidade é protegida.",
          "Cole o texto e complete os dados da empresa.",
          "Guarde uma cópia: o canal não oferece acompanhamento.",
          "Trabalho análogo ao de escravo tem canal próprio, sem identificação: ipe.sit.trabalho.gov.br.",
        ],
        template: [
          "Empresa: {{empresa}}",
          "Fatos: {{fatos}}",
          "Pessoas afetadas: {{quantos}}",
        ].join("\n"),
      },
    ),
    service(
      "seguro_desemprego",
      "Recurso do seguro-desemprego",
      "O seguro foi negado ou suspenso. O prazo é de 120 dias da notificação.",
      `${GOV}/cadastrar-recurso-relativo-ao-seguro-desemprego`,
      {
        questions: [
          NAME,
          long("motivo", "Qual motivo aparece na notificação?"),
          long("razoes", "Por que você tem direito?"),
        ],
        documents: [
          ID,
          doc("notificacao", "Notificação recebida"),
          doc("rescisao", "Termo de rescisão e guias do seguro"),
        ],
        steps: [
          "Entre no serviço ou na Carteira de Trabalho Digital com a sua conta gov.br.",
          "Abra a notificação e escolha cadastrar recurso.",
          "Cole o texto e anexe os documentos pedidos na tela.",
          RECEIPT,
        ],
        template: [
          "Recurso do seguro-desemprego",
          "Trabalhador(a): {{nome}}",
          "Motivo da notificação: {{motivo}}",
          "Razões: {{razoes}}",
        ].join("\n"),
        deadlines: [
          myDeadline(
            "recurso",
            "Cadastrar o recurso",
            120,
            "120 dias da notificação, segundo a página do serviço no gov.br.",
          ),
          theirDeadline(
            "analise",
            "Tempo médio de análise do recurso",
            30,
            "Média de 30 dias informada na página do serviço.",
          ),
        ],
      },
    ),
    service(
      "defesa_auto",
      "Defesa de auto de infração trabalhista",
      "Para empresas autuadas. São 10 dias da notificação, só pela internet, em dias úteis das 8h às 18h.",
      "https://eprocesso.sit.trabalho.gov.br/Instrucoes/ComoProtocolar/Defesa",
      {
        questions: [
          text("nome", "Empresa, CNPJ e endereço"),
          text("auto", "Número do auto de infração"),
          FACTS,
          WANT,
        ],
        documents: [
          doc("auto_doc", "Auto de infração com o código de acesso"),
          doc("empresa", "Contrato social"),
          doc("procuracao", "Procuração, se outra pessoa assinar", false),
          doc("provas", "Provas, cada uma com a explicação do que demonstra"),
        ],
        steps: [
          "Faça uma defesa para cada auto de infração.",
          'No Processo Eletrônico, abra "Protocolar" e depois "Defesa".',
          "Informe o número do auto, o CNPJ e o código de acesso.",
          "Envie até 15 arquivos de 4 MB cada, 20 MB no total.",
          RECEIPT,
        ],
        template: petition(
          "À chefia da Unidade Regional de Multas e Recursos",
          "Apresento defesa contra o auto de infração indicado.",
          ["Auto de infração: {{auto}}"],
        ),
        deadlines: [
          myDeadline(
            "defesa",
            "Protocolar a defesa",
            10,
            "10 dias corridos da notificação, segundo a Inspeção do Trabalho.",
          ),
        ],
      },
    ),
  ],
);

const MPT = guide(
  "mpt",
  "Trabalhista",
  ["https://mpt.mp.br"],
  [
    service(
      "denuncia",
      "Denunciar ao Ministério Público do Trabalho",
      "Para problemas que atingem um grupo: assédio, discriminação, fraude, trabalho infantil ou escravo. Verba individual é com advogado ou sindicato.",
      "https://mpt.mp.br",
      {
        questions: [
          text("empresa", "Empresa e endereço"),
          text("cidade", "Cidade e estado dos fatos"),
          FACTS,
          choice("sigilo", "Quer sigilo da sua identidade?", ["Sim", "Não"]),
        ],
        documents: [doc("provas", "Provas do que aconteceu", false)],
        steps: [
          "No site do MPT, escolha a unidade do estado onde os fatos aconteceram.",
          'Abra a opção "Denuncie" e peça sigilo, se quiser.',
          "Cole o texto e anexe as provas.",
          RECEIPT,
        ],
        template: [
          "Empresa denunciada: {{empresa}}",
          "Local: {{cidade}}",
          "Fatos: {{fatos}}",
          "Pedido de sigilo da identidade: {{sigilo}}",
        ].join("\n"),
      },
    ),
  ],
  ["O MPT defende direitos coletivos. Ele não cobra valores em nome de uma pessoa só."],
);

export const SOCIAL_GUIDES: AssistedGuide[] = [INSS_GUIDE, CRPS, CAD, DATAPREV, FGTS, MTE, MPT];
