import type { Metadata } from "next";
import { ButtonLink } from "@verasjuris/ui";
import { CaseAreas } from "../../components/cases/areas";
import { PublicPageShell } from "../../components/public-page-shell";

export const metadata: Metadata = {
  title: "Conte seu caso",
  description:
    "Conte o que aconteceu, por texto ou voz. O VerasJuris organiza os fatos, mostra os documentos e os caminhos gratuitos.",
};

const STEPS = [
  ["Você conta", "Do seu jeito, escrevendo ou falando."],
  ["Nós organizamos", "Fatos, área, documentos e o que falta."],
  ["Você confere", "Nada é usado antes de você confirmar."],
  ["Você escolhe", "Fazer sozinho, usar um kit ou pedir um advogado."],
] as const;

export default function TellYourCasePage() {
  return (
    <PublicPageShell wide>
      <div className="vj-stack">
        <h1 className="vj-title">Conte seu caso</h1>
        <p className="vj-lead">Conte uma vez. É grátis e só você vê.</p>
        <div>
          <ButtonLink href="/app/meu-caso">Contar agora</ButtonLink>
        </div>
        <ol className="vj-bento vj-bento-tight">
          {STEPS.map(([title, text]) => (
            <li key={title} className="vj-tile">
              <strong>{title}</strong>
              <p className="vj-meta">{text}</p>
            </li>
          ))}
        </ol>
        <CaseAreas />
      </div>
    </PublicPageShell>
  );
}
