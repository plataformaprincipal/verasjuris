import type { Metadata } from "next";
import { PublicPageShell } from "../../../components/public-page-shell";
import { getCompany } from "../../../lib/site";

export const metadata: Metadata = {
  title: "Canal de denúncias",
  description: "Como denunciar conteúdo, profissional ou conduta no VerasJuris.",
};

export default async function ReportPage() {
  const company = await getCompany();
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Canal de denúncias</h1>
        <div className="vj-prose">
          <h2>Conteúdo da rede</h2>
          <p>Abra o menu da publicação, do comentário ou do perfil e toque em Denunciar.</p>
          <h2>Pedido do marketplace</h2>
          <p>Abra o pedido e toque em Abrir disputa. O repasse fica parado até a decisão.</p>
          <h2>Outras condutas</h2>
          <p>
            Escreva para <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a>, com
            o que aconteceu e, se tiver, o endereço da página. Você pode pedir sigilo.
          </p>
          <h2>Conduta de advogado</h2>
          <p>Infração ética também pode ser levada à OAB do estado do profissional.</p>
        </div>
      </div>
    </PublicPageShell>
  );
}
