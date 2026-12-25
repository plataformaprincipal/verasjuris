import { ButtonLink } from "@verasjuris/ui";
import type { Metadata } from "next";
import { PublicPageShell } from "../../../components/public-page-shell";
import { getCompany } from "../../../lib/site";

export const metadata: Metadata = {
  title: "Sobre",
  description: "O que é o VerasJuris e quem responde por ele.",
};

export default async function AboutPage() {
  const company = await getCompany();
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Sobre o VerasJuris</h1>
        <p className="vj-lead">
          Uma plataforma para organizar o trabalho jurídico e aproximar quem precisa de um advogado
          de quem pode ajudar.
        </p>
        <div className="vj-prose">
          <h2>O que fazemos</h2>
          <p>
            Reunimos casos, prazos, documentos, consultas a fontes oficiais, um assistente de
            inteligência artificial e um marketplace de profissionais.
          </p>
          <h2>O que não fazemos</h2>
          <p>
            Não somos um escritório de advocacia. O serviço jurídico é prestado pelo profissional
            contratado. Não temos vínculo com tribunais, INSS, OAB ou outros órgãos públicos.
          </p>
          <h2>Quem responde</h2>
          <p>
            {company.legalName}, CNPJ {company.cnpj}, {company.forum}.
          </p>
        </div>
        <div>
          <ButtonLink href="/institucional/contato" variant="secondary">
            Falar com a gente
          </ButtonLink>
        </div>
      </div>
    </PublicPageShell>
  );
}
