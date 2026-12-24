import { redirect } from "next/navigation";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/app/marketplace/pedidos/${(await params).id}`);
}
