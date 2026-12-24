import type { Metadata } from "next";
import { Catalog } from "../../components/market/catalog";
import { PublicPageShell } from "../../components/public-page-shell";
import { RequireAuthCta } from "../../components/require-auth-cta";

export const metadata: Metadata = {
  title: "Marketplace jurídico",
  description:
    "Encontre advogados, serviços e modelos digitais. Peça orçamento, converse e acompanhe o pedido.",
};

export default function MarketplacePage() {
  return (
    <PublicPageShell wide>
      <div className="vj-stack">
        <h1 className="vj-title">Marketplace jurídico</h1>
        <p className="vj-lead">
          Escolha uma oferta ou conte o que precisa e receba orçamentos. O valor só vai para o
          profissional depois da entrega.
        </p>
        <div>
          <RequireAuthCta
            actionLabel="Pedir orçamentos"
            title="Entre para pedir orçamentos"
            message="Descreva o que precisa e receba propostas de profissionais com a OAB conferida."
            redirectTo="/app/marketplace?aba=orcamentos&novo=1"
          />
        </div>
        <Catalog />
      </div>
    </PublicPageShell>
  );
}
