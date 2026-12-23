import type { IntegrationOperation } from "@verasjuris/types";
import { MNI_OPERATIONS } from "./mni.js";

/**
 * Endereços MNI por tribunal. `published` = consta em página do próprio tribunal ou
 * no índice público do serviço; `pattern` = endereço padrão do PJe sobre o domínio
 * oficial, a confirmar no credenciamento. Nenhum é usado antes da homologação.
 */
export type CourtPreset = {
  key: string;
  name: string;
  system: "pje" | "eproc" | "esaj" | "projudi" | "seeu";
  baseUrl: string;
  evidence: "published" | "pattern";
  source: string;
  /** Só consulta quando o tribunal não publica o recebimento de petições. */
  queryOnly?: true;
  /** Senha derivada do código e da data (Projudi/TJPR). */
  dailyPassword?: true;
  access: string;
};

const TJMA = "https://www.tjma.jus.br/midia/tecnologia/pagina/hotsite/509869/acesso-automatizado";
const TRT15 = "https://trt15.jus.br/transparencia/dados-abertos";
const TJPE = "https://portal.tjpe.jus.br/web/transparencia/tic/dados-abertos";
const TJMRS = "https://www.tjmrs.jus.br/servicos/conectividade";
const TJPR =
  "https://cnjpresentepassadofuturo.tjpr.jus.br/documents/d/planejamento/servico-de-consulta-as-movimentacoes-processuais-publicas-automatizado-scmpp-pdf";
const TJPB = "https://tjpb.jus.br/pje/cadastro-de-pessoas-juridicas";

export const COURT_PRESETS: readonly CourtPreset[] = [
  {
    key: "tjpb-pje-1g",
    name: "TJPB – PJe 1º grau",
    system: "pje",
    baseUrl: "https://pje.tjpb.jus.br/pje/intercomunicacao",
    evidence: "pattern",
    source: TJPB,
    access: "Pedir ao TJPB o endereço do MNI e o credenciamento.",
  },
  {
    key: "tjpb-pje-2g",
    name: "TJPB – PJe 2º grau",
    system: "pje",
    baseUrl: "https://pje.tjpb.jus.br/pje2g/intercomunicacao",
    evidence: "pattern",
    source: TJPB,
    access: "Pedir ao TJPB o endereço do MNI e o credenciamento.",
  },
  {
    key: "tjpe-pje-1g",
    name: "TJPE – PJe 1º grau",
    system: "pje",
    baseUrl: "https://pjemni.app.tjpe.jus.br/1g/servico-intercomunicacao-2.2.2",
    evidence: "published",
    source: TJPE,
    queryOnly: true,
    access: "O TJPE documenta a consulta. Peticionamento depende de confirmação da SETIC.",
  },
  {
    key: "tjpe-pje-2g",
    name: "TJPE – PJe 2º grau",
    system: "pje",
    baseUrl: "https://pjemni.app.tjpe.jus.br/2g/servico-intercomunicacao-2.2.2",
    evidence: "published",
    source: TJPE,
    queryOnly: true,
    access: "O TJPE documenta a consulta. Peticionamento depende de confirmação da SETIC.",
  },
  {
    key: "tjma-pje-1g",
    name: "TJMA – PJe 1º grau",
    system: "pje",
    baseUrl: "https://pje.tjma.jus.br/pje/intercomunicacao",
    evidence: "published",
    source: TJMA,
    access: "Ofício à Diretoria de Informática, com autorização da Presidência.",
  },
  {
    key: "tjma-pje-2g",
    name: "TJMA – PJe 2º grau",
    system: "pje",
    baseUrl: "https://pje2.tjma.jus.br/pje2g/intercomunicacao",
    evidence: "published",
    source: TJMA,
    access: "Ofício à Diretoria de Informática, com autorização da Presidência.",
  },
  {
    key: "trt15-pje-1g",
    name: "TRT15 – PJe 1º grau",
    system: "pje",
    baseUrl: "https://pje.trt15.jus.br/primeirograu/servicosweb/mni222/intercomunicacao",
    evidence: "published",
    source: TRT15,
    access: "Convênio formal com o TRT15.",
  },
  {
    key: "trt15-pje-2g",
    name: "TRT15 – PJe 2º grau",
    system: "pje",
    baseUrl: "https://pje.trt15.jus.br/segundograu/servicosweb/mni222/intercomunicacao",
    evidence: "published",
    source: TRT15,
    access: "Convênio formal com o TRT15.",
  },
  {
    key: "tjmrs-eproc-1g",
    name: "TJM/RS – eproc 1º grau",
    system: "eproc",
    baseUrl: "https://eproc1g.tjmrs.jus.br/eproc/ws/controlador_ws.php?srv=intercomunicacao2.2",
    evidence: "published",
    source: TJMRS,
    access: "Pedir ao TJM/RS usuário e senha do serviço.",
  },
  {
    key: "tjmrs-eproc-2g",
    name: "TJM/RS – eproc 2º grau",
    system: "eproc",
    baseUrl: "https://eproc2g.tjmrs.jus.br/eproc/ws/controlador_ws.php?srv=intercomunicacao2.2",
    evidence: "published",
    source: TJMRS,
    access: "Pedir ao TJM/RS usuário e senha do serviço.",
  },
  {
    key: "tjsp-esaj",
    name: "TJSP – e-SAJ",
    system: "esaj",
    baseUrl: "https://esaj.tjsp.jus.br/mniws/servico-intercomunicacao-2.2.2/intercomunicacao",
    evidence: "published",
    source: "https://esaj.tjsp.jus.br/mniws/servico-intercomunicacao-2.2.2/intercomunicacao?wsdl",
    access: "Pedir ao TJSP usuário e senha do serviço MNI.",
  },
  {
    key: "tjpr-projudi-1g",
    name: "TJPR – Projudi 1º grau",
    system: "projudi",
    baseUrl:
      "https://projudi.tjpr.jus.br/projudi_consulta/webservices/projudiIntercomunicacaoWebService222",
    evidence: "published",
    source: TJPR,
    queryOnly: true,
    dailyPassword: true,
    access: "Pedir ao TJPR usuário e código do SCMPP. O serviço cobre só processos públicos.",
  },
  {
    key: "tjpr-projudi-2g",
    name: "TJPR – Projudi 2º grau",
    system: "projudi",
    baseUrl:
      "https://projudi.tjpr.jus.br/projudi_consulta/webservices/projudiIntercomunicacaoWebService2G222",
    evidence: "published",
    source: TJPR,
    queryOnly: true,
    dailyPassword: true,
    access: "Pedir ao TJPR usuário e código do SCMPP. O serviço cobre só processos públicos.",
  },
  {
    key: "tjpr-projudi-homologacao",
    name: "TJPR – Projudi (ambiente de testes)",
    system: "projudi",
    baseUrl: "https://tst.tjpr.jus.br/projudi/webservices/projudiIntercomunicacaoWebService222",
    evidence: "published",
    source: TJPR,
    queryOnly: true,
    dailyPassword: true,
    access: "Ambiente oficial de testes do TJPR. Pedir usuário e código.",
  },
  {
    key: "tjrr-projudi",
    name: "TJRR – Projudi",
    system: "projudi",
    baseUrl: "https://projudi.tjrr.jus.br/projudi/webservices/projudiIntercomunicacaoWebService",
    evidence: "published",
    source: "https://projudi.tjrr.jus.br/projudi/webservices/projudiIntercomunicacaoWebService",
    access: "Pedir ao TJRR o credenciamento e a versão do MNI em uso.",
  },
  {
    key: "seeu-cnj",
    name: "SEEU – CNJ",
    system: "seeu",
    baseUrl: "https://seeuintegra.pje.jus.br/seeu/webservices/projudiIntercomunicacaoWebService222",
    evidence: "published",
    source: "https://seeuintegra.pje.jus.br/seeu/webservices/projudiIntercomunicacaoWebService222",
    access: "Pedir ao CNJ o credenciamento para integração com o SEEU.",
  },
];

/** Definição técnica do tribunal a partir do modelo MNI. */
export function courtConnector(preset: CourtPreset) {
  const daily = (operation: IntegrationOperation): IntegrationOperation =>
    preset.dailyPassword
      ? {
          ...operation,
          body: String(operation.body).replaceAll("{{cred.senha}}", "{{cred.senha_diaria}}"),
        }
      : operation;
  return {
    operations: MNI_OPERATIONS.filter((item) => !preset.queryOnly || !item.mutating).map(daily),
    limitations: [
      preset.evidence === "pattern" ? "Endereço padrão do PJe, a confirmar com o tribunal." : null,
      preset.queryOnly ? "Só consulta: o tribunal não publica o recebimento de petições." : null,
      preset.access,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
