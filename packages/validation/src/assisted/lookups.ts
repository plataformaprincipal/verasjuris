import { z } from "zod";

export type LookupSource = {
  key: string;
  /** Página oficial de pesquisa. {{termo}} vira o texto digitado, quando o site aceita. */
  url: string;
  hint: string;
  checkedAt: string;
};

export const LOOKUP_SOURCES: readonly LookupSource[] = [
  {
    key: "portal_transparencia",
    url: "https://portaldatransparencia.gov.br",
    hint: "Gastos, contratos, convênios, servidores e benefícios do governo federal.",
    checkedAt: "2026-12-24",
  },
  {
    key: "ceis",
    url: "https://portaldatransparencia.gov.br/sancoes/consulta",
    hint: "Empresas inidôneas e suspensas. Em Filtros, escolha o cadastro CEIS e busque pelo nome ou CNPJ.",
    checkedAt: "2026-12-24",
  },
  {
    key: "cnep",
    url: "https://portaldatransparencia.gov.br/sancoes/consulta",
    hint: "Empresas punidas pela Lei Anticorrupção. Em Filtros, escolha o cadastro CNEP.",
    checkedAt: "2026-12-24",
  },
  {
    key: "consumidor_gov",
    url: "https://www.consumidor.gov.br/pages/indicador/geral/abrir",
    hint: "Índice de solução e tempo de resposta de cada empresa, e relatos de consumidores.",
    checkedAt: "2026-12-24",
  },
  {
    key: "procons",
    url: "https://www.consumidor.gov.br/pages/principal/orgaos-gestores",
    hint: "Endereço, telefone e site dos PROCONs e órgãos de defesa do consumidor, por estado.",
    checkedAt: "2026-12-24",
  },
  {
    key: "datajud",
    url: "https://www.cnj.jus.br/tecnologia-da-informacao-e-comunicacao/justica-4-0/jus-br/",
    hint: "Entre no Jus.br com a sua conta gov.br e busque pelo número do processo, CPF, CNPJ ou OAB.",
    checkedAt: "2026-12-24",
  },
  {
    key: "diarios_oficiais",
    url: "https://queridodiario.org.br",
    hint: "Diários oficiais dos municípios já coletados pelo Querido Diário.",
    checkedAt: "2026-12-24",
  },
  {
    key: "ibama",
    url: "https://servicos.ibama.gov.br/ctf/publico/areasembargadas/ConsultaPublicaAreasEmbargadas.php",
    hint: "Áreas embargadas e autos de infração. Pesquise por nome, CPF, CNPJ ou município.",
    checkedAt: "2026-12-24",
  },
  {
    key: "eur_lex",
    url: "https://eur-lex.europa.eu/search.html?scope=EURLEX&type=quick&lang=pt&locale=pt&text={{termo}}",
    hint: "Legislação e jurisprudência da União Europeia, em português quando houver.",
    checkedAt: "2026-12-24",
  },
  {
    key: "lexml",
    url: "https://www.lexml.gov.br/busca/search?keyword={{termo}}",
    hint: "Leis, decretos, súmulas e doutrina de todo o país em uma busca só.",
    checkedAt: "2026-12-24",
  },
  {
    key: "stf",
    url: "https://jurisprudencia.stf.jus.br/pages/search?base=acordaos&queryString={{termo}}",
    hint: "Acórdãos, decisões e súmulas do Supremo. Filtre por ministro e data.",
    checkedAt: "2026-12-24",
  },
  {
    key: "tst",
    url: "https://jurisprudencia.tst.jus.br",
    hint: "Acórdãos e súmulas trabalhistas. Cole o termo no campo de pesquisa livre.",
    checkedAt: "2026-12-24",
  },
  {
    key: "tnu",
    url: "https://www.cjf.jus.br/cjf/pesquisa-de-jurisprudencia",
    hint: "Turma Nacional de Uniformização dos Juizados Federais: previdenciário e servidor.",
    checkedAt: "2026-12-24",
  },
  {
    key: "cjf",
    url: "https://www.cjf.jus.br/cjf/pesquisa-de-jurisprudencia",
    hint: "Pesquisa unificada: STF, STJ, TNU e tribunais regionais federais.",
    checkedAt: "2026-12-24",
  },
  {
    key: "carf",
    url: "https://carf.fazenda.gov.br/sincon/public/pages/ConsultarJurisprudencia/consultarJurisprudenciaCarf.jsf",
    hint: "Acórdãos e súmulas em processos fiscais federais.",
    checkedAt: "2026-12-24",
  },
  {
    key: "planalto",
    url: "https://www4.planalto.gov.br/legislacao/",
    hint: "Constituição, leis e decretos com o texto atualizado.",
    checkedAt: "2026-12-24",
  },
  {
    key: "imprensa_nacional",
    url: "https://www.in.gov.br/consulta/-/buscar/dou?q={{termo}}",
    hint: "Diário Oficial da União. Pesquise nome, CNPJ ou número de portaria entre aspas.",
    checkedAt: "2026-12-24",
  },
  {
    key: "cna_oab",
    url: "https://cna.oab.org.br",
    hint: "Confirme nome, número e situação do advogado.",
    checkedAt: "2026-12-24",
  },
  {
    key: "cnsa_oab",
    url: "https://cnsa.oab.org.br",
    hint: "Confirme o registro de sociedade de advogados.",
    checkedAt: "2026-12-24",
  },
  {
    key: "iti_validar",
    url: "https://validar.iti.gov.br",
    hint: "Envie o PDF assinado e guarde o relatório de conformidade.",
    checkedAt: "2026-12-24",
  },
  {
    key: "icp_brasil",
    url: "https://www.gov.br/iti/pt-br/assuntos/icp-brasil",
    hint: "Autoridades certificadoras, normas e estrutura da certificação digital.",
    checkedAt: "2026-12-24",
  },
  {
    key: "cade",
    url: "https://www.gov.br/cade/pt-br/assuntos/processos",
    hint: "Atos de concentração, condutas e decisões da concorrência.",
    checkedAt: "2026-12-24",
  },
  {
    key: "cgu",
    url: "https://portaldatransparencia.gov.br/sancoes/consulta",
    hint: "Empresas e pessoas punidas: CEIS, CNEP, CEAF e acordos de leniência.",
    checkedAt: "2026-12-24",
  },
  {
    key: "sistema_mediador",
    url: "https://www3.mte.gov.br/sistemas/mediador/",
    hint: "Convenções e acordos coletivos por sindicato, CNPJ ou categoria.",
    checkedAt: "2026-12-24",
  },
  {
    key: "hudoc",
    url: "https://hudoc.echr.coe.int",
    hint: "Decisões da Corte Europeia de Direitos Humanos, em inglês ou francês.",
    checkedAt: "2026-12-24",
  },
  {
    key: "corte_idh",
    url: "https://www.corteidh.or.cr/casos_sentencias.cfm",
    hint: "Sentenças e opiniões da Corte Interamericana, em espanhol.",
    checkedAt: "2026-12-24",
  },
  {
    key: "oit",
    url: "https://normlex.ilo.org",
    hint: "Convenções da OIT, ratificações do Brasil e comentários.",
    checkedAt: "2026-12-24",
  },
  {
    key: "uncitral",
    url: "https://www.uncitral.org/clout/",
    hint: "Decisões sobre venda internacional e arbitragem (CLOUT).",
    checkedAt: "2026-12-24",
  },
  {
    key: "hcch",
    url: "https://www.hcch.net/en/instruments/conventions",
    hint: "Convenções da Haia: situação por país, apostila, citação e subtração de crianças.",
    checkedAt: "2026-12-24",
  },
  {
    key: "wipo",
    url: "https://www.wipo.int/reference/en/",
    hint: "Marcas (Global Brand Database) e patentes (Patentscope) no mundo.",
    checkedAt: "2026-12-24",
  },
];

export const saveLookupSchema = z.object({
  sourceKey: z.string().trim().min(2).max(80),
  term: z.string().trim().min(2, "Diga o que você pesquisou.").max(300),
  resultUrl: z
    .string()
    .trim()
    .url("Cole o endereço completo do resultado.")
    .refine((value) => value.startsWith("https://"), "O endereço precisa começar com https://")
    .optional(),
  notes: z.string().trim().max(4000).optional(),
  documentId: z.string().uuid().optional(),
  legalMatterId: z.string().uuid().optional(),
});
