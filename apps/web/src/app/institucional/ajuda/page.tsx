import { ButtonLink } from "@verasjuris/ui";
import type { Metadata } from "next";
import { PublicPageShell } from "../../../components/public-page-shell";

export const metadata: Metadata = {
  title: "Central de ajuda",
  description: "Perguntas frequentes sobre o VerasJuris.",
};

const FAQ = [
  {
    q: "Posso testar sem criar conta?",
    a: "Sim. Na página inicial você conversa com o Juris One, conta um prazo e consulta fontes oficiais, com um limite por dia.",
  },
  {
    q: "Como faço para pagar?",
    a: "Escolha o plano em Planos ou em Plano e créditos. O pagamento é por Pix ou cartão, processado pelo Asaas. O acesso é liberado assim que o pagamento é confirmado.",
  },
  {
    q: "Como cancelo ou peço reembolso?",
    a: "Em Plano e créditos, toque em Cancelar. Para pedir devolução, abra um atendimento. As regras aparecem antes da compra.",
  },
  {
    q: "Como contrato um profissional?",
    a: "No Marketplace, conte o que precisa. Nós encaminhamos a um profissional conferido, e você aprova a proposta. O pagamento é feito à plataforma, e o valor só é repassado depois da entrega.",
  },
  {
    q: "A inteligência artificial substitui o advogado?",
    a: "Não. Ela ajuda a pesquisar, resumir e escrever. Pode errar, e o resultado precisa de revisão.",
  },
  {
    q: "O sistema protocola sozinho no INSS ou em tribunais?",
    a: "Não. Ele prepara o pedido, os documentos e o texto. O envio é feito com o seu acesso e só depois da sua autorização.",
  },
  {
    q: "Vocês pedem a minha senha do gov.br?",
    a: "Nunca. Não informe essa senha a ninguém.",
  },
  {
    q: "Como mudo o idioma, a letra ou o contraste?",
    a: "O idioma fica no topo da página. A letra, o contraste e outras opções ficam no botão de acessibilidade.",
  },
];

export default function HelpPage() {
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">Central de ajuda</h1>
        {FAQ.map((item) => (
          <details key={item.q} className="vj-card">
            <summary>
              <strong>{item.q}</strong>
            </summary>
            <p>{item.a}</p>
          </details>
        ))}
        <div>
          <ButtonLink href="/institucional/contato">Falar com o atendimento</ButtonLink>
        </div>
      </div>
    </PublicPageShell>
  );
}
