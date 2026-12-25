import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HomeCommercial } from "../components/home-commercial";
import { hostBrand } from "../lib/brand";
import { getSite } from "../lib/site";

export const metadata: Metadata = {
  title: "VerasJuris — O universo jurídico em uma única plataforma",
  description:
    "Gestão, inteligência artificial, serviços jurídicos e ferramentas digitais para profissionais, empresas e clientes.",
  openGraph: {
    title: "VerasJuris",
    description:
      "Gestão, inteligência artificial, serviços jurídicos e ferramentas digitais em uma plataforma.",
  },
};

export default async function HomePage() {
  // No endereço da empresa não há vitrine: a pessoa vai direto para a entrada.
  if (await hostBrand()) redirect("/entrar");
  return <HomeCommercial home={(await getSite())?.home} />;
}
