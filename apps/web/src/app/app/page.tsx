import { EmptyState } from "@verasjuris/ui";
import type { Metadata } from "next";
import { CreateOrganizationForm } from "../../components/organization-forms";
import { Dashboard } from "../../components/workspace/dashboard";
import { hiddenModules } from "../../lib/persona-modules";
import { activeOrganizationId, getSession } from "../../lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Painel" };

const SHORTCUTS = [
  ["/app/juris-one", "Falar com a IA", "ai.use"],
  ["/app/meu-caso", "Contar um caso", null],
  ["/app/marketplace", "Resolver um problema", null],
  ["/app/assistido", "INSS e outros pedidos", "administrative_process.read"],
  ["/app/casos/novo", "Novo caso", "matter.read"],
  ["/app/horas", "Marcar horas", null],
  ["/app/estudos", "Cartões de estudo", null],
  ["/app/documentos", "Enviar documento", "document.read"],
  ["/app/consultas", "Consultas oficiais", "administrative_process.read"],
] as const;

export default async function DashboardPage() {
  const session = await getSession();
  if (session.state !== "authenticated") return null;
  const activeId = await activeOrganizationId(session.account);
  const organization = session.account.memberships.find((item) => item.organizationId === activeId);
  const permissions = new Set(organization?.permissions ?? []);
  const hidden = organization?.persona ? await hiddenModules(organization.persona) : [];
  const shortcuts = SHORTCUTS.filter(
    ([href, , permission]) =>
      (!permission || permissions.has(permission)) &&
      !hidden.some((item) => href === item || href.startsWith(`${item}/`)),
  ).map(([href, label]) => ({ href, label }));
  return (
    <div className="vj-stack">
      <h1 className="vj-title">Olá, {session.account.user.displayName.split(" ")[0]}</h1>
      {organization ? (
        <Dashboard
          key={organization.organizationId}
          orgId={organization.organizationId}
          shortcuts={shortcuts}
        />
      ) : (
        <EmptyState title="Crie seu espaço de trabalho">
          É onde ficam seus casos, documentos e equipe.
          <CreateOrganizationForm />
        </EmptyState>
      )}
    </div>
  );
}
