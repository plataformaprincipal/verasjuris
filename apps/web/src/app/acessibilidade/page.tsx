import { ButtonLink } from "@verasjuris/ui";
import type { Metadata } from "next";
import { OpenAccessibility } from "../../components/open-accessibility";
import { PublicPageShell, PublicSection } from "../../components/public-page-shell";

export const metadata: Metadata = {
  title: "Acessibilidade",
  description: "Recursos de acessibilidade do VerasJuris, atalhos de teclado e como pedir ajuda.",
};

const RESOURCES = [
  "Texto de 80% a 200%, com espaço entre letras e linhas.",
  "Alto contraste e fundo escuro.",
  "Destaque de links, botões e da posição do teclado.",
  "Menos animações, guia de leitura, cursor e botões maiores.",
  "Leitura da página em voz alta e Libras pelo VLibras, do governo.",
];

export default function AccessibilityPage() {
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Acessibilidade</h1>
        <p>Ajuste a tela ao seu jeito. As escolhas valem em todas as páginas e na sua conta.</p>
        <div className="vj-inline-actions">
          <OpenAccessibility />
          <ButtonLink href="/acessibilidade/declaracao" variant="secondary">
            Ler a declaração
          </ButtonLink>
        </div>
        <PublicSection title="O que você pode ajustar">
          <ul>
            {RESOURCES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </PublicSection>
        <PublicSection title="Teclado">
          <ul>
            <li>Tab e Shift + Tab andam pelos botões e campos.</li>
            <li>Enter ou espaço ativam o item.</li>
            <li>Esc fecha menus e janelas.</li>
            <li>O primeiro Tab de cada página mostra o atalho para o conteúdo.</li>
          </ul>
        </PublicSection>
        <PublicSection title="Encontrou uma barreira?">
          <p>
            Conte em qual página e com qual recurso você navega pelo{" "}
            <a href="/institucional/contato">contato</a>. Respondemos e corrigimos.
          </p>
        </PublicSection>
      </div>
    </PublicPageShell>
  );
}
