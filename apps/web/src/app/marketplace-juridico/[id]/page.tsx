import type { Metadata } from "next";
import { OfferView } from "../../../components/market/offer";
import { PublicPageShell } from "../../../components/public-page-shell";

export const metadata: Metadata = { title: "Oferta" };

export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PublicPageShell wide>
      <OfferView id={id} />
    </PublicPageShell>
  );
}
