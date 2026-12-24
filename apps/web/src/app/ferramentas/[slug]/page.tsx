import { Breadcrumb, ButtonLink } from "@verasjuris/ui";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PublicPageShell } from "../../../components/public-page-shell";
import { ToolCards } from "../../../components/tool-grid";
import { getSession } from "../../../lib/session";
import { withRedirect } from "../../../lib/safe-redirect";
import { findTool, TOOLS } from "../../../lib/tools";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tool = findTool((await params).slug);
  return tool ? { title: tool.name, description: tool.text } : { title: "Ferramenta" };
}

export default async function ToolPage({ params }: Props) {
  const { slug } = await params;
  const tool = findTool(slug);
  if (!tool) notFound();
  if (tool.slug !== slug) redirect(`/ferramentas/${tool.slug}`);
  const session = await getSession();
  const others = TOOLS.filter((item) => item.group === tool.group && item !== tool);
  return (
    <PublicPageShell>
      <div className="vj-stack">
        <Breadcrumb
          items={[{ label: "Ferramentas", href: "/ferramentas" }, { label: tool.name }]}
        />
        <h1 className="vj-title">{tool.name}</h1>
        <p className="vj-lead">{tool.text}</p>
        <ul>
          {tool.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <div className="vj-inline-actions">
          {session.state === "authenticated" ? (
            <ButtonLink href={tool.href}>Abrir</ButtonLink>
          ) : (
            <>
              <ButtonLink href={withRedirect("/cadastro", tool.href)}>
                Criar conta grátis
              </ButtonLink>
              {tool.open ? (
                <ButtonLink href={tool.open} variant="secondary">
                  Usar sem conta
                </ButtonLink>
              ) : null}
            </>
          )}
        </div>
        {others.length ? (
          <>
            <h2 className="vj-section-title">Veja também</h2>
            <ToolCards items={others} />
          </>
        ) : null}
      </div>
    </PublicPageShell>
  );
}
