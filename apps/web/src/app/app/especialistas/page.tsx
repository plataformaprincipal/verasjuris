"use client";

import {
  Breadcrumb,
  ButtonLink,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { ModuleGrid } from "../../../components/store/module-grid";
import { assistant } from "../../../lib/assistant-app";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import { store, type PublicStore } from "../../../lib/store";
import { useOrgContext } from "../../../lib/use-org-context";

export default function SpecialistsPage() {
  const { orgId, ready } = useOrgContext();
  const [data, setData] = useState<{ store: PublicStore; owned: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!orgId) return;
    void Promise.all([store.catalog(), assistant.overview(orgId)]).then(([shop, mine]) => {
      if (isApiFailure(shop)) setError(hubError(shop));
      else if (isApiFailure(mine)) setError(hubError(mine));
      else setData({ store: shop, owned: mine.modules });
    });
  }, [orgId]);
  if (ready && !orgId) {
    return <EmptyState title="Escolha uma organização">A assinatura é da organização.</EmptyState>;
  }
  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando especialistas" />
    );
  }
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Especialistas" }]} />
      <PageHeader
        title="Especialistas"
        description="Cada um trabalha dentro do Juris One, com método e ferramentas próprias."
      />
      <ModuleGrid
        products={data.store.products}
        action={(product) =>
          data.owned.includes(product.sku) ? (
            <ButtonLink href={`/app/juris-one?especialista=${product.sku}`}>Usar agora</ButtonLink>
          ) : product.canBuy ? (
            <ButtonLink href={`/app/assinatura?plano=${product.sku}`} variant="secondary">
              Assinar
            </ButtonLink>
          ) : (
            <span className="vj-state vj-state-neutral">Vendas fechadas</span>
          )
        }
      />
      <p className="vj-hint">
        A IA prepara e você decide. Confira leis, decisões, contas e prazos antes de usar.
      </p>
    </div>
  );
}
