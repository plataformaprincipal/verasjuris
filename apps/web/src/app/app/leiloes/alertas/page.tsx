import { redirect } from "next/navigation";

/** Os alertas ficam junto da busca. */
export default function AlertsPage() {
  redirect("/app/leiloes/buscar");
}
