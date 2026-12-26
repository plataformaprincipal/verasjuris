import type { Metadata } from "next";
import { Needs } from "../../components/market/needs";
import { PublicPageShell } from "../../components/public-page-shell";

export const metadata: Metadata = {
  title: "Marketplace jurídico",
  description:
    "Conte o que precisa resolver. Veja o que dá para fazer sozinho e peça um serviço, com acompanhamento do início ao fim.",
};

const STEPS = [
  ["Você conta", "Escolha o assunto e responda poucas perguntas."],
  ["Nós encaminhamos", "Um profissional conferido recebe o pedido e tem prazo para responder."],
  ["Você aprova", "Veja preço, prazo e registro profissional antes de contratar."],
  ["Você acompanha", "O valor só vai para o profissional depois da entrega."],
] as const;

export default function MarketplacePage() {
  return (
    <PublicPageShell wide>
      <div className="vj-stack">
        <h1 className="vj-title">O que você precisa resolver?</h1>
        <p className="vj-lead">Escolha o assunto. O VerasJuris mostra o caminho.</p>
        <Needs base="/app/marketplace?aba=ajuda&necessidade=" />
        <p>
          Não sabe por onde ir? <a href="/conte-seu-caso">Conte seu caso</a>.
        </p>
        <h2 className="vj-section-title">Como funciona</h2>
        <ol className="vj-bento vj-bento-tight">
          {STEPS.map(([title, text]) => (
            <li key={title} className="vj-tile">
              <strong>{title}</strong>
              <p className="vj-meta">{text}</p>
            </li>
          ))}
        </ol>
        <p>
          É profissional? <a href="/app/marketplace?aba=atender">Atenda pela plataforma</a>.
        </p>
      </div>
    </PublicPageShell>
  );
}
