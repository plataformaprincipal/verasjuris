import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Marketplace jurídico",
  description: "Conte o que precisa resolver e acompanhe até a entrega, com pagamento protegido.",
};

export default function MarketplaceJuridicoLayout({ children }: { children: ReactNode }) {
  return children;
}
