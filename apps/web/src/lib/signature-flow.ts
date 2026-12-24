import {
  hub,
  hubError,
  isApiFailure,
  readConfirmation,
  type HubConfirmation,
  type HubConnector,
} from "./integration-hub";

export type SignatureInput = {
  documentId: string;
  title: string;
  signerName: string;
  signerEmail: string;
  message: string;
};

type Values = Record<string, unknown>;
type Step = {
  operation: string;
  label: string;
  params: (input: SignatureInput, done: Values) => Values;
};

/** O que cada serviço exige para o convite sair. Os nomes seguem o catálogo da Central. */
export const SIGNATURE_FLOWS: Record<string, Step[]> = {
  clicksign: [
    { operation: "criar_envelope", label: "Criando", params: (i) => ({ nome: i.title }) },
    {
      operation: "incluir_documento",
      label: "Enviando o documento",
      params: (i, d) => ({ envelope_id: d.envelope_id, documento: i.documentId }),
    },
    {
      operation: "incluir_signatario",
      label: "Incluindo quem assina",
      params: (i, d) => ({
        envelope_id: d.envelope_id,
        signatario_nome: i.signerName,
        signatario_email: i.signerEmail,
      }),
    },
    {
      operation: "exigir_assinatura",
      label: "Pedindo a assinatura",
      params: (_i, d) => pick(d, ["envelope_id", "documento_id", "signatario_id"]),
    },
    {
      operation: "exigir_token_email",
      label: "Exigindo confirmação por e-mail",
      params: (_i, d) => pick(d, ["envelope_id", "documento_id", "signatario_id"]),
    },
    {
      operation: "enviar_envelope",
      label: "Enviando o convite",
      params: (_i, d) => pick(d, ["envelope_id"]),
    },
  ],
  zapsign: [
    {
      operation: "criar_documento",
      label: "Enviando o convite",
      params: (i) => ({
        titulo: i.title,
        documento: i.documentId,
        signatario_nome: i.signerName,
        signatario_email: i.signerEmail,
        enviar_email: true,
      }),
    },
  ],
  docusign: [
    {
      operation: "enviar_envelope",
      label: "Enviando o convite",
      params: (i) => ({
        assunto: i.title,
        documento: i.documentId,
        signatario_nome: i.signerName,
        signatario_email: i.signerEmail,
      }),
    },
  ],
  autentique: [
    {
      operation: "criar_documento",
      label: "Enviando o convite",
      params: (i) => ({
        titulo: i.title,
        documento: i.documentId,
        signatario_email: i.signerEmail,
      }),
    },
  ],
  d4sign: [
    {
      operation: "enviar_documento",
      label: "Enviando o documento",
      params: (i, d) => ({ cofre: d.cofre, titulo: i.title, documento: i.documentId }),
    },
    {
      operation: "incluir_signatario",
      label: "Incluindo quem assina",
      params: (i, d) => ({ documento_id: d.documento_id, signatario_email: i.signerEmail }),
    },
    {
      operation: "enviar_assinatura",
      label: "Enviando o convite",
      params: (i, d) => ({ documento_id: d.documento_id, mensagem: i.message }),
    },
  ],
};

const pick = (values: Values, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, values[key]]));

/** Serviços conectados que conseguem cumprir todas as etapas. */
export const signatureProviders = (items: HubConnector[]) =>
  items.filter((item) =>
    SIGNATURE_FLOWS[item.key]?.every((step) =>
      item.operations.some((operation) => operation.key === step.operation && operation.available),
    ),
  );

export type SignatureResult =
  | { status: "sent"; link: string | null }
  | { status: "confirm"; confirmation: HubConfirmation }
  | { status: "failed"; message: string; partial: boolean };

/**
 * Executa as etapas em ordem. Sem `confirmed`, para na primeira cotação e devolve o custo,
 * antes de qualquer envio. `runKey` impede que um novo clique repita uma etapa já feita.
 */
export async function sendForSignature(
  orgId: string,
  provider: string,
  input: SignatureInput,
  extra: Values,
  options: { confirmed: boolean; runKey: string; onStep: (label: string) => void },
): Promise<SignatureResult> {
  const done: Values = { ...extra };
  let completed = 0;
  for (const step of SIGNATURE_FLOWS[provider] ?? []) {
    options.onStep(step.label);
    const body = {
      params: step.params(input, done),
      idempotencyKey: `${options.runKey}-${step.operation}`,
    };
    let res = await hub.execute(orgId, provider, step.operation, body);
    if (isApiFailure(res)) {
      const confirmation = readConfirmation(res);
      if (confirmation && !options.confirmed) return { status: "confirm", confirmation };
      if (confirmation) {
        res = await hub.execute(orgId, provider, step.operation, {
          ...body,
          confirm: confirmation,
        });
      }
    }
    if (isApiFailure(res)) {
      return { status: "failed", message: hubError(res), partial: completed > 0 };
    }
    if (res.execution.status !== "succeeded") {
      return {
        status: "failed",
        message: res.execution.message ?? "O serviço não confirmou o envio.",
        partial: completed > 0 || res.execution.status === "uncertain",
      };
    }
    Object.assign(done, res.output ?? {});
    completed += 1;
  }
  return {
    status: "sent",
    link: typeof done.link_assinatura === "string" ? done.link_assinatura : null,
  };
}
