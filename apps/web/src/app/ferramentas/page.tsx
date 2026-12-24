import type { Metadata } from "next";
import { PublicPageShell } from "../../components/public-page-shell";
import { ToolGrid } from "../../components/tool-grid";

export const metadata: Metadata = {
  title: "Ferramentas",
  description: "Tudo que você pode fazer no VerasJuris: casos, prazos, IA, tribunais e mais.",
};

export default async function ToolsPage({
  searchParams,
}: {
  searchParams: Promise<{ categoria?: string; q?: string }>;
}) {
  const { categoria, q } = await searchParams;
  return (
    <PublicPageShell wide>
      <div className="vj-stack">
        <h1 className="vj-title">Ferramentas</h1>
        <p className="vj-lead">O que você pode fazer aqui hoje.</p>
        <ToolGrid
          key={`${categoria}-${q}`}
          {...(categoria ? { group: categoria } : {})}
          {...(q ? { q } : {})}
        />
      </div>
    </PublicPageShell>
  );
}
