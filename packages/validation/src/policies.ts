import { z } from "zod";

/**
 * Políticas que o Admin edita. `body` é o texto inicial (títulos com "## ", itens com "- ");
 * sem `body`, o site usa o documento que já existe naquela página até haver uma versão publicada.
 */
export const POLICIES = {
  marketplace: {
    title: "Política do marketplace",
    href: "/politicas/marketplace",
    body: `## Quem presta o serviço
O serviço é prestado pelo profissional contratado, que responde por ele. O VerasJuris organiza o pedido, o pagamento, a conversa e o atendimento. A contratação de advogado cria relação direta entre cliente e advogado, com sigilo profissional.

## Como o pedido chega ao profissional
- O cliente conta o que precisa. A plataforma encaminha o pedido a um profissional por vez, conforme a área, o estado, a disponibilidade e a quantidade de atendimentos em andamento.
- O profissional tem prazo para responder. Se recusar ou não responder, o pedido passa ao próximo. Se não houver ninguém, o cliente é avisado e nada é cobrado.
- Não há vitrine, anúncio, destaque pago nem comparação entre profissionais. Ninguém paga para receber pedidos antes.
- Só atende quem teve o cadastro conferido pela administração. Antes de contratar, o cliente vê o nome, a profissão e o registro de quem vai atender.
- Serviço de advocacia só é encaminhado a advogado com a OAB conferida e quando esse encaminhamento estiver liberado na plataforma.

## Pagamento
O cliente paga à plataforma pelo Asaas. O valor fica reservado e só é repassado ao profissional depois da entrega aceita, descontadas a taxa do pagamento e a comissão. O profissional vê todos os descontos antes de receber.

## Comissão da plataforma
- Serviços que não são de advocacia, como tradução, perícia e cálculos: 10% do valor.
- Avaliação de bens, certidões e despachante: 5% do valor.
- Cursos, materiais e produtos digitais de terceiros: 15% do valor.
- Honorários de advogado: nenhuma comissão. O advogado paga apenas o plano que contratar.

## Entrega
O cliente tem 7 dias para confirmar a entrega, pedir ajuste ou abrir disputa. Sem resposta nesse prazo, a entrega é considerada aceita.

## Cancelamento, devolução e disputa
- Antes do início do serviço: devolução integral.
- Depois do início: devolução do que ainda não foi feito.
- Compras pela internet podem ser desfeitas em até 7 dias, salvo serviço já concluído a pedido do cliente.
- Em desacordo, abra uma disputa em até 30 dias. O repasse fica parado até a decisão da administração.

## O que não é permitido
- Cadastro falso, serviço ilegal ou uso de dados de terceiros.
- Pagamento por fora para fugir das regras de proteção.
- Avaliação comprada ou combinada.

O descumprimento pode levar à suspensão da conta e à devolução ao cliente.`,
  },
  "uso-aceitavel": {
    title: "Política de uso aceitável",
    href: "/politicas/uso-aceitavel",
    body: `## Use a plataforma para fins lícitos
Você responde pelo que publica, envia e pede na sua conta. Mantenha a senha em segredo e avise se notar acesso estranho.

## Não é permitido
- Acessar conta, processo ou dado de outra pessoa sem autorização.
- Publicar ofensa, discriminação, ameaça, golpe, spam ou conteúdo ilegal.
- Expor dados sigilosos de clientes, processos em segredo de justiça ou dados de crianças.
- Enviar vírus, sobrecarregar o sistema ou tentar contornar limites, travas e cobranças.
- Usar robôs para copiar conteúdo em massa.
- Apresentar texto da inteligência artificial como verificado sem revisão.

## Rede social
Quem publica responde pelo conteúdo. Qualquer pessoa pode denunciar. A administração analisa, registra a decisão e avisa quem publicou quando um conteúdo é removido.

## O que acontece
Conforme a gravidade: aviso, remoção do conteúdo, suspensão ou encerramento da conta. Você pode pedir revisão pelo atendimento.`,
  },
  ia: {
    title: "Política de inteligência artificial",
    href: "/politicas/ia",
    body: `## Para que serve
O Juris One ajuda a pesquisar, resumir, organizar e redigir. Ele não substitui o advogado e não dá parecer final. Pode errar: confira fatos, prazos, leis e decisões antes de usar.

## O que ele não faz sozinho
Peticionar, assinar, movimentar dinheiro, excluir dados e outras ações sensíveis só acontecem depois da sua autorização, caso a caso, com o conteúdo mostrado antes.

## Seus dados
- O texto e os arquivos que você envia são processados por um fornecedor de inteligência artificial contratado para prestar o serviço.
- Envie só o necessário e evite dados sensíveis que não ajudem na tarefa.
- Cada conta vê apenas os próprios dados.
- Você pode apagar conversas e memórias.

## Limites
O uso é medido em créditos, com limites por conta e para a plataforma inteira. Ao chegar ao limite, o uso para: não há cobrança automática além do que você contratou.

## Transparência
O que foi gerado por inteligência artificial é identificado como tal, e as ações do agente ficam registradas.`,
  },
  seguranca: {
    title: "Política de segurança",
    href: "/politicas/seguranca",
    body: `## Como protegemos
- Tráfego criptografado e senhas guardadas de forma irreversível.
- Credenciais de integrações criptografadas.
- Separação dos dados por organização e por permissão.
- Código por e-mail em todo acesso da equipe administrativa.
- Registro das ações importantes.

## Sua parte
Use senha única, não compartilhe o acesso e encerre as sessões que não reconhecer em Segurança, na sua conta. Nunca pedimos a sua senha, nem a do gov.br.

## Incidentes
Se houver incidente com risco relevante aos seus dados, comunicamos os afetados e a Autoridade Nacional de Proteção de Dados, como manda a LGPD.

## Falhas de segurança
Encontrou uma falha? Avise o atendimento sem acessar dados de outras pessoas nem divulgar o problema antes da correção.`,
  },
  "direitos-autorais": {
    title: "Direitos autorais",
    href: "/politicas/direitos-autorais",
    body: `## O que é seu continua seu
Você mantém os direitos sobre documentos, peças, publicações e produtos que envia. Autoriza a plataforma apenas a guardar, mostrar e entregar esse conteúdo para o serviço funcionar.

## Produtos digitais
Quem vende declara ter os direitos sobre o arquivo. A compra permite usar o arquivo no próprio trabalho. Revender ou distribuir o arquivo não é permitido, salvo autorização do autor.

## Conteúdo da plataforma
A marca, o visual e os textos do VerasJuris não podem ser copiados sem autorização. Textos de leis e decisões judiciais são públicos.

## Violação
Se o seu conteúdo foi usado sem autorização, escreva ao atendimento com o endereço da página, a prova da autoria e o seu contato. Analisamos, ouvimos quem publicou e retiramos o que for irregular.`,
  },
  "verificacao-profissional": {
    title: "Verificação profissional",
    href: "/politicas/verificacao-profissional",
    body: `## O que conferimos
A administração confere o nome, o número e a seccional da OAB informados. O selo "OAB conferida" mostra que a inscrição foi verificada na data da análise.

## O que o selo não significa
Não é indicação, garantia de resultado nem avaliação da qualidade do serviço. Você pode consultar a situação atual no Cadastro Nacional dos Advogados, da OAB.

## Mudanças
O profissional deve avisar sobre suspensão, licença ou cancelamento da inscrição. A administração pode conferir de novo e retirar o selo.

## Informação falsa
Quem informa dados falsos tem o perfil suspenso, e o caso pode ser comunicado à OAB e às autoridades.`,
  },
  "inteligencia-estrategica": {
    title: "Inteligência estratégica e notícias",
    href: "/politicas/inteligencia-estrategica",
    body: `## De onde vêm os dados
As análises usam os documentos que você envia, decisões públicas e cadastros públicos. Cada relatório mostra a fonte, o período, a amostra e a margem dos números. Quando não há material suficiente, dizemos isso e não cobramos.

## O que as análises não são
Não são previsão de resultado, parecer nem perícia oficial. O advogado confere tudo antes de usar. Os números mostram o que já foi decidido, e não o que causou a decisão.

## Pesquisa de patrimônio
- Só advogado com a OAB conferida pode pesquisar, com o número do processo e a finalidade declarada.
- Cada pesquisa, abertura e exportação fica registrada, e há limite por dia.
- Indício nunca é apresentado como fraude comprovada.
- SISBAJUD, RENAJUD, INFOJUD, SNIPER e outros sistemas restritos dependem de ordem judicial. A plataforma escreve o requerimento e lê o resultado que você importar.

## Jurimetria de pessoas
Tratamos só da atuação pública e profissional. Não avaliamos vida pessoal, crença, opinião ou caráter.

## Simulações
O treino de audiência não orienta ninguém a mudar fatos. Depoimento falso é crime.

## Seus documentos
Documento de cliente não vira estatística, não alimenta a base comum e não treina modelo compartilhado. Só quem criou a análise abre o conteúdo. Apagar a análise apaga o relatório.

## Preço
O valor é fixo e aparece antes. Nada é cobrado sobre êxito, valor recuperado ou honorários.

## Notícias
Os resumos são escritos com IA a partir da matéria indicada, com o link para a fonte. As capas são nossas. O veículo que quiser sair da lista pode pedir pelo atendimento.`,
  },
  pagamentos: { title: "Política de pagamentos", href: "/politicas/pagamentos" },
  reembolso: { title: "Cancelamento e reembolso", href: "/politicas/reembolso" },
  cookies: { title: "Política de cookies", href: "/politicas/cookies" },
  lgpd: { title: "Seus direitos na LGPD", href: "/politicas/lgpd" },
  "termos-de-uso": { title: "Termos de uso", href: "/termos-de-uso" },
  "politica-de-privacidade": { title: "Política de privacidade", href: "/politica-de-privacidade" },
  "termos-de-servico": { title: "Termos de serviço", href: "/termos-de-servico" },
} as const satisfies Record<string, { title: string; href: string; body?: string }>;

export type PolicySlug = keyof typeof POLICIES;
export const policySlugSchema = z.enum(Object.keys(POLICIES) as [PolicySlug, ...PolicySlug[]]);

export const savePolicySchema = z
  .object({
    body: z.string().trim().min(100, "O texto está curto demais.").max(60_000),
    publish: z.boolean().default(false),
    /** Quem publica declara que o texto foi revisado por advogado. */
    reviewed: z.boolean().default(false),
  })
  .refine((value) => !value.publish || value.reviewed, {
    message: "Para publicar, confirme que o texto foi revisado.",
    path: ["reviewed"],
  });
export type SavePolicyInput = z.infer<typeof savePolicySchema>;
