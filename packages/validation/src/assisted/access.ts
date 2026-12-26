/**
 * Como a pessoa autoriza alguém na própria conta oficial, sem entregar a senha.
 * Conferido nos sites oficiais em 25/12/2026.
 */
export type OfficialAccess = {
  title: string;
  steps: string[];
  url: string;
  buttonLabel: string;
  /** Como o advogado dá entrada, com o acesso dele. */
  lawyer: string;
};

const RECEITA: OfficialAccess = {
  title: "Autorize no site da Receita Federal",
  steps: [
    "Entre com a sua conta gov.br, nível prata ou ouro.",
    "Cadastre uma Autorização de Acesso com o CPF do advogado e os serviços que ele pode usar.",
    "Escolha a validade. O advogado confirma do lado dele.",
  ],
  url: "https://servicos.receitafederal.gov.br/servico/autorizacoes",
  buttonLabel: "Abrir as autorizações da Receita",
  lawyer:
    "Confirme a Autorização de Acesso e entre no e-CAC com a sua conta gov.br ou o seu certificado digital.",
};

const ACCESS: Record<string, OfficialAccess> = {
  inss: {
    title: "Autorize no Meu INSS",
    steps: [
      "Entre no Meu INSS com a sua conta gov.br, nível prata ou ouro.",
      "Cadastre a procuração eletrônica com os dados do advogado, os serviços e a validade.",
      "Assine com o código que chega no celular.",
      "Essa autorização é só para consulta. Para dar entrada, assine também o termo abaixo.",
    ],
    url: "https://meu.inss.gov.br",
    buttonLabel: "Abrir o Meu INSS",
    lawyer:
      "Dê entrada pelo INSS Digital, com o acesso de advogado do convênio da OAB, e anexe o termo ou a procuração assinada. A procuração eletrônica do Meu INSS serve só para consulta.",
  },
  ecac: RECEITA,
  simples_nacional: RECEITA,
};

const DEFAULT_ACCESS: OfficialAccess = {
  title: "Assine a autorização",
  steps: [
    "Copie o termo abaixo e salve em PDF.",
    "Assine de graça no assinador do gov.br, com a sua conta prata ou ouro.",
    "Mande o arquivo assinado ao advogado.",
  ],
  url: "https://www.gov.br/pt-br/servicos/assinatura-eletronica",
  buttonLabel: "Abrir o assinador do gov.br",
  lawyer:
    "Entre no site oficial com a sua conta ou o seu certificado digital e anexe a procuração assinada pelo cliente.",
};

export const officialAccess = (guideKey: string): OfficialAccess =>
  ACCESS[guideKey] ?? DEFAULT_ACCESS;

/** Termo simples para o cliente assinar. O advogado pode pedir a procuração própria dele. */
export function representationTerm(input: {
  client: string;
  lawyer: { name: string; oabNumber: string; oabState: string };
  service: string;
}): string {
  return [
    "TERMO DE REPRESENTAÇÃO",
    "",
    `Eu, ${input.client || "______________________________"}, CPF ____________________, autorizo ${input.lawyer.name}, inscrição OAB/${input.lawyer.oabState} ${input.lawyer.oabNumber}, a dar entrada, em meu nome, no pedido "${input.service}", a juntar documentos, acompanhar o andamento e cumprir exigências.`,
    "",
    "Esta autorização vale só para este pedido e pode ser cancelada por mim a qualquer momento.",
    "",
    "Cidade e data: ______________________________",
    "Assinatura: ______________________________",
  ].join("\n");
}
