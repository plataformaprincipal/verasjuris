import type { Metadata } from "next";
import { FilingCatalogView } from "../../components/filings/catalog";
import { PublicPageShell } from "../../components/public-page-shell";

export const metadata: Metadata = {
  title: "Serviços extrajudiciais",
  description:
    "Cartório, imóveis, nome, INPI, inventário, INSS, impostos e órgãos públicos. A equipe dá entrada e acompanha até o fim.",
};

const STEPS = [
  ["Você escolhe", "O preço aparece antes."],
  ["Envia os documentos", "A lista já vem pronta."],
  ["A equipe dá entrada", "Com a sua autorização."],
  ["Você acompanha", "Protocolo, exigências e resultado."],
] as const;

export default function ExtrajudicialPublicPage() {
  return (
    <PublicPageShell wide>
      <div className="vj-stack">
        <h1 className="vj-title">Resolva sem ir à Justiça</h1>
        <p className="vj-lead">Nossa equipe dá entrada e acompanha até o fim.</p>
        <ol className="vj-bento vj-bento-tight">
          {STEPS.map(([title, text]) => (
            <li key={title} className="vj-tile">
              <strong>{title}</strong>
              <p className="vj-meta">{text}</p>
            </li>
          ))}
        </ol>
        <FilingCatalogView />
      </div>
    </PublicPageShell>
  );
}
