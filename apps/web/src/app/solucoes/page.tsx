import type { Metadata } from "next";
import { PublicPageShell } from "../../components/public-page-shell";
import { SOLUTIONS } from "../../lib/tools";

export const metadata: Metadata = {
  title: "Para quem é",
  description: "VerasJuris para advogados, escritórios, empresas e clientes.",
};

export default function SolutionsPage() {
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Para quem é o VerasJuris</h1>
        <div className="vj-feature-grid">
          {SOLUTIONS.map((item) => (
            <a key={item.slug} className="vj-card vj-card-link" href={`/solucoes/${item.slug}`}>
              <h2 className="vj-card-title">{item.title}</h2>
              <p>{item.text}</p>
            </a>
          ))}
        </div>
      </div>
    </PublicPageShell>
  );
}
