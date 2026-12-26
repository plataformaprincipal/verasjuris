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
const COMPANY_PROTOCOL = text("protocolo_empresa", "Protocolo da reclamação feita à empresa");
const complaint = (subject: string) =>
  [
    `${subject}: {{empresa}}`,
    "Protocolo na empresa: {{protocolo_empresa}}",
    "O que aconteceu: {{fatos}}",
    "O que eu peço: {{pedido}}",
  ].join("\n");

const DEBT_DEADLINE = theirDeadline(
  "correcao",
  "Correção do cadastro",
  5,
  "5 dias úteis: Código de Defesa do Consumidor, art. 43, §3º, e Súmula 548 do STJ.",
  "business",
);
/** Serasa e SPC: o titular consulta e contesta o próprio cadastro, sem contrato. */
const creditBureau = (key: string, name: string, url: string) =>
  guide(
    key,
    "Consumidor",
    [url, "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm"],
    [
      service(
        "contestar",
        "Consultar o meu CPF e contestar negativação",
        `Veja de graça se há dívida no seu nome na ${name} e peça a correção do que estiver errado ou já pago.`,
        url,
        {
          buttonLabel: "Consultar o meu CPF",
          questions: [
            NAME,
            text("credor", "Empresa que registrou a dívida"),
            text("divida", "Valor, data e contrato que aparecem"),
            choice("motivo", "Por que está errado?", [
              "Já paguei",
              "Não reconheço a dívida",
              "O valor está errado",
              "Tem mais de 5 anos",
              "Não fui avisado antes",
            ]),
            FACTS,
          ],
          documents: [
            ID,
            doc("tela", "Imagem ou PDF da consulta com a dívida"),
            doc("provas", "Comprovante de pagamento, contrato ou boletim de ocorrência", false),
          ],
          steps: [
            "Consulte o seu CPF no site ou aplicativo oficial. É gratuito.",
            "Salve a tela com a dívida, o credor e a data.",
            "Envie o texto abaixo ao credor e ao cadastro, pelo atendimento oficial, e guarde os protocolos.",
            "Sem correção em 5 dias úteis, reclame no Consumidor.gov.br ou no Procon.",
            "Negativação indevida pode gerar indenização. Um advogado avalia o caso.",
            RECEIPT,
          ],
          template: [
            "Contestação de registro em cadastro de inadimplentes",
            "",
            "Titular: {{nome}}",
            "Credor: {{credor}}",
            "Registro contestado: {{divida}}",
            "Motivo: {{motivo}}",
            "Fatos: {{fatos}}",
            "",
            "Peço a correção imediata do registro e a confirmação por escrito, conforme o art. 43, §3º, do Código de Defesa do Consumidor.",
          ].join("\n"),
          deadlines: [DEBT_DEADLINE],
        },
      ),
    ],
    [
      "Consultar o próprio CPF é gratuito.",
      "Consultar o CPF de outra pessoa exige contrato com o fornecedor e motivo permitido por lei. O VerasJuris não faz isso.",
    ],
  );

export const AGENCY_GUIDES: AssistedGuide[] = [
  creditBureau("serasa_experian", "Serasa", "https://www.serasa.com.br"),
  creditBureau("spc_brasil", "base do SPC Brasil", "https://www.spcbrasil.org.br"),
  guide(
    "bry",
    "Administrativo",
    ["https://www.bry.com.br/portal-bry-signer/"],
    [
      service(
        "assinar",
        "Assinar ou enviar documento pela BRy",
        "Assinatura no portal BRy Signer, com a sua conta. Confira no site o que o plano gratuito inclui.",
        "https://www.bry.com.br/portal-bry-signer/",
        {
          buttonLabel: "Abrir a BRy",
          questions: [
            text("documento", "Qual documento será assinado?"),
            text("signatarios", "Quem assina? Nome e e-mail"),
          ],
          documents: [doc("arquivo", "Documento em PDF, na versão final")],
          steps: [
            "Entre na sua conta da BRy e envie o PDF.",
            "Escolha o tipo de assinatura. Para petição e ato que exige certificado, use a qualificada (ICP-Brasil).",
            "Informe quem assina e envie.",
            "Baixe o documento assinado e confira em validar.iti.gov.br.",
            "Guarde o arquivo assinado aqui.",
          ],
          template: "Documento: {{documento}}\nQuem assina: {{signatarios}}",
        },
      ),
    ],
    [
      "Prefere sem sair daqui? Em Assinar, conecte Clicksign, ZapSign, D4Sign, DocuSign ou Autentique.",
    ],
  ),
  guide(
    "autoridades_certificadoras",
    "Administrativo",
    ["https://www.gov.br/iti/pt-br/assuntos/certificado-digital"],
    [
      service(
        "emitir",
        "Emitir ou renovar o certificado digital",
        "Certificado ICP-Brasil para assinar, peticionar e acessar tribunais, Receita e eSocial.",
        "https://www.gov.br/iti/pt-br/assuntos/certificado-digital",
        {
          questions: [
            choice("titular", "Para quem é?", ["Pessoa física (e-CPF)", "Empresa (e-CNPJ)"]),
            choice("uso", "Onde vai usar?", [
              "Peticionar e assinar",
              "Obrigações da empresa",
              "Os dois",
            ]),
            text("vence", "Quando vence o atual?", { optional: true }),
          ],
          documents: [
            ID,
            doc("empresa", "Contrato social e CNPJ, se for e-CNPJ", false),
            doc("endereco", "Comprovante de endereço, se a certificadora pedir", false),
          ],
          steps: [
            "Escolha uma autoridade certificadora credenciada na ICP-Brasil. O site do ITI explica como conferir.",
            "Prefira o tipo A1: é um arquivo e funciona no VerasJuris. O A3 fica em token ou cartão e não pode ser enviado.",
            "Compre no site da certificadora e agende a validação, por vídeo ou presencial.",
            "Baixe o arquivo .pfx, guarde uma cópia segura e não compartilhe a senha.",
            "Abra Minhas conexões e guarde o certificado. O sistema avisa antes de vencer.",
          ],
          template:
            "Certificado: {{titular}}, tipo A1\nUso: {{uso}}\nVencimento do atual: {{vence}}",
        },
      ),
    ],
    [
      "A emissão é paga e o preço muda de uma certificadora para outra. O VerasJuris não vende certificado.",
    ],
  ),
  guide(
    "ans",
    "Consumidor",
    [
      "https://www.gov.br/ans/pt-br/assuntos/consumidor/notificacao-de-intermediacao-preliminar-nip",
    ],
    [
      service(
        "nip",
        "Reclamar do plano de saúde",
        "A operadora tem 5 dias úteis para responder sobre cobertura e 10 dias úteis nos demais assuntos.",
        "https://www.gov.br/ans/pt-br/assuntos/consumidor/notificacao-de-intermediacao-preliminar-nip",
        {
          questions: [
            text("empresa", "Plano de saúde e número da carteirinha"),
            COMPANY_PROTOCOL,
            choice("assunto", "Qual é o assunto?", [
              "Negaram consulta, exame, cirurgia ou remédio",
              "Reajuste ou cobrança",
              "Cancelamento ou contrato",
            ]),
            FACTS,
            WANT,
          ],
          documents: [
            doc("negativa", "Negativa por escrito do plano", false),
            doc("pedido_medico", "Pedido médico ou relatório", false),
            doc("contrato", "Contrato ou boleto", false),
          ],
          steps: [
            "Reclame primeiro ao plano e anote o protocolo.",
            "Registre na ANS pela internet ou pelo telefone 0800 701 9656.",
            "A ANS manda um e-mail perguntando se resolveu. Responda em até 10 dias, senão a reclamação é encerrada.",
            RECEIPT,
          ],
          template: `${complaint("Operadora")}\nAssunto: {{assunto}}`,
          deadlines: [
            theirDeadline(
              "cobertura",
              "Resposta do plano sobre cobertura",
              5,
              "5 dias úteis, segundo a ANS.",
              "business",
            ),
            theirDeadline(
              "demais",
              "Resposta do plano nos demais assuntos",
              10,
              "10 dias úteis, segundo a ANS.",
              "business",
            ),
          ],
        },
      ),
    ],
    ["Risco à vida ou à saúde não espera: procure atendimento e um advogado para medida urgente."],
  ),
  guide(
    "anvisa",
    "Administrativo",
    [
      `${GOV}/apresentar-recurso-administrativo-1a-instancia-auto-de-infracao-sanitaria`,
      "https://www.gov.br/anvisa/pt-br/setorregulado/recursos-administrativos/2a-instancia/perguntas-e-respostas",
    ],
    [
      service(
        "recurso",
        "Recurso administrativo na Anvisa",
        "Contra indeferimento, cancelamento ou penalidade. São 30 dias da intimação nas decisões de análise técnica; na penalidade, confira o prazo da notificação.",
        `${GOV}/apresentar-recurso-administrativo-1a-instancia-auto-de-infracao-sanitaria`,
        {
          questions: [
            text("nome", "Empresa e CNPJ"),
            text("processo", "Processo ou expediente"),
            FACTS,
            WANT,
          ],
          documents: [
            doc("decisao", "Decisão recorrida"),
            COMPANY,
            doc("provas", "Documentos técnicos"),
            PROXY,
          ],
          steps: [
            "Confira o tipo de decisão: cada assunto tem um código de petição.",
            "Entre no SEI da Anvisa como usuário externo, com conta gov.br prata ou ouro.",
            "Envie o recurso e os documentos do checklist.",
            RECEIPT,
          ],
          template: petition(
            "À Agência Nacional de Vigilância Sanitária",
            "Apresento recurso administrativo contra a decisão indicada.",
            ["Processo: {{processo}}"],
          ),
          deadlines: [
            myDeadline(
              "recurso",
              "Protocolar o recurso",
              30,
              "30 dias da intimação (RDC 266/2019, art. 8º). Penalidade segue a Lei 6.437/1977.",
            ),
          ],
        },
      ),
      service(
        "denuncia",
        "Denunciar produto ou estabelecimento",
        "Remédio, alimento, cosmético ou serviço de saúde irregular.",
        "https://falabr.cgu.gov.br",
        {
          buttonLabel: "Abrir o Fala.BR",
          questions: [
            text("produto", "Produto, marca, lote e validade"),
            text("local", "Onde foi comprado ou usado"),
            FACTS,
          ],
          documents: [doc("fotos", "Fotos do rótulo e nota fiscal", false)],
          steps: [
            "No Fala.BR, escolha denúncia e o órgão Anvisa.",
            "Cole o texto e anexe as fotos.",
            RECEIPT,
          ],
          template: "Produto: {{produto}}\nLocal: {{local}}\nFatos: {{fatos}}",
        },
      ),
    ],
  ),
  guide(
    "anatel",
    "Consumidor",
    ["https://www.gov.br/anatel/pt-br/consumidor"],
    [
      service(
        "reclamacao",
        "Reclamar de telefone, internet ou TV",
        "A empresa tem 10 dias corridos para responder. Depois, você tem 10 dias para reabrir, uma única vez.",
        "https://www.anatel.gov.br/consumidor",
        {
          buttonLabel: "Abrir o Anatel Consumidor",
          questions: [
            text("empresa", "Operadora e número da linha ou contrato"),
            COMPANY_PROTOCOL,
            FACTS,
            WANT,
          ],
          documents: [doc("conta", "Contas, contrato ou mensagens", false)],
          steps: [
            "Reclame primeiro à operadora e anote o protocolo. Nas grandes, procure também a ouvidoria.",
            'Entre no Anatel Consumidor, clique em "Registrar solicitação" e escolha "Reclamação".',
            "Cole o texto e anexe as provas. Também dá pelo telefone 1331.",
            "Avalie ou reabra em até 10 dias depois da resposta.",
            RECEIPT,
          ],
          template: complaint("Operadora"),
          deadlines: [
            theirDeadline(
              "resposta",
              "Resposta da operadora",
              10,
              "10 dias corridos, segundo a Anatel.",
            ),
            followUp(
              "reabrir",
              "Último dia para avaliar ou reabrir, se a resposta sair no fim do prazo",
              20,
              "10 dias corridos depois da resposta. Se a empresa responder antes, o seu prazo acaba antes.",
            ),
          ],
        },
      ),
    ],
  ),
  guide(
    "anac",
    "Consumidor",
    [`${GOV}/registrar-reclamacao-contra-empresa-aerea`],
    [
      service(
        "reclamacao",
        "Reclamar de companhia aérea",
        "Atraso, cancelamento, bagagem ou reembolso, pela plataforma Anac Passageiro. A empresa responde em até 10 dias corridos.",
        "https://www.gov.br/anac/pt-br/assuntos/passageiros/anac_passageiro/",
        {
          buttonLabel: "Abrir o Anac Passageiro",
          questions: [
            text("empresa", "Companhia aérea"),
            text("voo", "Voo, trecho e data"),
            text("bilhete", "Número do bilhete ou localizador"),
            COMPANY_PROTOCOL,
            FACTS,
            WANT,
          ],
          documents: [
            doc("bilhete_doc", "Bilhete ou cartão de embarque"),
            doc("gastos", "Recibos de hotel, comida e transporte", false),
          ],
          steps: [
            "Reclame primeiro à companhia e anote o protocolo.",
            "Entre no Anac Passageiro com conta gov.br prata ou ouro.",
            "Registre a reclamação e acompanhe a resposta.",
            "Avalie em até 30 dias depois da resposta.",
            RECEIPT,
          ],
          template: `${complaint("Companhia aérea")}\nVoo: {{voo}}\nBilhete: {{bilhete}}`,
          deadlines: [
            theirDeadline(
              "resposta",
              "Resposta da companhia",
              10,
              "10 dias corridos, segundo a página do serviço.",
            ),
          ],
        },
      ),
    ],
    ["A Anac não paga indenização. Dano material ou moral se pede à empresa ou à Justiça."],
  ),
  guide(
    "susep",
    "Consumidor",
    ["https://www.gov.br/pt-br/orgaos/superintendencia-de-seguros-privados"],
    [
      service(
        "reclamacao",
        "Reclamar de seguradora",
        "Seguro, previdência aberta e capitalização. A reclamação começa na empresa e no Consumidor.gov.br.",
        "https://www.consumidor.gov.br",
        {
          buttonLabel: "Abrir o Consumidor.gov.br",
          questions: [
            text("empresa", "Seguradora e número da apólice"),
            COMPANY_PROTOCOL,
            FACTS,
            WANT,
          ],
          documents: [
            doc("apolice", "Apólice ou certificado"),
            doc("negativa", "Resposta ou negativa da seguradora", false),
            doc("sinistro", "Aviso e documentos do sinistro", false),
          ],
          steps: [
            "Reclame à seguradora e à ouvidoria dela, e guarde o protocolo.",
            "Registre no Consumidor.gov.br, se a empresa participar.",
            "Não resolveu? Procure a ouvidoria da Susep pelo Fala.BR, com o protocolo e a resposta da empresa.",
            RECEIPT,
          ],
          template: complaint("Seguradora"),
        },
      ),
    ],
    [
      "O prazo para cobrar seguro na Justiça é curto. Não espere a reclamação terminar para se orientar.",
    ],
  ),
  guide(
    "anpd",
    "Consumidor",
    [`${GOV}/abrir-requerimento-relacionado-a-lgpd`],
    [
      service(
        "peticao",
        "Reclamar do uso dos seus dados",
        "A empresa não respondeu ou negou um pedido sobre os seus dados pessoais. É preciso provar que você pediu a ela antes.",
        `${GOV}/abrir-requerimento-relacionado-a-lgpd`,
        {
          questions: [
            NAME,
            text("empresa", "Empresa ou órgão, com site ou CNPJ"),
            day("pedido_em", "Quando você fez o pedido à empresa?"),
            choice("direito", "O que você pediu?", [
              "Saber quais dados têm",
              "Corrigir",
              "Apagar",
              "Parar de usar ou de compartilhar",
              "Outro",
            ]),
            FACTS,
          ],
          documents: [
            doc("contato", "Prova do pedido feito à empresa"),
            doc("resposta", "Resposta da empresa, se houve", false),
          ],
          steps: [
            "Peça primeiro à empresa, no canal do encarregado de dados. Use o texto abaixo.",
            "Sem solução, entre no serviço com conta gov.br prata ou ouro.",
            'Escolha "Petição de Titular" e anexe a prova do pedido.',
            'Acompanhe em "Minhas solicitações".',
            RECEIPT,
          ],
          template: [
            "Titular: {{nome}}",
            "Empresa: {{empresa}}",
            "Pedido feito em {{pedido_em}}: {{direito}}",
            "O que aconteceu: {{fatos}}",
            "Peço o atendimento do meu direito, conforme o art. 18 da Lei 13.709/2018 (LGPD).",
          ].join("\n"),
        },
      ),
    ],
  ),
  guide(
    "sei",
    "Administrativo",
    [
      "https://www.gov.br/servicoscompartilhados/pt-br/acesso-a-informacao/assuntos/sistema-eletronico-de-informacoes-sei/usuario-externo",
      "https://www.gov.br/pt-br/temas/protocolo-gov-br",
    ],
    [
      service(
        "peticionar",
        "Protocolar em órgão público",
        "Documento ou pedido a ministério, autarquia ou órgão que usa o SEI ou o Protocolo GOV.BR.",
        "https://www.gov.br/pt-br/temas/protocolo-gov-br",
        {
          questions: [
            text("orgao", "Órgão e setor"),
            NAME,
            text("processo", "Processo, se já existir", { optional: true }),
            FACTS,
            WANT,
          ],
          documents: [ID, COMPANY, PROXY, doc("anexos", "Documentos do pedido", false)],
          steps: [
            "Veja se o órgão está no Protocolo GOV.BR. Se estiver, use a conta gov.br e envie por lá.",
            "Se não estiver, faça o cadastro de usuário externo no SEI do órgão e espere a liberação.",
            "Para ver um processo, peça acesso à unidade onde ele tramita.",
            "O número único do protocolo (NUP) chega por e-mail.",
            RECEIPT,
          ],
          template: petition("Ao órgão {{orgao}}", "Venho apresentar o requerimento abaixo.", [
            "Processo: {{processo}}",
          ]),
        },
      ),
    ],
  ),
  guide(
    "govbr",
    "Administrativo",
    ["https://www.gov.br/governodigital/pt-br"],
    [
      service(
        "conta",
        "Aumentar o nível ou recuperar a conta gov.br",
        "Vários serviços só abrem com conta prata ou ouro.",
        "https://acesso.gov.br",
        {
          buttonLabel: "Abrir a conta gov.br",
          questions: [
            choice("objetivo", "O que você precisa?", [
              "Subir para prata ou ouro",
              "Recuperar a senha",
              "Trocar celular ou e-mail",
              "Suspeita de uso indevido",
            ]),
          ],
          documents: [doc("identidade", "CNH, identidade nova (CIN) ou título de eleitor", false)],
          steps: [
            "Use o aplicativo gov.br no seu celular.",
            "Prata: reconhecimento facial com a CNH ou login pelo seu banco.",
            "Ouro: reconhecimento facial pela Justiça Eleitoral, leitura da CIN ou certificado digital.",
            "Ative a verificação em duas etapas.",
            "Suspeita de uso indevido: troque a senha e veja os acessos e assinaturas recentes.",
          ],
        },
      ),
      service(
        "assinatura",
        "Assinar documento de graça",
        "Assinatura eletrônica avançada do gov.br, para conta prata ou ouro.",
        "https://assinador.iti.br",
        {
          buttonLabel: "Abrir o assinador",
          documents: [doc("arquivo", "Documento em PDF")],
          steps: [
            "Entre com a conta gov.br e envie o PDF.",
            "Marque onde a assinatura vai aparecer e confirme com o código do aplicativo.",
            "Baixe o arquivo assinado e confira em validar.iti.gov.br.",
          ],
        },
      ),
    ],
    ["O VerasJuris nunca pede a sua senha gov.br."],
  ),
  guide(
    "fala_br",
    "Administrativo",
    [
      "https://www.gov.br/acessoainformacao/pt-br",
      "https://www.gov.br/receitafederal/pt-br/canais_atendimento/ouvidoria/sic/prazos",
    ],
    [
      service(
        "informacao",
        "Pedir informação pública",
        "Pela Lei de Acesso à Informação, o órgão responde em 20 dias, prorrogáveis por mais 10. Não precisa dizer o motivo.",
        "https://falabr.cgu.gov.br",
        {
          buttonLabel: "Abrir o Fala.BR",
          questions: [
            text("orgao", "Órgão que tem a informação"),
            long("informacao", "Qual informação você quer?", {
              help: "Seja específico: período, contrato, processo ou documento.",
            }),
            choice("formato", "Como quer receber?", ["Pelo sistema", "Por e-mail"]),
          ],
          steps: [
            'Entre no Fala.BR e escolha "Acesso à informação".',
            "Escolha o órgão e cole o texto.",
            "Negaram? O recurso é em 10 dias da resposta, no próprio sistema.",
            RECEIPT,
          ],
          template: [
            "Órgão: {{orgao}}",
            "Com base na Lei 12.527/2011, solicito: {{informacao}}",
            "Forma de resposta: {{formato}}",
          ].join("\n"),
          deadlines: [
            theirDeadline("resposta", "Resposta do órgão", 20, "Lei 12.527/2011, art. 11, §1º."),
            myDeadline(
              "recurso",
              "Recorrer da negativa",
              10,
              "Lei 12.527/2011, art. 15: 10 dias da ciência da decisão.",
            ),
          ],
        },
      ),
      service(
        "ouvidoria",
        "Reclamação ou denúncia à ouvidoria",
        "Sobre atendimento, servidor ou serviço de órgão público. Resposta em 30 dias, prorrogáveis por mais 30.",
        "https://falabr.cgu.gov.br",
        {
          buttonLabel: "Abrir o Fala.BR",
          questions: [
            text("orgao", "Órgão"),
            choice("tipo", "Tipo", ["Reclamação", "Denúncia", "Solicitação", "Elogio"]),
            FACTS,
            WANT,
          ],
          documents: [doc("provas", "Provas", false)],
          steps: [
            "Entre no Fala.BR e escolha o tipo de manifestação.",
            "Escolha o órgão, cole o texto e anexe as provas.",
            RECEIPT,
          ],
          template: [
            "Órgão: {{orgao}}",
            "Tipo: {{tipo}}",
            "Fatos: {{fatos}}",
            "Pedido: {{pedido}}",
          ].join("\n"),
          deadlines: [
            theirDeadline("resposta", "Resposta da ouvidoria", 30, "Lei 13.460/2017, art. 16."),
          ],
        },
      ),
    ],
  ),
  guide(
    "oab_seccionais",
    "Administrativo",
    ["https://www.oab.org.br"],
    [
      service(
        "inscricao",
        "Inscrição e serviços na OAB",
        "Inscrição principal, suplementar, transferência, sociedade ou certidão. Cada seccional tem formulário e taxa próprios.",
        "https://www.oab.org.br/institucionalconselhofederal/asiseccional",
        {
          buttonLabel: "Encontrar a seccional",
          questions: [
            NAME,
            text("seccional", "Seccional (estado)"),
            choice("tipo", "O que você precisa?", [
              "Inscrição principal",
              "Inscrição suplementar",
              "Transferência",
              "Registro de sociedade",
              "Certidão",
            ]),
          ],
          documents: [
            ID,
            doc("diploma", "Diploma ou certidão de colação de grau", false),
            doc("exame", "Certificado de aprovação no Exame de Ordem", false),
            doc("quitacao", "Quitação eleitoral e militar", false),
          ],
          steps: [
            "Abra o site da seccional e procure o setor de inscrições.",
            "Baixe a lista atualizada de documentos: ela muda de um estado para outro.",
            "Envie o requerimento e pague a taxa.",
            RECEIPT,
          ],
          template: [
            "À OAB, Seccional {{seccional}}",
            "Requerente: {{nome}}",
            "Requeiro: {{tipo}}",
          ].join("\n"),
        },
      ),
      service(
        "representacao",
        "Representar contra advogado",
        "Falta ética, como abandono do caso ou retenção de valores. O processo é sigiloso.",
        "https://www.oab.org.br/institucionalconselhofederal/asiseccional",
        {
          buttonLabel: "Encontrar a seccional",
          questions: [
            NAME,
            text("advogado", "Advogado e número da OAB"),
            text("seccional", "Estado onde aconteceu"),
            FACTS,
            WANT,
          ],
          documents: [
            ID,
            doc("contrato", "Contrato, procuração ou recibos", false),
            doc("provas", "Mensagens e outras provas"),
          ],
          steps: [
            "A representação vai à seccional do estado onde os fatos aconteceram.",
            "Identifique-se: a OAB não aceita representação anônima.",
            "Entregue o texto e as provas pelo canal da seccional.",
            RECEIPT,
          ],
          template: petition(
            "À OAB, Seccional {{seccional}}",
            "Apresento representação contra {{advogado}}.",
          ),
        },
      ),
    ],
  ),
  guide(
    "tces",
    "Administrativo",
    [
      "https://tce.pb.gov.br/wp-content/uploads/2026/03/Guia-da-Ouvidoria-TCE-PB.pdf",
      "https://tce.sp.gov.br/faq/como-apresentar-denuncia-tribunal-contas",
    ],
    [
      service(
        "denuncia",
        "Denunciar uso irregular de dinheiro público",
        "Licitação, contrato, obra ou gasto de estado ou município. Advogado é facultativo.",
        "https://tce.pb.gov.br",
        {
          buttonLabel: "Abrir o TCE da Paraíba",
          questions: [
            NAME,
            text("orgao", "Órgão, prefeitura ou câmara"),
            text("contrato", "Licitação, contrato ou empenho", { optional: true }),
            FACTS,
            WANT,
          ],
          documents: [
            ID,
            doc("endereco", "Comprovante de endereço"),
            doc("provas", "Documentos, fotos ou números de empenho e contrato"),
          ],
          steps: [
            "Outro estado? Procure o Tribunal de Contas do estado do órgão. O botão abre o da Paraíba.",
            "Identifique-se: na Paraíba, denúncia anônima não abre processo formal.",
            "Use o formulário da ouvidoria, o e-mail ouvidoria@tce.pb.gov.br ou o protocolo.",
            "Fatos com mais de 5 anos podem não ser aceitos.",
            RECEIPT,
          ],
          template: petition(
            "Ao Tribunal de Contas do Estado",
            "Apresento denúncia sobre {{orgao}}.",
            ["Licitação, contrato ou empenho: {{contrato}}"],
          ),
        },
      ),
    ],
  ),
];
