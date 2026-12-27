import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell, type NavGroup, type NavIcon } from "../../components/app-shell";
import { BrandProvider } from "../../components/brand";
import { BrandMark } from "../../components/brand-mark";
import { LocalizedSessionUnavailable } from "../../components/i18n-states";
import { hostBrand, organizationBrand } from "../../lib/brand";
import { hiddenModules } from "../../lib/persona-modules";
import { activeOrganizationId, getSession } from "../../lib/session";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (session.state === "anonymous") redirect("/entrar");
  if (session.state === "unavailable") {
    return <LocalizedSessionUnavailable message={session.message} />;
  }
  const activeId = await activeOrganizationId(session.account);
  const organization =
    session.account.memberships.find((item) => item.organizationId === activeId) ?? null;
  const permissions = new Set(organization?.permissions ?? []);
  const showProfiles =
    Boolean(organization) ||
    session.account.memberships.some(
      (membership) =>
        membership.permissions.includes("profiles.read") ||
        membership.permissions.includes("profiles.update_self") ||
        membership.permissions.includes("profiles.manage"),
    );
  const can = (...keys: string[]) => keys.some((key) => permissions.has(key));
  const has = Boolean(organization);
  const hidden = new Set(organization?.persona ? await hiddenModules(organization.persona) : []);
  type Entry = readonly [href: string, label: string, icon: NavIcon, show: boolean];
  const groups: Array<{ label: string; entries: Entry[] }> = [
    {
      label: "",
      entries: [
        ["/app", "Painel", "painel", true],
        [
          "/app/juris-one",
          "Juris One",
          "ia",
          has && can("ai.use", "ai.usage.read", "ai.jobs.read", "legal_analysis.read"),
        ],
        [
          "/app/especialistas",
          "Especialistas",
          "ia",
          has && can("ai.use", "ai.usage.read", "ai.jobs.read", "legal_analysis.read"),
        ],
        ["/app/meu-caso", "Conte seu caso", "atendimentos", has],
        ["/app/acompanhar", "Acompanhamento", "tarefas", has],
        ["/app/mensagens", "Mensagens", "comunicacao", true],
        ["/app/avisos", "Avisos", "avisos", true],
        ["/app/marketplace", "Marketplace", "marketplace", true],
        ["/explorar", "Rede", "rede", true],
        ["/app/espacos", "Espaços", "espacos", has],
        ["/ferramentas", "Todas as ferramentas", "ferramentas", true],
      ],
    },
    {
      label: "Trabalho",
      entries: [
        ["/app/gestao", "GestaoJuris", "painel", has],
        ["/app/casos", "Casos", "casos", can("matter.read")],
        ["/app/prazos", "Prazos", "prazos", can("deadline.read")],
        ["/app/intimacoes", "Intimações", "intimacoes", can("judicial_process.read")],
        ["/app/agenda", "Agenda", "agenda", can("calendar.read")],
        ["/app/tarefas", "Tarefas", "tarefas", can("task.read")],
        ["/app/horas", "Horas", "horas", has],
        ["/app/estudos", "Estudos", "estudos", true],
        ["/app/entendimentos", "Entendimentos", "pesquisa", has],
        ["/app/diligencias", "Diligências", "tarefas", can("diligence.read")],
        ["/app/estrategia", "Strategic Intelligence", "ia", has],
        ["/app/jurimetria", "Jurimetria", "pesquisa", has],
        ["/app/fixador", "Fixador de casos", "atendimentos", has],
        ["/app/pesquisa", "Pesquisa jurídica", "pesquisa", can("legal_research.read")],
      ],
    },
    {
      label: "Documentos",
      entries: [
        ["/app/documentos", "Arquivos", "documentos", can("document.read")],
        [
          "/app/documentos-juridicos",
          "Modelos e peças",
          "documentos-juridicos",
          can("legal_template.read", "legal_draft.read"),
        ],
        ["/app/comparador", "Comparador", "comparador", can("legal_comparison.read")],
        ["/app/contratos", "Contratos", "contratos", can("contract.read")],
        ["/app/assinar", "Assinar", "assinar", can("integration.read")],
      ],
    },
    {
      label: "Órgãos e tribunais",
      entries: [
        [
          "/app/assistido",
          "INSS e outros pedidos",
          "assistido",
          can("administrative_process.read"),
        ],
        ["/app/consultas", "Consultas", "consultas", can("administrative_process.read")],
        ["/app/peticionar", "Peticionar", "documentos-juridicos", can("integration.read")],
        ["/app/inpi", "INPI", "inpi", can("administrative_process.read")],
        ["/app/procedimentos", "Órgãos", "procedimentos", can("administrative_process.read")],
        ["/app/extrajudicial", "Extrajudicial", "documentos", has],
        ["/app/oportunidades-publicas/buscar", "Licitações", "oportunidades", has],
      ],
    },
    {
      label: "Clientes",
      entries: [
        ["/app/crm", "Visão geral", "crm", can("crm.read")],
        ["/app/crm/clientes", "Clientes", "clientes", can("crm.read")],
        ["/app/crm/leads", "Interessados", "leads", can("crm.read")],
        ["/app/crm/contatos", "Contatos", "contatos", can("crm.read")],
        ["/app/atendimentos", "Atendimentos", "atendimentos", can("intake.read")],
        ["/app/pipeline", "Funil", "pipeline", can("pipeline.read")],
        ["/app/comunicacao", "Comunicação", "comunicacao", can("communication.read")],
        [
          "/app/advogado-online",
          "Consulta on-line",
          "advogado-online",
          can(
            "online_lawyer.match.read",
            "online_lawyer.consultation.read",
            "online_lawyer.availability.manage",
          ),
        ],
      ],
    },
    {
      label: "Áreas do direito",
      entries: [
        ["/app/previdenciario", "Previdenciário", "previdenciario", can("previdentiary.read")],
        ["/app/trabalhista", "Trabalhista", "trabalhista", can("labor.read")],
        ["/app/tributario", "Tributário", "tributario", can("tax.read")],
        ["/app/leiloes/buscar", "Leilões", "leiloes", has],
        ["/app/areas", "Outras áreas", "areas", can("matter.read", "legal_area_module.read")],
      ],
    },
    {
      label: "Gestão",
      entries: [
        [
          "/app/financeiro",
          "Financeiro",
          "financeiro",
          can(
            "finance.read",
            "finance.payment.read",
            "finance.ledger.read",
            "finance.reconciliation.read",
            "finance.treasury.read",
          ),
        ],
        ["/app/organizacao", "Organização", "organizacao", has],
        ["/app/participantes", "Equipe", "participantes", can("member.read")],
        ["/app/auditoria", "Auditoria", "auditoria", can("audit.read")],
        ["/app/educacao", "Cursos", "educacao", can("education.read")],
      ],
    },
    {
      label: "Conta",
      entries: [
        ["/app/conta", "Minha conta", "conta", true],
        ["/app/ambientes", "Ambientes", "ambientes", true],
        ["/app/assinatura", "Plano e créditos", "assinatura", can("finance.payment.read")],
        ["/app/servicos", "Serviços contratados", "tarefas", has],
        ["/app/api", "API", "integracoes", can("integration.read")],
        ["/app/marca", "Marca própria", "areas", can("enterprise.read")],
        ["/app/login-corporativo", "Login corporativo", "conexoes", can("enterprise.read")],
        ["/app/parceiro", "Ser parceiro", "parceiro", true],
        ["/app/perfis", "Perfis profissionais", "perfis", showProfiles],
        [
          "/app/verificacoes",
          "Verificação da OAB",
          "perfis",
          can("professional_verification.read_own", "professional_verification.review"),
        ],
        ["/app/conexoes", "Minhas conexões", "conexoes", can("integration.read")],
        ["/app/integracoes", "Integrações", "integracoes", can("integration.read")],
        ["/app/configuracoes/seguranca", "Segurança", "seguranca", true],
        [
          "/app/configuracoes/ia",
          "Configurações de IA",
          "configuracoes-ia",
          can("ai.config.manage", "ai.models.manage", "ai.prompts.read"),
        ],
      ],
    },
  ];
  const items: NavGroup[] = groups
    .map((group) => ({
      label: group.label,
      items: group.entries
        .filter(([href, , , show]) => show && !hidden.has(href))
        .map(([href, label, icon]) => ({ href, label, icon })),
    }))
    .filter((group) => group.items.length);
  // No endereço da empresa a marca já vem da página; aqui é para quem entra pelo site oficial.
  const own = await hostBrand();
  const brand = own ?? (activeId ? await organizationBrand(activeId) : null);
  const shell = (
    <AppShell
      brand={<BrandMark variant="negative" />}
      userName={session.account.user.displayName}
      email={session.account.user.email}
      organization={organization}
      organizations={session.account.memberships}
      groups={items}
      admin={Boolean(session.account.platform?.adminReady)}
    >
      {children}
    </AppShell>
  );
  return (
    <BrandProvider brand={brand} ownHost={own !== null}>
      {shell}
    </BrandProvider>
  );
}
