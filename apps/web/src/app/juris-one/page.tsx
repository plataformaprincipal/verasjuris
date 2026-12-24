import { ButtonLink, PageHeader } from "@verasjuris/ui";
import type { Metadata } from "next";
import { PublicChat } from "../../components/assistant/public-chat";
import { PublicPageShell } from "../../components/public-page-shell";
import { JurisOneRouteChrome } from "../../components/public-route-chrome";

export const metadata: Metadata = {
  title: "Juris One",
  description:
    "Converse grátis com o assistente do VerasJuris sobre dúvidas jurídicas do dia a dia. Não substitui advogado.",
};

export default function JurisOnePage() {
  return (
    <PublicPageShell wide>
      <JurisOneRouteChrome>
        <div className="vj-stack vj-public-chat-page">
          <PageHeader
            title="Juris One"
            description="Tire dúvidas agora, sem cadastro. Com a conta, ele também lê seus arquivos, escreve documentos e organiza seus casos."
          />
          <PublicChat
            ideas={[
              "Fui demitido. Quais são os meus direitos?",
              "O que precisa ter em um contrato de aluguel?",
              "Como funciona a pensão alimentícia?",
            ]}
          />
          <ButtonLink href="/cadastro" variant="secondary">
            Criar conta grátis
          </ButtonLink>
        </div>
      </JurisOneRouteChrome>
    </PublicPageShell>
  );
}
