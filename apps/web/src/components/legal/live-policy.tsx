import type { PolicySlug } from "@verasjuris/validation";
import type { ReactNode } from "react";
import { apiInternalUrl } from "../../lib/types";
import { PublicPageShell } from "../public-page-shell";
import { PolicyText } from "./policy-text";

type Live = {
  title: string;
  body: string | null;
  published: { version: number; at: string } | null;
};

/** Mostra a versão publicada no Admin; sem ela, o documento original da página. */
export async function LivePolicy({ slug, children }: { slug: PolicySlug; children?: ReactNode }) {
  const live = await fetch(`${apiInternalUrl()}/v1/public/policies/${slug}`, {
    next: { revalidate: 60 },
  })
    .then((response) => (response.ok ? (response.json() as Promise<Live>) : null))
    .catch(() => null);
  if (children && !live?.published) return children;
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">{live?.title ?? "Política"}</h1>
        {live?.published ? (
          <p className="vj-meta">
            Versão {live.published.version}, em vigor desde{" "}
            {new Date(live.published.at).toLocaleDateString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            })}
          </p>
        ) : live ? (
          <p className="vj-draft-banner" role="status">
            Texto em revisão jurídica. Ainda não é a versão definitiva.
          </p>
        ) : (
          <p>Não foi possível carregar o texto agora. Tente de novo em instantes.</p>
        )}
        {live?.body ? <PolicyText body={live.body} /> : null}
      </div>
    </PublicPageShell>
  );
}
