import type { Metadata } from "next";
import { PublicPageShell } from "../../components/public-page-shell";
import { Network } from "../../components/social/network";

export const metadata: Metadata = {
  title: "Rede",
  description: "Rede de quem trabalha com direito: publicações, stories, pessoas e conversas.",
};

export default function ExplorePage() {
  return (
    <PublicPageShell wide>
      <Network />
    </PublicPageShell>
  );
}
