import type { ReactNode } from "react";
import { PublicPageShell } from "../../components/public-page-shell";
import { getSession } from "../../lib/session";

export const dynamic = "force-dynamic";

export default async function EducacaoPublicLayout({ children }: { children: ReactNode }) {
  const signedIn = (await getSession()).state === "authenticated";
  return (
    <PublicPageShell wide>
      {children}
      <p className="vj-inline-actions">
        <a href="/educacao/certificados/verificar">Verificar um certificado</a>
        {signedIn ? <a href="/app/educacao">Área do instrutor</a> : null}
      </p>
    </PublicPageShell>
  );
}
