import type {
  IntegrationAuthConfig,
  IntegrationOperation,
  IntegrationOperationParam,
} from "@verasjuris/types";

/**
 * Modelo Nacional de Interoperabilidade (CNJ), versão 2.2.2.
 * Tribunais podem usar outra versão ou exigir campos locais: a definição é
 * editável no Admin e só vale depois da homologação com cada tribunal.
 */

const envelope = (inner: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"` +
  ` xmlns:ser="http://www.cnj.jus.br/servico-intercomunicacao-2.2.2/"` +
  ` xmlns:tip="http://www.cnj.jus.br/tipos-servico-intercomunicacao-2.2.2"` +
  ` xmlns:int="http://www.cnj.jus.br/intercomunicacao-2.2.2">` +
  `<soapenv:Header/><soapenv:Body>${inner}</soapenv:Body></soapenv:Envelope>`;

const processNumber: IntegrationOperationParam = {
  key: "numero",
  label: "Número do processo (20 dígitos)",
  type: "string",
  required: true,
  pattern: "\\d{20}",
  help: "Informe os 20 dígitos do número CNJ, sem pontos ou traços.",
};

const petitionXml =
  `<tip:documento tipoDocumento="{{param.tipo_peticao}}" descricao="{{param.descricao}}"` +
  ` mimetype="{{param.peticao_mime}}" nivelSigilo="0">` +
  `<int:conteudo>{{param.peticao}}</int:conteudo></tip:documento>` +
  `{{#each param.anexos}}<tip:documento tipoDocumento="{{param.tipo_anexo}}"` +
  ` descricao="{{item.name}}" mimetype="{{item.mime}}" nivelSigilo="0">` +
  `<int:conteudo>{{item.base64}}</int:conteudo></tip:documento>{{/each}}`;

const partyXml = (list: "autores" | "reus", pole: "AT" | "PA") =>
  `<int:polo polo="${pole}">{{#each param.${list}}}` +
  `<int:parte assistenciaJudiciaria="${pole === "AT" ? "{{param.justica_gratuita}}" : "false"}" intimacaoPendente="0">` +
  `<int:pessoa nome="{{item.nome}}" sexo="{{item.sexo}}" tipoPessoa="{{item.tipoPessoa}}"` +
  `{{#item.nascimento}} dataNascimento="{{item.nascimento}}"{{/item.nascimento}}` +
  `{{#item.documento}} numeroDocumentoPrincipal="{{item.documento}}"{{/item.documento}}>` +
  `{{#item.documento}}<int:documento codigoDocumento="{{item.documento}}"` +
  ` emissorDocumento="Ministério da Fazenda" tipoDocumento="CMF" nome="{{item.nome}}"/>{{/item.documento}}` +
  `{{#item.cep}}<int:endereco cep="{{item.cep}}"><int:logradouro>{{item.logradouro}}</int:logradouro>` +
  `<int:numero>{{item.numero}}</int:numero><int:bairro>{{item.bairro}}</int:bairro>` +
  `<int:cidade>{{item.cidade}}</int:cidade><int:estado>{{item.estado}}</int:estado></int:endereco>{{/item.cep}}` +
  `</int:pessoa>` +
  (pole === "AT"
    ? `<int:advogado nome="{{param.advogado_nome}}" inscricao="{{param.advogado_oab}}"` +
      ` numeroDocumentoPrincipal="{{cred.login}}" intimacao="true" tipoRepresentante="A"/>`
    : "") +
  `</int:parte>{{/each}}</int:polo>`;

const petitionParams: IntegrationOperationParam[] = [
  {
    key: "tipo_peticao",
    label: "Código do tipo de petição",
    type: "string",
    required: true,
    pattern: "\\d{1,12}",
    help: "Código numérico aceito pelo tribunal para este tipo de documento.",
  },
  { key: "descricao", label: "Descrição da petição", type: "string", required: true },
  {
    key: "peticao",
    label: "Petição assinada (PDF)",
    type: "document",
    required: true,
    help: "Assinada com o certificado ICP-Brasil do advogado.",
  },
  {
    key: "tipo_anexo",
    label: "Código do tipo de anexo",
    type: "string",
    required: false,
    pattern: "\\d{1,12}",
    help: "Obrigatório quando houver anexos.",
  },
  { key: "anexos", label: "Anexos", type: "documents", required: false },
];

const filingResponse: IntegrationOperation["response"] = {
  format: "xml",
  success: { path: "sucesso", equals: "true", messagePath: "mensagem" },
  map: {
    protocolo: "protocoloRecebimento",
    data_operacao: "dataOperacao",
    mensagem: "mensagem",
    recibo: "recibo",
    parametros: "parametro",
  },
  requiredOutputs: ["protocolo"],
};

const code = (key: string, label: string, required = true): IntegrationOperationParam => ({
  key,
  label,
  type: "string",
  required,
  pattern: "\\d{1,12}",
  help: "Código numérico da tabela do CNJ ou do tribunal.",
});

export const MNI_AUTH: IntegrationAuthConfig = {
  type: "static",
  fields: [
    {
      key: "login",
      label: "Usuário no tribunal",
      secret: false,
      required: true,
      help: "Em geral, o CPF do advogado credenciado.",
    },
    { key: "senha", label: "Senha no tribunal", secret: true, required: true },
    {
      key: "pfx_base64",
      label: "Certificado A1 (.pfx em Base64)",
      secret: true,
      required: false,
      help: "Só se o tribunal exigir certificado na conexão. Certificado A3 (token) não funciona no servidor.",
    },
    { key: "pfx_password", label: "Senha do certificado", secret: true, required: false },
  ],
  clientCertificate: true,
};

export const MNI_OPERATIONS: IntegrationOperation[] = [
  {
    key: "consultar_processo",
    name: "Consultar processo",
    description: "Cabeçalho e movimentações do processo no tribunal.",
    method: "POST",
    path: "",
    headers: { SOAPAction: '""' },
    bodyType: "xml",
    body: envelope(
      `<ser:consultarProcesso>` +
        `<tip:idConsultante>{{cred.login}}</tip:idConsultante>` +
        `<tip:senhaConsultante>{{cred.senha}}</tip:senhaConsultante>` +
        `<tip:numeroProcesso>{{param.numero}}</tip:numeroProcesso>` +
        `<tip:movimentos>true</tip:movimentos>` +
        `<tip:incluirCabecalho>true</tip:incluirCabecalho>` +
        `<tip:incluirDocumentos>false</tip:incluirDocumentos>` +
        `</ser:consultarProcesso>`,
    ),
    params: [processNumber],
    mutating: false,
    response: {
      format: "xml",
      success: { path: "sucesso", equals: "true", messagePath: "mensagem" },
    },
  },
  {
    key: "peticionar",
    name: "Peticionar em processo existente",
    description:
      "Protocola a petição no tribunal. O protocolo é um ato processual e não pode ser desfeito aqui.",
    method: "POST",
    path: "",
    headers: { SOAPAction: '""' },
    bodyType: "xml",
    body: envelope(
      `<ser:entregarManifestacaoProcessual>` +
        `<tip:idManifestante>{{cred.login}}</tip:idManifestante>` +
        `<tip:senhaManifestante>{{cred.senha}}</tip:senhaManifestante>` +
        `<tip:numeroProcesso>{{param.numero}}</tip:numeroProcesso>` +
        petitionXml +
        `<tip:dataEnvio>{{param.sys_timestamp}}</tip:dataEnvio>` +
        `</ser:entregarManifestacaoProcessual>`,
    ),
    params: [processNumber, ...petitionParams],
    mutating: true,
    response: filingResponse,
  },
  {
    key: "peticao_inicial",
    name: "Protocolar petição inicial",
    description:
      "Distribui um novo processo no tribunal. É um ato processual e não pode ser desfeito aqui.",
    method: "POST",
    path: "",
    headers: { SOAPAction: '""' },
    bodyType: "xml",
    body: envelope(
      `<ser:entregarManifestacaoProcessual>` +
        `<tip:idManifestante>{{cred.login}}</tip:idManifestante>` +
        `<tip:senhaManifestante>{{cred.senha}}</tip:senhaManifestante>` +
        `<tip:dadosBasicos numero="${"0".repeat(20)}" classeProcessual="{{param.classe}}" codigoLocalidade="{{param.localidade}}"` +
        ` nivelSigilo="{{param.sigilo}}"{{#param.competencia}} competencia="{{param.competencia}}"{{/param.competencia}}>` +
        partyXml("autores", "AT") +
        partyXml("reus", "PA") +
        `<int:assunto principal="true"><int:codigoNacional>{{param.assunto}}</int:codigoNacional></int:assunto>` +
        `{{#each param.outros_assuntos}}<int:assunto principal="false">` +
        `<int:codigoNacional>{{item.codigo}}</int:codigoNacional></int:assunto>{{/each}}` +
        `{{#param.processo_vinculado}}<int:processoVinculado numeroProcesso="{{param.processo_vinculado}}"` +
        ` vinculo="{{param.vinculo}}"/>{{/param.processo_vinculado}}` +
        `<int:valorCausa>{{param.valor_causa}}</int:valorCausa>` +
        `</tip:dadosBasicos>` +
        petitionXml +
        `<tip:dataEnvio>{{param.sys_timestamp}}</tip:dataEnvio>` +
        `</ser:entregarManifestacaoProcessual>`,
    ),
    params: [
      code("classe", "Classe processual"),
      code("assunto", "Assunto principal"),
      { key: "outros_assuntos", label: "Outros assuntos (JSON)", type: "json", required: false },
      code("localidade", "Comarca ou localidade"),
      code("competencia", "Competência", false),
      {
        key: "sigilo",
        label: "Nível de sigilo",
        type: "string",
        required: false,
        default: "0",
        options: ["0", "1", "2", "3", "4", "5"],
      },
      {
        key: "justica_gratuita",
        label: "Pede justiça gratuita",
        type: "boolean",
        required: false,
        default: "false",
      },
      {
        key: "valor_causa",
        label: "Valor da causa",
        type: "string",
        required: true,
        pattern: "\\d{1,12}\\.\\d{2}",
        help: "Use ponto nos centavos, como 1500.00.",
      },
      {
        key: "processo_vinculado",
        label: "Processo de origem ou vinculado (20 dígitos)",
        type: "string",
        required: false,
        pattern: "\\d{20}",
        help: "Use em recursos e ações dependentes. São 20 dígitos, sem pontos.",
      },
      {
        key: "vinculo",
        label: "Tipo de vínculo",
        type: "string",
        required: false,
        default: "OR",
        options: ["OR", "DP", "CX", "CT", "AR"],
        help: "OR origem, DP dependência, CX conexão, CT continência, AR rescisória.",
      },
      { key: "autores", label: "Autores (JSON)", type: "json", required: true },
      { key: "reus", label: "Réus (JSON)", type: "json", required: true },
      { key: "advogado_nome", label: "Nome do advogado", type: "string", required: true },
      { key: "advogado_oab", label: "OAB do advogado", type: "string", required: true },
      ...petitionParams,
    ],
    mutating: true,
    response: filingResponse,
  },
];
