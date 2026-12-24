import { redirect } from "next/navigation";

export default function Page() {
  redirect("/app/mensagens?tipo=support&novo=1");
}
