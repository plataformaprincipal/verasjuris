import type { EmailKind } from "./index.js";

export type EmailTemplateRenderInput = {
  kind: EmailKind;
  subject: string;
  text: string;
  actionUrl?: string;
  preheader?: string;
  /** Textos fixos já traduzidos; sem eles vale o português. */
  lang?: string;
  /** Marca própria do cliente. */
  brand?: { name: string; color: string };
  labels?: { kind: string; action: string; open: string; footer: string };
};

export const EMAIL_LABELS = {
  action: "Continuar no VerasJuris",
  open: "Ou abra:",
  footer:
    "Mensagem automática do VerasJuris. Nunca compartilhe códigos nem links de acesso. Em caso de dúvida, entre pelo endereço oficial.",
};

/**
 * Templates HTML responsivos alinhados à identidade VerasJuris.
 * Não incluir documentos sigilosos nem tokens em HTML além do link de ação.
 */
export function renderTransactionalEmailHtml(input: EmailTemplateRenderInput): string {
  const labels = input.labels ?? { ...EMAIL_LABELS, kind: kindLabel(input.kind) };
  const color = /^#[0-9a-f]{6}$/i.test(input.brand?.color ?? "") ? input.brand!.color : null;
  const preheader = escapeHtml(input.preheader ?? input.subject);
  const bodyParagraphs = escapeHtml(input.text)
    .split(/\n{2,}/)
    .map(
      (block) =>
        `<p style="margin:0 0 16px;line-height:1.55;color:#1c2430;">${block.replace(/\n/g, "<br/>")}</p>`,
    )
    .join("");
  const cta =
    input.actionUrl && isSafeHttpUrl(input.actionUrl)
      ? `<p style="margin:24px 0 8px;">
          <a href="${escapeAttr(input.actionUrl)}"
             style="display:inline-block;background:${color ?? "#0b56f0"};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:600;">
            ${escapeHtml(labels.action)}
          </a>
        </p>
        <p style="margin:0 0 16px;font-size:12px;color:#5b6573;word-break:break-all;">
          ${escapeHtml(labels.open)} ${escapeHtml(input.actionUrl)}
        </p>`
      : "";

  return `<!DOCTYPE html>
<html lang="${escapeAttr(input.lang ?? "pt-BR")}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(input.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f5f7;font-family:'Source Sans 3','Segoe UI',Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f7;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border:1px solid #d9dee5;border-radius:4px;overflow:hidden;">
          <tr>
            <td style="background:${color ?? "#06295b"};padding:20px 24px;color:#ffffff;">
              <div style="font-size:20px;font-weight:700;letter-spacing:0.02em;">${escapeHtml(input.brand?.name ?? "VerasJuris")}</div>
              <div style="font-size:13px;opacity:0.9;margin-top:4px;">${escapeHtml(labels.kind)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px 8px;">
              <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${color ?? "#06295b"};">${escapeHtml(input.subject)}</h1>
              ${bodyParagraphs}
              ${cta}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 24px 24px;font-size:12px;line-height:1.5;color:#5b6573;">
              ${escapeHtml(labels.footer)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function kindLabel(kind: EmailKind): string {
  switch (kind) {
    case "email_verification":
      return "Confirmação de e-mail";
    case "password_reset":
      return "Redefinição de senha";
    case "organization_invitation":
      return "Convite para organização";
    case "order_confirmation":
      return "Confirmação de pedido";
    case "proposal_update":
      return "Atualização de proposta";
    case "payment_update":
      return "Atualização de pagamento";
    case "engagement_update":
      return "Atualização de contratação";
    case "juris_work_update":
      return "Juris One";
    case "security_alert":
      return "Alerta de segurança";
    case "login_code":
      return "Código de acesso";
    case "platform_invitation":
      return "Convite administrativo";
    case "welcome":
      return "Boas-vindas";
    case "password_changed":
      return "Senha alterada";
    default:
      return "Notificação";
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}

function isSafeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function extractActionUrlFromText(text: string): string | undefined {
  const match = text.match(/https?:\/\/[^\s]+/);
  return match?.[0];
}
