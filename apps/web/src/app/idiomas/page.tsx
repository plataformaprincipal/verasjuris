import type { Metadata } from "next";
import { LanguageSwitcher } from "../../components/locale-provider";
import { PublicPageShell } from "../../components/public-page-shell";

export const metadata: Metadata = { title: "Idiomas" };

export default function LanguagesPage() {
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Idiomas</h1>
        <p>Escolha o idioma da plataforma. A escolha fica salva neste aparelho e na sua conta.</p>
        <div>
          <LanguageSwitcher />
        </div>
        <p>
          Documentos, peças, contratos e políticas legais ficam no idioma em que foram escritos. A
          tradução automática pode mudar o sentido jurídico.
        </p>
      </div>
    </PublicPageShell>
  );
}
