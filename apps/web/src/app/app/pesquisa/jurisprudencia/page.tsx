"use client";

import { ResearchCatalogPage } from "../../../../components/research-catalog-page";
import { fetchCaseLaw } from "../../../../lib/legal-research";

export default function JurisprudenciaPage() {
  return (
    <ResearchCatalogPage
      title="Jurisprudência"
      description="Decisões salvas pela equipe. Confira na fonte antes de citar."
      sourceType="case_law"
      href="/app/pesquisa/jurisprudencia"
      emptyTitle="Nenhuma jurisprudência no catálogo"
      emptyDescription="O catálogo está vazio para esta organização. Nenhum acórdão de exemplo é exibido."
      fetchItems={fetchCaseLaw}
      showCourtFilter
    />
  );
}
