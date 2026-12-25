import { redirect } from "next/navigation";

export default function CartPage() {
  redirect("/app/marketplace?aba=pedidos");
}
