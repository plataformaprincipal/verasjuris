import { ButtonLink } from "@verasjuris/ui";
import type { Metadata } from "next";
import { PublicPageShell } from "../../../components/public-page-shell";
import { getCompany } from "../../../lib/site";
import { withRedirect } from "../../../lib/safe-redirect";

export const metadata: Metadata = {
  title: "Contato",
  description: "Fale com o atendimento do VerasJuris.",
};

export default async function ContactPage() {
  const company = await getCompany();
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
            Escreva para <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a>
            {company.phone ? ` ou ligue para ${company.phone}` : ""}.
          </p>
        </section>
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Meus dados e privacidade</h2>
          <p>
            Pedidos da LGPD: <a href={`mailto:${company.privacyEmail}`}>{company.privacyEmail}</a>.
          </p>
        </section>
        <p className="vj-meta">
          {company.legalName}, CNPJ {company.cnpj}. Não envie documentos do seu processo por e-mail.
        </p>
      </div>
    </PublicPageShell>
  );
}
