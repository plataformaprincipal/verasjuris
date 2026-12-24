import type { Metadata } from "next";
import { PublicPageShell, PublicSection } from "../../../components/public-page-shell";

export const metadata: Metadata = { title: "Declaração de acessibilidade" };

export default function AccessibilityStatementPage() {
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Declaração de acessibilidade</h1>
        <p>
          O VerasJuris segue como referência a WCAG 2.2, nível AA, e a Lei Brasileira de Inclusão,
          Lei 13.146/2015.
        </p>
        <PublicSection title="Situação atual">
          <p>
            As páginas são verificadas com ferramenta automática e teste de teclado. Ainda não
            passaram por avaliação de uma empresa independente, por isso não afirmamos conformidade
            total.
          </p>
        </PublicSection>
        <PublicSection title="Limites conhecidos">
          <ul>
            <li>
              Arquivos enviados por outras pessoas podem não ter texto selecionável ou descrição.
            </li>
            <li>Sites oficiais abertos a partir daqui seguem as regras de cada órgão.</li>
            <li>O VLibras é um serviço do governo e pode ficar fora do ar.</li>
          </ul>
        </PublicSection>
        <PublicSection title="Fale com a gente">
          <p>
            Use o <a href="/institucional/contato">contato</a> para relatar uma barreira ou pedir um
            conteúdo em outro formato.
          </p>
        </PublicSection>
      </div>
    </PublicPageShell>
  );
}
