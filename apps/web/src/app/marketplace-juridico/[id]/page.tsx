import { permanentRedirect } from "next/navigation";

/** Links antigos de anúncios individuais: o marketplace agora é centralizado. */
export default function OldOfferPage() {
  permanentRedirect("/marketplace-juridico");
}
