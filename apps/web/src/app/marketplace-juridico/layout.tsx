import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Marketplace jurídico",
  description: "Encontre advogados, serviços e modelos digitais, com pagamento protegido.",
};

export default function MarketplaceJuridicoLayout({ children }: { children: ReactNode }) {
  return children;
}
