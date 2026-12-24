import { redirect } from "next/navigation";

/** Endereços antigos do marketplace, que ainda podem estar em e-mails e favoritos. */
export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  const [area, id] = (await params).path ?? [];
  if (area === "contratacoes" && id) redirect(`/app/marketplace/pedidos/${id}`);
  if (area === "solicitacoes") redirect("/app/marketplace?aba=orcamentos");
  redirect("/marketplace-juridico");
}
