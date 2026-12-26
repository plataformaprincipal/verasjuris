import { redirect } from "next/navigation";

/** O antigo Control foi substituído pelos espaços, que funcionam para qualquer organização. */
export default function OldControlPage() {
  redirect("/app/espacos");
}
