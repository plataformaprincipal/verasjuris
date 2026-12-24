import { ButtonLink } from "@verasjuris/ui";
import type { Metadata } from "next";
import { PublicPageShell } from "../../../components/public-page-shell";
import { COMPANY, privacyChannel, supportChannel } from "../../../lib/legal/company";
import { withRedirect } from "../../../lib/safe-redirect";

export const metadata: Metadata = {
  title: "Contato",
  description: "Fale com o atendimento do VerasJuris.",
};

export default function ContactPage() {
  const support = "/app/mensagens?tipo=support&novo=1";
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Contato</h1>
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Tenho conta</h2>
          <p>Abra um atendimento. Você acompanha a resposta em Mensagens.</p>
          <div>
            <ButtonLink href={withRedirect("/entrar", support)}>Abrir atendimento</ButtonLink>
          </div>
        </section>
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Não tenho conta</h2>
          <p>
            Escreva para <a href={`mailto:${supportChannel()}`}>{supportChannel()}</a>.
          </p>
        </section>
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Meus dados e privacidade</h2>
          <p>
            Pedidos da LGPD: <a href={`mailto:${privacyChannel()}`}>{privacyChannel()}</a>.
          </p>
        </section>
        <p className="vj-meta">
          {COMPANY.legalName}, CNPJ {COMPANY.cnpj}. Não envie documentos do seu processo por e-mail.
        </p>
      </div>
    </PublicPageShell>
  );
}
