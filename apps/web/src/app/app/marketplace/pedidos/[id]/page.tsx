import { OrderView } from "../../../../../components/market/order";

export const metadata = { title: "Pedido" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return <OrderView id={(await params).id} />;
}
