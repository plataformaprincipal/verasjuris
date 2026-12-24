import type { AssistedGuide } from "./schema.js";
import {
  choice,
  COMPANY,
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

const GOV = "https://www.gov.br/pt-br/servicos";
const PGFN = "https://www.gov.br/pgfn/pt-br/servicos/orientacoes-contribuintes";
const REGULARIZE = "https://www.regularize.pgfn.gov.br";
const FEES =
  "Cartório cobra pelos atos. O valor segue a tabela de cada estado e aparece antes do pagamento.";

const FISCAL: AssistedGuide[] = [
  guide(
    "pgfn_regularize",
    "Tributário",
    [
      `${PGFN}/acordo-de-transacao/edital-no-6-2026`,
      `${PGFN}/revisao-de-divida-inscrita-prdi`,
      `${GOV}/pedir-revisao-de-parcelamento`,
    ],
    [
      service(
        "negociar",
        "Negociar dívida ativa da União",
        "O edital 6/2026 aceita adesão até as 19h de 29/01/2027: capacidade de pagamento, difícil recuperação, pequeno valor e dívida com garantia.",
        REGULARIZE,
        {
          buttonLabel: "Abrir o Regularize",
          questions: [
            text("devedor", "Nome ou empresa, com CPF ou CNPJ"),
            text("inscricoes", "Números das inscrições em dívida ativa"),
            text("parcela", "Quanto cabe por mês?"),
            choice("acao", "Existe processo na Justiça sobre a dívida?", ["Não", "Sim", "Não sei"]),
          ],
          documents: [ID, COMPANY, doc("extrato", "Consulta das dívidas no Regularize")],
          steps: [
            "Cadastre-se ou entre no Regularize.",
            "Consulte as dívidas e confira se não há valor pago ou prescrito antes de aderir.",
            'Em "Negociar Dívida", compare as modalidades e simule a parcela.',
            "Aderir costuma exigir confissão da dívida e desistência de ações. Avalie com um advogado.",
            "Pague a primeira parcela no vencimento. Sem ela, o acordo não vale.",
            RECEIPT,
          ],
          template: [
            "Devedor: {{devedor}}",
            "Inscrições: {{inscricoes}}",
            "Parcela possível: {{parcela}}",
            "Ação judicial: {{acao}}",
          ].join("\n"),
        },
      ),
      service(
        "revisao",
        "Pedir revisão de dívida inscrita (PRDI)",
        "Quando a dívida já foi paga, está prescrita, foi parcelada, tem erro ou está suspensa por decisão.",
        `${GOV}/solicitar-revisao-de-divida-inscrita`,
        {
          questions: [
            NAME,
            text("inscricoes", "Números das inscrições"),
            choice("motivo", "Qual é o motivo?", [
              "Já paguei",
              "Está prescrita",
              "Valor ou dados errados",
              "Suspensa por decisão ou parcelamento",
              "Outro",
            ]),
            FACTS,
            WANT,
          ],
          documents: [
            ID,
            COMPANY,
            doc("provas", "Comprovantes de pagamento, decisões ou declarações"),
          ],
          steps: [
            "Entre no Regularize e escolha o pedido de revisão de dívida inscrita.",
            "Cole o texto e anexe as provas.",
            "Olhe a Caixa de Mensagens do Regularize: a PGFN pode pedir complemento por lá.",
            RECEIPT,
          ],
          template: petition(
            "À Procuradoria-Geral da Fazenda Nacional",
            "Peço a revisão das inscrições indicadas. Motivo: {{motivo}}.",
            ["Inscrições: {{inscricoes}}"],
          ),
        },
      ),
    ],
  ),
  guide(
    "simples_nacional",
    "Tributário",
    [`${GOV}/optar-pelo-simples-nacional`, "https://www8.receita.fazenda.gov.br/simplesnacional/"],
    [
      service(
        "exclusao",
        "Contestar exclusão ou regularizar débito",
        "Recebeu Termo de Exclusão: são 90 dias para regularizar os débitos ou 20 dias úteis para contestar, contados da ciência.",
        "https://cav.receita.fazenda.gov.br",
        {
          buttonLabel: "Abrir o e-CAC",
          questions: [
            text("nome", "Empresa e CNPJ"),
            text("termo", "Número do Termo de Exclusão"),
            FACTS,
            WANT,
          ],
          documents: [
            doc("termo_doc", "Termo de Exclusão"),
            doc("pendencias", "Relatório de Pendências"),
            doc("empresa", "Contrato social ou requerimento de empresário"),
            doc("provas", "Comprovantes de pagamento ou parcelamento", false),
            PROXY,
          ],
          steps: [
            "Veja o termo no DTE-SN. Se você não abrir em 45 dias, a ciência é presumida.",
            "Para regularizar: pague ou parcele tudo o que está no Relatório de Pendências.",
            'Para contestar: no e-CAC, abra "Processos Digitais", área "Simples Nacional e MEI", serviço "Contestar a Exclusão de Ofício do Simples Nacional".',
            "Junte o texto e os documentos em arquivos separados.",
            RECEIPT,
          ],
          template: petition(
            "À Delegacia de Julgamento da Receita Federal",
            "Contesto a exclusão da empresa do Simples Nacional.",
            ["Termo de Exclusão: {{termo}}"],
          ),
          deadlines: [
            myDeadline(
              "contestar",
              "Contestar o Termo de Exclusão",
              20,
              "20 dias úteis da ciência, segundo a Receita Federal (2026).",
              "business",
            ),
            myDeadline(
              "regularizar",
              "Regularizar todos os débitos",
              90,
              "90 dias da ciência, segundo a Receita Federal (2026).",
            ),
          ],
        },
      ),
      service(
        "opcao",
        "Optar pelo Simples Nacional",
        "Para 2027, o pedido de empresa já aberta foi de 01/09 a 15/10/2026. O MEI ainda pode optar até 29/01/2027, e empresa nova opta na abertura.",
        "https://www8.receita.fazenda.gov.br/simplesnacional/",
        {
          questions: [
            text("empresa", "Empresa e CNPJ"),
            choice("situacao", "Qual é o caso?", [
              "MEI",
              "Empresa nova",
              "Empresa já aberta, para o próximo ano",
            ]),
          ],
          documents: [doc("pendencias", "Consulta de pendências fiscais")],
          steps: [
            "Consulte e regularize as pendências com União, estado e município.",
            "Faça a opção no Portal do Simples Nacional. O MEI usa o SIMEI.",
            "Confirme o pedido mesmo com pendência, para não perder o prazo.",
            "Acompanhe o resultado. Se for negado, cada ente gera um termo com prazo próprio.",
            RECEIPT,
          ],
          template: "Empresa: {{empresa}}\nSituação: {{situacao}}",
        },
      ),
    ],
  ),
  guide(
    "redesim",
    "Empresarial",
    ["https://www.gov.br/empresas-e-negocios/pt-br/redesim/abrir-cnpj/viabilidade"],
    [
      service(
        "abertura",
        "Abrir empresa",
        "A Redesim junta viabilidade, CNPJ e registro. Espere a viabilidade aprovada antes de alugar ou comprar o imóvel.",
        "https://www.gov.br/empresas-e-negocios/pt-br/redesim",
        {
          buttonLabel: "Abrir a Redesim",
          questions: [
            text("nomes", "Três opções de nome para a empresa"),
            long("atividade", "O que a empresa vai fazer?"),
            text("endereco", "Endereço completo e área usada"),
            long("socios", "Sócios e quanto cada um investe"),
            choice("tipo", "Tipo de empresa", [
              "Sociedade limitada, com sócios",
              "Sociedade limitada, só uma pessoa",
              "Empresário individual",
              "Não sei",
            ]),
          ],
          documents: [
            doc("socios_doc", "Identidade e CPF dos sócios"),
            doc("iptu", "Número do IPTU ou inscrição do imóvel"),
          ],
          steps: [
            "Faça a consulta de viabilidade: endereço, atividade e nome.",
            "Com a viabilidade aprovada, preencha o pedido de CNPJ.",
            "Envie o contrato social à Junta Comercial, assinado pelos sócios com a conta gov.br ou certificado.",
            "Depois do registro, peça as licenças e o alvará, se a atividade exigir.",
            RECEIPT,
          ],
          template: [
            "Nomes: {{nomes}}",
            "Atividade: {{atividade}}",
            "Endereço: {{endereco}}",
            "Sócios e capital: {{socios}}",
            "Tipo: {{tipo}}",
          ].join("\n"),
        },
      ),
    ],
    ["MEI abre de graça no Portal do Empreendedor, sem Junta Comercial."],
  ),
  guide(
    "juntas_comerciais",
    "Empresarial",
    [
      "https://www.gov.br/empresas-e-negocios/pt-br/drei/orientacoes-de-abertura/quero-registrar-minha-empresa",
    ],
    [
      service(
        "alteracao",
        "Alterar ou encerrar empresa",
        "Mudança de sócio, endereço, atividade ou nome, e baixa da empresa, na Junta Comercial do estado da sede.",
        "https://www.gov.br/empresas-e-negocios/pt-br/redesim",
        {
          questions: [
            text("empresa", "Empresa e CNPJ"),
            text("estado", "Estado da sede"),
            choice("ato", "O que você quer fazer?", [
              "Trocar sócio",
              "Mudar endereço",
              "Mudar atividade ou nome",
              "Encerrar a empresa",
            ]),
            long("mudanca", "Descreva a mudança"),
          ],
          documents: [
            doc("contrato", "Último contrato social consolidado"),
            doc("socios_doc", "Identidade e CPF de quem entra ou sai", false),
          ],
          steps: [
            "Mudou endereço, atividade ou nome? Faça antes a consulta de viabilidade.",
            "Preencha a alteração na Redesim e gere o documento de arquivamento.",
            "Assine com a conta gov.br ou certificado digital e envie no site da Junta do estado.",
            "Pague a taxa da Junta. Se houver exigência, corrija e reenvie no prazo indicado.",
            RECEIPT,
          ],
          template: [
            "Empresa: {{empresa}}",
            "Sede: {{estado}}",
            "Ato: {{ato}}",
            "Alteração: {{mudanca}}",
          ].join("\n"),
        },
      ),
    ],
  ),
];

const RIB = "https://www.registrodeimoveis.org.br";
const NOTARY: AssistedGuide[] = [
  guide(
    "onr_saec",
    "Imobiliário e registral",
    [`${RIB}/servicos-interno/certidao-de-matricula`],
    [
      service(
        "certidao",
        "Pedir certidão de matrícula",
        "Certidão digital com o mesmo valor da certidão em papel. Vale 30 dias para atos em cartório de notas.",
        `${RIB}/servicos-interno/certidao-de-matricula`,
        {
          questions: [
            text("cartorio", "Cartório de Registro de Imóveis e cidade"),
            text("matricula", "Número da matrícula", {
              optional: true,
              help: "Sem o número, use a pesquisa por CPF ou CNPJ do proprietário.",
            }),
            choice("tipo", "Tipo de certidão", [
              "Matrícula",
              "Propriedade",
              "Negativa de propriedade",
              "Documento arquivado",
            ]),
          ],
          documents: [doc("dados", "IPTU ou escritura, para achar a matrícula", false)],
          steps: [
            "Entre no portal do Registro de Imóveis e escolha a certidão digital.",
            "Selecione estado, cidade e cartório e informe a matrícula.",
            "Pague a taxa e baixe o arquivo quando ficar pronto.",
            "Guarde a certidão nos documentos do caso.",
          ],
          template: "Cartório: {{cartorio}}\nMatrícula: {{matricula}}\nCertidão: {{tipo}}",
          deadlines: [
            followUp(
              "validade",
              "Certidão perde a validade para escritura",
              30,
              "Validade de 30 dias para atos notariais, segundo o Registro de Imóveis do Brasil.",
            ),
          ],
        },
      ),
      service(
        "registro",
        "Registrar escritura ou contrato",
        "Envio eletrônico do título ao cartório de imóveis. Só o registro transfere a propriedade.",
        RIB,
        {
          questions: [
            text("cartorio", "Cartório e cidade"),
            text("matricula", "Matrícula do imóvel"),
            text("titulo", "Qual título será registrado?"),
            NAME,
          ],
          documents: [
            doc("titulo_doc", "Escritura, contrato com força de escritura ou formal de partilha"),
            doc("itbi", "Comprovante do ITBI ou do ITCD", false),
            ID,
          ],
          steps: [
            "No portal, escolha o protocolo eletrônico de títulos.",
            "Envie o título em formato digital, assinado conforme o cartório exige.",
            "Pague o depósito inicial. O complemento sai depois da análise.",
            "Se vier nota devolutiva, registre a exigência aqui e responda no prazo dela.",
            RECEIPT,
          ],
          template: [
            "Ao Cartório de Registro de Imóveis {{cartorio}}",
            "Requeiro o registro do título abaixo na matrícula {{matricula}}.",
            "Título: {{titulo}}",
            "Apresentante: {{nome}}",
          ].join("\n"),
        },
      ),
    ],
    [FEES],
  ),
  guide(
    "cenprot",
    "Tributário",
    [
      `${PGFN}/protesto-de-certidao-da-divida-ativa-da-uniao`,
      "https://www.pesquisaprotesto.com.br",
    ],
    [
      service(
        "consulta",
        "Consultar e cancelar protesto",
        "A pesquisa é gratuita. Para cancelar pela internet, o credor precisa ter autorizado (anuência).",
        "https://www.pesquisaprotesto.com.br",
        {
          buttonLabel: "Pesquisar protesto",
          questions: [
            text("devedor", "Nome ou empresa, com CPF ou CNPJ"),
            text("cartorio", "Cartório e cidade do protesto", { optional: true }),
            text("credor", "Nome do credor", { optional: true }),
          ],
          documents: [
            doc("comprovante", "Comprovante de pagamento da dívida", false),
            doc("anuencia", "Carta de anuência ou anuência eletrônica", false),
          ],
          steps: [
            "Crie a conta no site e pesquise pelo CPF ou CNPJ.",
            'Abra "Ver detalhes" para saber o cartório e o valor.',
            "Pagou e falta a anuência? Envie o texto abaixo ao credor.",
            "Com a anuência no sistema, gere o boleto das custas e pague.",
            'Espere o status "Cancelamento Efetuado" e pesquise de novo para confirmar.',
          ],
          template: [
            "Prezados,",
            "",
            "A dívida em nome de {{devedor}} foi paga, conforme o comprovante anexo.",
            "Credor: {{credor}}",
            "Cartório do protesto: {{cartorio}}",
            "Peço a emissão da anuência eletrônica para o cancelamento do protesto.",
          ].join("\n"),
        },
      ),
    ],
    [FEES],
  ),
  guide(
    "crc_nacional",
    "Imobiliário e registral",
    ["https://www.registrocivil.org.br", "https://www.cnj.jus.br/info-crc-a3"],
    [
      service(
        "segunda_via",
        "Segunda via de nascimento, casamento ou óbito",
        "Pedido pelo portal oficial dos cartórios de registro civil, com entrega digital ou em papel.",
        "https://www.registrocivil.org.br",
        {
          questions: [
            choice("tipo", "Qual certidão?", ["Nascimento", "Casamento", "Óbito"]),
            text("pessoa", "Nome completo de quem está na certidão"),
            text("data", "Data aproximada do registro"),
            text("cidade", "Cidade e cartório do registro"),
            text("pais", "Nome dos pais", { optional: true }),
          ],
          documents: [doc("copia", "Cópia antiga da certidão, se tiver", false)],
          steps: [
            "Entre no portal e escolha segunda via de certidão.",
            "Informe os dados do registro. Livro, folha e termo aceleram a busca.",
            "Escolha digital ou papel, pague e acompanhe o pedido.",
            RECEIPT,
          ],
          template: [
            "Certidão: {{tipo}}",
            "Nome: {{pessoa}}",
            "Data: {{data}}",
            "Local do registro: {{cidade}}",
            "Pais: {{pais}}",
          ].join("\n"),
        },
      ),
    ],
    [
      FEES,
      "O primeiro registro de nascimento e o de óbito são gratuitos. Quem não pode pagar tem direito à gratuidade também na segunda via.",
    ],
  ),
  guide(
    "censec",
    "Imobiliário e registral",
    ["https://censec.org.br"],
    [
      service(
        "testamento",
        "Certidão sobre testamento",
        "Exigida em todo inventário. Informa se a pessoa que faleceu deixou testamento público ou cerrado.",
        "https://censec.org.br",
        {
          buttonLabel: "Abrir a Censec",
          questions: [
            text("falecido", "Nome completo e CPF de quem faleceu"),
            day("obito", "Data da morte"),
            NAME,
          ],
          documents: [doc("obito_doc", "Certidão de óbito"), ID],
          steps: [
            "Entre na Censec e escolha a busca de testamento (RCTO).",
            "Informe os dados de quem faleceu e anexe a certidão de óbito.",
            "Pague a taxa do estado e baixe a certidão.",
            "Se houver testamento, peça a cópia no cartório indicado antes do inventário.",
          ],
          template: [
            "Falecido(a): {{falecido}}",
            "Data da morte: {{obito}}",
            "Requerente: {{nome}}",
          ].join("\n"),
        },
      ),
    ],
    [FEES, "A busca não alcança testamento particular."],
  ),
  guide(
    "e_notariado",
    "Imobiliário e registral",
    ["https://www.notariado.org.br/e-notariado/", "https://www.e-notariado.org.br"],
    [
      service(
        "ato",
        "Escritura, procuração ou autorização de viagem",
        "Ato feito por videoconferência com o tabelião, com o mesmo valor do ato presencial.",
        "https://www.e-notariado.org.br",
        {
          buttonLabel: "Abrir o e-Notariado",
          questions: [
            choice("ato", "O que você precisa?", [
              "Procuração",
              "Escritura",
              "Autorização de viagem de menor",
              "Reconhecimento de assinatura",
            ]),
            long("partes", "Quem participa? Nome, CPF e estado civil"),
            long("conteudo", "O que o documento precisa dizer?"),
          ],
          documents: [
            ID,
            doc("endereco", "Comprovante de endereço"),
            doc("imovel", "Certidão da matrícula, se envolver imóvel", false),
          ],
          steps: [
            "Emita o certificado notarizado: é gratuito, no cartório credenciado ou por videoconferência.",
            "Escolha o cartório de notas. Atos sobre imóvel seguem regra de território.",
            "Envie o texto e os documentos ao cartório e receba a minuta.",
            "Confira a minuta, faça a videoconferência e assine no aplicativo.",
            RECEIPT,
          ],
          template: "Ato: {{ato}}\nParticipantes: {{partes}}\nConteúdo: {{conteudo}}",
        },
      ),
    ],
    [FEES],
  ),
  guide(
    "serp",
    "Imobiliário e registral",
    [
      "https://www.cnj.jus.br/corregedoriacnj/extrajudicial/sistema-eletronico-dos-registros-publicos-serp/",
    ],
    [
      service(
        "pedido",
        "Pedir em qualquer cartório de registro",
        "O SERP, que o CNJ passou a chamar de Meu Registro em 2026, reúne imóveis, registro civil, títulos e pessoas jurídicas.",
        "https://serp.registros.org.br",
        {
          buttonLabel: "Abrir o Meu Registro",
          questions: [
            choice("registro", "Qual registro?", [
              "Imóveis",
              "Nascimento, casamento ou óbito",
              "Títulos e documentos",
              "Pessoas jurídicas",
            ]),
            text("cidade", "Cidade e cartório"),
            long("pedido", "O que você precisa?"),
          ],
          documents: [
            doc("dados", "Dados do registro: matrícula, livro, folha ou protocolo", false),
          ],
          steps: [
            "Entre com a sua conta e escolha o tipo de registro.",
            "Informe o cartório e o serviço.",
            "Pague a taxa e acompanhe pelo número do pedido.",
            RECEIPT,
          ],
          template: "Registro: {{registro}}\nCartório: {{cidade}}\nPedido: {{pedido}}",
        },
      ),
    ],
    [FEES],
  ),
  guide(
    "rtdpj_brasil",
    "Imobiliário e registral",
    [
      "https://www.rtdbrasil.org.br",
      "https://irtdpjbrasil.org.br/modernizacao-em-acao-as-solucoes-digitais-do-onrtdpj",
    ],
    [
      service(
        "notificacao",
        "Notificação extrajudicial",
        "O cartório entrega a sua carta e certifica o dia do recebimento. Serve de prova em cobrança, aluguel e contrato.",
        "https://www.rtdbrasil.org.br",
        {
          questions: [
            NAME,
            text("destinatario", "Quem será notificado? Nome e endereço"),
            FACTS,
            WANT,
            text("prazo", "Prazo para resposta, em dias"),
          ],
          documents: [ID, doc("contrato", "Contrato ou prova da relação", false)],
          steps: [
            "Crie a conta na Central RTDPJ e escolha notificação extrajudicial.",
            "Envie a carta em PDF, assinada com a conta gov.br ou certificado digital.",
            "Pague a taxa e acompanhe as tentativas de entrega.",
            "Baixe a certidão com a data do recebimento e guarde no caso.",
          ],
          template: [
            "NOTIFICAÇÃO EXTRAJUDICIAL",
            "",
            "Notificante: {{nome}}",
            "Notificado: {{destinatario}}",
            "",
            "{{fatos}}",
            "",
            "Diante disso, notifico para que: {{pedido}}",
            "",
            "Prazo para resposta: {{prazo}} dias a contar do recebimento.",
          ].join("\n"),
        },
      ),
      service(
        "registro",
        "Registrar documento",
        "Dá data certa e guarda uma cópia oficial de contratos, atas, mensagens e outros documentos.",
        "https://www.rtdbrasil.org.br",
        {
          questions: [text("documento", "Qual documento?"), NAME],
          documents: [doc("arquivo", "Documento em PDF, assinado"), ID],
          steps: [
            "Entre na Central RTDPJ e escolha o registro de documentos.",
            "Selecione a cidade do domicílio das partes e envie o arquivo.",
            "Pague a taxa e baixe o documento registrado.",
          ],
          template: "Requeiro o registro do documento: {{documento}}\nApresentante: {{nome}}",
        },
      ),
    ],
    [FEES],
  ),
  guide(
    "cnib",
    "Imobiliário e registral",
    [
      "https://www.registrodeimoveis.org.br/provimento-188-cnj",
      "https://www.cnj.jus.br/novo-sistema-facilita-cumprimento-de-ordens-de-indisponibilidade-de-imoveis/",
    ],
    [
      service(
        "liberar",
        "Descobrir e pedir a liberação de um bloqueio",
        "A CNIB registra ordens de indisponibilidade de imóveis. Só a autoridade que mandou bloquear pode liberar.",
        "https://www.indisponibilidade.org.br",
        {
          questions: [
            NAME,
            text("processo", "Processo que gerou o bloqueio", {
              optional: true,
              help: "O número aparece na averbação da matrícula do imóvel.",
            }),
            text("matricula", "Matrícula do imóvel bloqueado"),
            FACTS,
            WANT,
          ],
          documents: [
            doc("matricula_doc", "Certidão atualizada da matrícula"),
            doc("provas", "Prova do pagamento, da impenhorabilidade ou do excesso"),
          ],
          steps: [
            "Peça a certidão da matrícula: a averbação mostra o processo e o juízo que bloqueou.",
            "O acesso à CNIB exige certificado digital e, para consulta ampla, é restrito a autoridades e cartórios.",
            "Leve o pedido de liberação ao processo de origem. Esse passo costuma exigir advogado.",
            "Depois da decisão, confira se o cancelamento foi averbado na matrícula.",
          ],
          template: petition(
            "Ao juízo que determinou a indisponibilidade",
            "Peço o levantamento da indisponibilidade que recai sobre o imóvel de matrícula {{matricula}}.",
            ["Processo: {{processo}}"],
          ),
        },
      ),
    ],
  ),
];

const LAND: AssistedGuide[] = [
  guide(
    "incra",
    "Ambiental e agrário",
    ["https://www.gov.br/pt-br/orgaos/instituto-nacional-de-colonizacao-e-reforma-agraria"],
    [
      service(
        "regularizacao",
        "Regularizar ocupação em terra federal",
        "Para quem ocupa de forma mansa e pacífica desde antes de 22/07/2008 e cumpre os demais requisitos.",
        "https://sigef.incra.gov.br",
        {
          questions: [
            NAME,
            text("local", "Município, estado e área em hectares"),
            day("desde", "Desde quando ocupa?"),
            long("uso", "Como a terra é usada?"),
          ],
          documents: [
            ID,
            doc("estado_civil", "Certidão de casamento ou prova de união estável", false),
            doc("ocupacao", "Provas da ocupação ao longo do tempo"),
            doc("geo", "Georreferenciamento feito por profissional credenciado"),
          ],
          steps: [
            "Confirme que a terra é federal e não é unidade de conservação, terra indígena ou quilombola.",
            "Faça o pedido no Sigef Titulação ou em uma unidade do Incra.",
            "Acompanhe pelo número do processo.",
            RECEIPT,
          ],
          template: [
            "Requeiro a regularização fundiária da ocupação abaixo.",
            "Requerente: {{nome}}",
            "Local e área: {{local}}",
            "Ocupação desde {{desde}}",
            "Uso da terra: {{uso}}",
          ].join("\n"),
        },
      ),
    ],
  ),
  guide(
    "sigef",
    "Ambiental e agrário",
    ["https://sigef.incra.gov.br"],
    [
      service(
        "certificacao",
        "Certificar imóvel rural",
        "Certificação dos limites do imóvel. É gratuita no Incra, mas quem envia é um profissional credenciado.",
        "https://sigef.incra.gov.br",
        {
          buttonLabel: "Abrir o SIGEF",
          questions: [
            text("imovel", "Nome do imóvel, município e área"),
            text("matricula", "Matrícula e cartório"),
            text("ccir", "Código do imóvel no Incra"),
            choice("sobreposicao", "Há sobreposição com vizinho?", ["Não", "Sim", "Não sei"]),
          ],
          documents: [
            doc("matricula_doc", "Certidão da matrícula"),
            doc("ccir_doc", "CCIR"),
            doc("confrontantes", "Dados e anuência dos vizinhos", false),
          ],
          steps: [
            "Contrate um profissional credenciado. A lista está no próprio SIGEF.",
            "Ele envia a planilha com as coordenadas. Sem sobreposição, a certificação sai na hora.",
            "Havendo sobreposição, peça a análise ou resolva com o vizinho.",
            "Leve a planta e o memorial certificados ao cartório de imóveis.",
          ],
          template: [
            "Imóvel: {{imovel}}",
            "Matrícula: {{matricula}}",
            "Código no Incra: {{ccir}}",
            "Sobreposição: {{sobreposicao}}",
          ].join("\n"),
        },
      ),
    ],
  ),
  guide(
    "sncr",
    "Ambiental e agrário",
    [
      `${GOV}/emitir-o-certificado-de-cadastro-de-imovel-rural-ccir`,
      `${GOV}/incluir-imovel-rural-no-sistema-nacional-de-cadastro-rural`,
    ],
    [
      service(
        "ccir",
        "Emitir o CCIR",
        "Certificado exigido para vender, dividir ou financiar o imóvel rural. Vale um ano e tem taxa conforme o tamanho.",
        "https://sncr.serpro.gov.br/ccir/emissao",
        {
          buttonLabel: "Emitir o CCIR",
          questions: [
            text("codigo", "Código do imóvel no Incra"),
            text("titular", "Nome e CPF ou CNPJ do titular"),
            text("municipio", "Município e estado da sede"),
          ],
          documents: [doc("anterior", "CCIR anterior, se tiver", false)],
          steps: [
            "Confira se o cadastro está atualizado.",
            "Emita o certificado e pague a taxa: sem pagamento, ele não vale.",
            "Baixe o CCIR quitado e guarde no caso.",
          ],
          template: "Código: {{codigo}}\nTitular: {{titular}}\nMunicípio: {{municipio}}",
          deadlines: [
            followUp("validade", "Emitir o CCIR do próximo exercício", 365, "O CCIR vale um ano."),
          ],
        },
      ),
      service(
        "dcr",
        "Cadastrar ou atualizar imóvel rural (DCR)",
        "Declaração gratuita quando o imóvel é novo no cadastro ou mudou de dono, área ou uso.",
        "https://sncr.serpro.gov.br/dcr",
        {
          buttonLabel: "Abrir a declaração",
          questions: [
            text("imovel", "Imóvel, município e área"),
            text("titular", "Titular e CPF ou CNPJ"),
            long("mudanca", "O que mudou?"),
          ],
          documents: [
            doc("matricula_doc", "Matrícula ou documento de posse"),
            ID,
            doc("uso", "Dados de produção e uso da terra"),
          ],
          steps: [
            "Entre com a conta gov.br e preencha a declaração.",
            "Envie os documentos pedidos no manual do Incra.",
            "Espere a atualização para emitir o CCIR.",
            RECEIPT,
          ],
          template: "Imóvel: {{imovel}}\nTitular: {{titular}}\nMotivo: {{mudanca}}",
        },
      ),
    ],
  ),
  guide(
    "spu",
    "Imobiliário e registral",
    [`${GOV}/transferir-titular-de-imovel-da-uniao`],
    [
      service(
        "transferencia",
        "Transferir imóvel da União",
        "Terreno de marinha e outros imóveis federais. Na venda, há laudêmio de 5% e a certidão CAT antes da escritura.",
        "https://sistema.patrimoniodetodos.gov.br/requerimento/14",
        {
          buttonLabel: "Abrir o Portal da SPU",
          questions: [
            text("rip", "RIP do imóvel"),
            text("vendedor", "Quem transfere"),
            text("comprador", "Quem recebe, com CPF ou CNPJ"),
            day("titulo_data", "Data da escritura ou da partilha"),
          ],
          documents: [
            doc("titulo", "Escritura, formal de partilha ou contrato registrado"),
            doc("comprador_doc", "Identidade de quem recebe, ou contrato social"),
            doc("laudemio", "Comprovante do laudêmio e a CAT", false),
          ],
          steps: [
            "Antes da escritura: calcule e pague o laudêmio e emita a CAT, que vale 90 dias.",
            "Depois da escritura registrada, peça a mudança do responsável no Portal da SPU.",
            "Anexe os documentos e acompanhe a resposta.",
            RECEIPT,
          ],
          template: [
            "Requeiro a transferência da titularidade do imóvel da União.",
            "RIP: {{rip}}",
            "Transmitente: {{vendedor}}",
            "Adquirente: {{comprador}}",
            "Data do título: {{titulo_data}}",
          ].join("\n"),
          deadlines: [
            theirDeadline(
              "resposta",
              "Resposta da SPU",
              60,
              "Até 60 dias corridos, segundo a página do serviço.",
            ),
          ],
        },
      ),
    ],
  ),
  guide(
    "icmbio",
    "Ambiental e agrário",
    [
      "https://www.gov.br/icmbio/pt-br/acesso-a-informacao/autuacoes-ambientais/infracoes-ambientais/infracoes-ambientais-1",
    ],
    [
      service(
        "defesa",
        "Defesa de auto de infração ambiental",
        "Multa ou embargo do ICMBio em unidade de conservação. São 20 dias da ciência.",
        "https://www.gov.br/icmbio/pt-br/acesso-a-informacao/autuacoes-ambientais/infracoes-ambientais/infracoes-ambientais-1",
        {
          questions: [
            NAME,
            text("auto", "Número do auto de infração"),
            text("processo", "Número do processo", { optional: true }),
            FACTS,
            WANT,
          ],
          documents: [
            doc("auto_doc", "Auto de infração"),
            ID,
            doc("provas", "Fotos, licenças, mapas e outras provas"),
            PROXY,
          ],
          steps: [
            "Peça acesso ao processo pelo SEI do ICMBio.",
            "Compare defesa, pagamento com desconto, parcelamento e conversão da multa. Aderir à solução legal exige confessar o débito.",
            "Envie a defesa pelo Protocolo Digital do ICMBio.",
            "Depois da instrução pode haver 10 dias para alegações finais. Da decisão, cabe recurso em 20 dias.",
            RECEIPT,
          ],
          template: petition(
            "Ao Instituto Chico Mendes de Conservação da Biodiversidade",
            "Apresento defesa contra o auto de infração indicado.",
            ["Auto de infração: {{auto}}", "Processo: {{processo}}"],
          ),
          deadlines: [
            myDeadline(
              "defesa",
              "Apresentar a defesa",
              20,
              "20 dias da ciência da autuação, segundo o ICMBio.",
            ),
          ],
        },
      ),
    ],
  ),
  guide(
    "ana",
    "Ambiental e agrário",
    [`${GOV}/regularizar-usos-de-recursos-hidricos-de-dominio-da-uniao`],
    [
      service(
        "outorga",
        "Regularizar o uso da água",
        "Outorga para captar, lançar ou barrar água de rio federal. É gratuita e digital. Rio estadual é com o órgão do estado.",
        "https://aguasbrasil.snirh.gov.br",
        {
          buttonLabel: "Abrir a Águas Brasil",
          questions: [
            text("nome", "Usuário, CPF ou CNPJ e contato"),
            text("local", "Rio, município e coordenadas"),
            choice("finalidade", "Para que a água será usada?", [
              "Irrigação",
              "Indústria",
              "Abastecimento",
              "Criação de animais ou peixes",
              "Outra",
            ]),
            long("detalhes", "Volume, área irrigada, cultura e equipamento"),
          ],
          documents: [ID, COMPANY, doc("projeto", "Dados técnicos do uso e do empreendimento")],
          steps: [
            "Confira se o rio é federal: passa por mais de um estado ou fronteira.",
            "Entre na Plataforma Águas Brasil com a conta gov.br e informe o uso.",
            "Uso de baixo risco pode sair na hora. Os demais passam por análise.",
            RECEIPT,
          ],
          template: [
            "Usuário: {{nome}}",
            "Local: {{local}}",
            "Finalidade: {{finalidade}}",
            "Características: {{detalhes}}",
          ].join("\n"),
          deadlines: [
            theirDeadline(
              "analise",
              "Prazo máximo estimado da análise",
              210,
              "De 60 a 210 dias, segundo a página do serviço.",
            ),
          ],
        },
      ),
    ],
  ),
];

export const REGISTRY_GUIDES: AssistedGuide[] = [...FISCAL, ...NOTARY, ...LAND];
