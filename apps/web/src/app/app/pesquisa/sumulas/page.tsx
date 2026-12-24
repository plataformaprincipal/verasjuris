"use client";

import { ResearchCatalogPage } from "../../../../components/research-catalog-page";
import { fetchSummaries } from "../../../../lib/legal-research";

export default function SumulasPage() {
  return (
    <ResearchCatalogPage
      title="Súmulas"
      description="Súmulas salvas, com o link da fonte."
      sourceType="summary"
      href="/app/pesquisa/sumulas"
      emptyTitle="Nenhuma súmula no catálogo"
      emptyDescription="Quando houver registros reais, eles aparecerão aqui."
      fetchItems={fetchSummaries}
    />
  );
}
