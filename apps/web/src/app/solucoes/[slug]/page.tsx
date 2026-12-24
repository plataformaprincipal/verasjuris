import { ButtonLink } from "@verasjuris/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicPageShell } from "../../../components/public-page-shell";
import { ToolCards } from "../../../components/tool-grid";
import { findTool, SOLUTIONS } from "../../../lib/tools";

type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => SOLUTIONS.find((item) => item.slug === slug);

export function generateStaticParams() {
  return SOLUTIONS.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = find((await params).slug);
  return item ? { title: item.title, description: item.text } : { title: "Para quem é" };
}

export default async function SolutionPage({ params }: Props) {
  const item = find((await params).slug);
  if (!item) notFound();
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <h1 className="vj-title">{item.title}</h1>
        <p className="vj-lead">{item.text}</p>
        <div className="vj-inline-actions">
          <ButtonLink href="/cadastro">Criar conta grátis</ButtonLink>
          <ButtonLink href="/planos" variant="secondary">
            Ver planos
          </ButtonLink>
        </div>
        <ToolCards items={item.tools.flatMap((slug) => findTool(slug) ?? [])} />
      </div>
    </PublicPageShell>
  );
}
