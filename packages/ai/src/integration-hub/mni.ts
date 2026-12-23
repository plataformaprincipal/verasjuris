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

const documentXml = (key: string, type: string, description: string) =>
  `<tip:documento tipoDocumento="${type}" descricao="${description}"` +
  ` mimetype="{{param.${key}_mime}}" nivelSigilo="0">` +
  `<int:conteudo>{{param.${key}}}</int:conteudo></tip:documento>`;

const attachmentXml = (key: string) =>
  `{{#param.${key}}}${documentXml(key, "{{param.tipo_anexo}}", `{{param.${key}_name}}`)}{{/param.${key}}}`;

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
        documentXml("peticao", "{{param.tipo_peticao}}", "{{param.descricao}}") +
        ["anexo1", "anexo2", "anexo3"].map(attachmentXml).join("") +
        `<tip:dataEnvio>{{param.sys_timestamp}}</tip:dataEnvio>` +
        `</ser:entregarManifestacaoProcessual>`,
    ),
    params: [
      processNumber,
      {
        key: "tipo_peticao",
        label: "Código do tipo de petição",
        type: "string",
        required: true,
        pattern: "\\d{1,8}",
        help: "Código numérico aceito pelo tribunal para este tipo de documento.",
      },
      { key: "descricao", label: "Descrição da petição", type: "string", required: true },
      {
        key: "peticao",
        label: "Petição assinada (PDF)",
        type: "document",
        required: true,
        help: "O PDF já precisa estar assinado com o certificado ICP-Brasil do advogado.",
      },
      {
        key: "tipo_anexo",
        label: "Código do tipo de anexo",
        type: "string",
        required: false,
        pattern: "\\d{1,8}",
        help: "Obrigatório quando houver anexos.",
      },
      { key: "anexo1", label: "Anexo 1", type: "document", required: false },
      { key: "anexo2", label: "Anexo 2", type: "document", required: false },
      { key: "anexo3", label: "Anexo 3", type: "document", required: false },
    ],
    mutating: true,
    response: {
      format: "xml",
      success: { path: "sucesso", equals: "true", messagePath: "mensagem" },
      map: {
        protocolo: "protocoloRecebimento",
        data_operacao: "dataOperacao",
        mensagem: "mensagem",
      },
      requiredOutputs: ["protocolo"],
    },
  },
];
