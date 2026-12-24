import { SESSION_COOKIE } from "@verasjuris/security/constants";
import { ButtonLink, EmptyState } from "@verasjuris/ui";
import {
  Bot,
  Briefcase,
  CalendarDays,
  FileText,
  Hourglass,
  ListChecks,
  Search,
  Store,
} from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { NoticeList } from "../../components/notices";
import { CreateOrganizationForm } from "../../components/organization-forms";
import { activeOrganizationId, getSession } from "../../lib/session";
import { apiInternalUrl } from "../../lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Painel" };

const QUICK = [
  ["/app/juris-one", "Falar com o Juris One", Bot, "ai.use"],
  ["/app/casos", "Casos", Briefcase, "matter.read"],
  ["/app/documentos", "Documentos", FileText, "document.read"],
  ["/app/assistido", "INSS e outros pedidos", ListChecks, "administrative_process.read"],
  ["/app/consultas", "Consultas oficiais", Search, "administrative_process.read"],
  ["/app/marketplace", "Marketplace", Store, null],
] as const;

export default async function DashboardPage() {
  const session = await getSession();
  if (session.state !== "authenticated") return null;
  const activeId = await activeOrganizationId(session.account);
  const organization = session.account.memberships.find((item) => item.organizationId === activeId);
  const permissions = new Set(organization?.permissions ?? []);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;

  const read = async (permission: string, path: string) => {
    if (!organization || !token || !permissions.has(permission)) return null;
    const response = await fetch(
      `${apiInternalUrl()}/v1/organizations/${organization.organizationId}/${path}/overview`,
      { headers: { cookie: `${SESSION_COOKIE}=${token}` }, cache: "no-store" },
    ).catch(() => null);
    return response?.ok ? ((await response.json()) as Record<string, number>) : null;
  };
  const [tasks, calendar, deadlines] = await Promise.all([
    read("task.read", "tasks"),
    read("calendar.read", "calendar"),
    read("deadline.read", "deadlines"),
  ]);
  const numbers = [
    tasks && (["/app/tarefas", "Tarefas", tasks.total, ListChecks] as const),
    calendar &&
      (["/app/agenda", "Compromissos nesta semana", calendar.upcomingWeek, CalendarDays] as const),
    deadlines && (["/app/prazos", "Prazos a conferir", deadlines.suggested, Hourglass] as const),
    deadlines &&
      (["/app/prazos", "Prazos confirmados", deadlines.confirmed, CalendarDays] as const),
  ].filter((item) => item !== null);

  return (
    <div className="vj-stack">
      <h1 className="vj-title">Olá, {session.account.user.displayName.split(" ")[0]}</h1>
      {organization ? null : (
        <EmptyState title="Crie seu espaço de trabalho">
          É onde ficam seus casos, documentos e equipe.
          <CreateOrganizationForm />
        </EmptyState>
      )}
      {numbers.length ? (
        <div className="vj-figures">
          {numbers.map(([href, label, value, Icon]) => (
            <a key={label} href={href}>
              <span>
                <Icon size={18} aria-hidden="true" /> {label}
              </span>
              <strong>{value ?? 0}</strong>
            </a>
          ))}
        </div>
      ) : null}
      <section className="vj-stack" aria-labelledby="atalhos">
        <h2 id="atalhos" className="vj-section-title">
          Atalhos
        </h2>
        <div className="vj-quick">
          {QUICK.filter(([, , , permission]) => !permission || permissions.has(permission)).map(
            ([href, label, Icon]) => (
              <a key={href} href={href}>
                <Icon size={22} aria-hidden="true" />
                {label}
              </a>
            ),
          )}
        </div>
      </section>
      <section className="vj-stack" aria-labelledby="avisos">
        <h2 id="avisos" className="vj-section-title">
          Avisos
        </h2>
        <NoticeList />
        <div>
          <ButtonLink href="/ferramentas" variant="ghost">
            Ver todas as ferramentas
          </ButtonLink>
        </div>
      </section>
    </div>
  );
}
