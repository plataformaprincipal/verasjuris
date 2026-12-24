import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "../../components/app-shell";
import { BrandMark } from "../../components/brand-mark";
import { LocalizedSessionUnavailable } from "../../components/i18n-states";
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
  const items = [
    { href: "/app", label: "Painel", icon: "painel" as const },
    { href: "/app/conta", label: "Conta", icon: "conta" as const },
    { href: "/app/parceiro", label: "Painel do parceiro", icon: "parceiro" as const },
    ...(showProfiles ? [{ href: "/app/perfis", label: "Perfis", icon: "perfis" as const }] : []),
    ...(organization
      ? [
          { href: "/app/organizacao", label: "Organização", icon: "organizacao" as const },
          ...(permissions.has("member.read")
            ? [
                {
                  href: "/app/participantes",
                  label: "Participantes",
                  icon: "participantes" as const,
                },
              ]
            : []),
          ...(permissions.has("audit.read")
            ? [{ href: "/app/auditoria", label: "Auditoria", icon: "auditoria" as const }]
            : []),
          ...(permissions.has("intake.read")
            ? [{ href: "/app/atendimentos", label: "Atendimentos", icon: "atendimentos" as const }]
            : []),
          ...(permissions.has("pipeline.read")
            ? [{ href: "/app/pipeline", label: "Pipeline", icon: "pipeline" as const }]
            : []),
          ...(permissions.has("matter.read")
            ? [{ href: "/app/casos", label: "Casos", icon: "casos" as const }]
            : []),
          ...(permissions.has("document.read")
            ? [{ href: "/app/documentos", label: "Documentos", icon: "documentos" as const }]
            : []),
          ...(permissions.has("legal_template.read") || permissions.has("legal_draft.read")
            ? [
                {
                  href: "/app/documentos-juridicos",
                  label: "Documentos jurídicos",
                  icon: "documentos-juridicos" as const,
                },
              ]
            : []),
          ...(permissions.has("legal_comparison.read")
            ? [{ href: "/app/comparador", label: "Comparador", icon: "comparador" as const }]
            : []),
          ...(permissions.has("task.read")
            ? [{ href: "/app/tarefas", label: "Tarefas", icon: "tarefas" as const }]
            : []),
          ...(permissions.has("calendar.read")
            ? [{ href: "/app/agenda", label: "Agenda", icon: "agenda" as const }]
            : []),
          ...(permissions.has("deadline.read")
            ? [{ href: "/app/prazos", label: "Prazos", icon: "prazos" as const }]
            : []),
          ...(permissions.has("judicial_process.read")
            ? [{ href: "/app/intimacoes", label: "Intimações", icon: "intimacoes" as const }]
            : []),
          ...(permissions.has("administrative_process.read")
            ? [
                { href: "/app/assistido/inss", label: "INSS", icon: "previdenciario" as const },
                { href: "/app/assistido", label: "Assistido", icon: "assistido" as const },
                { href: "/app/consultas", label: "Consultas", icon: "consultas" as const },
                { href: "/app/inpi", label: "INPI", icon: "inpi" as const },
                {
                  href: "/app/procedimentos",
                  label: "Órgãos e procedimentos",
                  icon: "procedimentos" as const,
                },
              ]
            : []),
          ...(permissions.has("integration.read")
            ? [
                {
                  href: "/app/peticionar",
                  label: "Peticionar",
                  icon: "documentos-juridicos" as const,
                },
                { href: "/app/assinar", label: "Assinar", icon: "assinar" as const },
                { href: "/app/integracoes", label: "Integrações", icon: "integracoes" as const },
                { href: "/app/conexoes", label: "Minhas conexões", icon: "conexoes" as const },
              ]
            : []),
          ...([
            "ai.use",
            "ai.usage.read",
            "ai.jobs.read",
            "legal_analysis.read",
            "legal_review.read",
          ].some((key) => permissions.has(key))
            ? [{ href: "/app/ia", label: "IA assistiva", icon: "ia" as const }]
            : []),
          ...(permissions.has("legal_research.read")
            ? [{ href: "/app/pesquisa", label: "Pesquisa jurídica", icon: "pesquisa" as const }]
            : []),
          ...(permissions.has("auction.read")
            ? [{ href: "/app/leiloes", label: "Leilões", icon: "leiloes" as const }]
            : []),
          ...(permissions.has("previdentiary.read")
            ? [
                {
                  href: "/app/previdenciario",
                  label: "Previdenciário",
                  icon: "previdenciario" as const,
                },
              ]
            : []),
          ...(permissions.has("labor.read")
            ? [{ href: "/app/trabalhista", label: "Trabalhista", icon: "trabalhista" as const }]
            : []),
          ...(permissions.has("tax.read")
            ? [{ href: "/app/tributario", label: "Tributário", icon: "tributario" as const }]
            : []),
          ...(permissions.has("matter.read") || permissions.has("legal_area_module.read")
            ? [{ href: "/app/areas", label: "Áreas jurídicas", icon: "areas" as const }]
            : []),
          ...(permissions.has("contract.read")
            ? [{ href: "/app/contratos", label: "Contratos", icon: "contratos" as const }]
            : []),
          ...(permissions.has("communication.read")
            ? [{ href: "/app/comunicacao", label: "Comunicação", icon: "comunicacao" as const }]
            : []),
          ...([
            "online_lawyer.match.read",
            "online_lawyer.consultation.read",
            "online_lawyer.availability.manage",
          ].some((key) => permissions.has(key))
            ? [
                {
                  href: "/app/advogado-online",
                  label: "Advogado Online",
                  icon: "advogado-online" as const,
                },
              ]
            : []),
          ...(permissions.has("professional_verification.read_own") ||
          permissions.has("professional_verification.review")
            ? [{ href: "/app/verificacoes", label: "Verificações", icon: "perfis" as const }]
            : []),
          ...(permissions.has("diligence.read")
            ? [{ href: "/app/diligencias", label: "Diligências", icon: "tarefas" as const }]
            : []),
          ...(permissions.has("extrajudicial.read")
            ? [{ href: "/app/extrajudicial", label: "Extrajudicial", icon: "documentos" as const }]
            : []),
          ...([
            "marketplace.read",
            "marketplace.proposal.create",
            "marketplace.service.manage",
          ].some((key) => permissions.has(key))
            ? [
                {
                  href: "/app/marketplace",
                  label: "Marketplace",
                  icon: "marketplace" as const,
                },
              ]
            : []),
          ...(permissions.has("education.read")
            ? [{ href: "/app/educacao", label: "Educação", icon: "educacao" as const }]
            : []),
          ...(permissions.has("finance.payment.read")
            ? [{ href: "/app/assinatura", label: "Assinatura", icon: "assinatura" as const }]
            : []),
          ...([
            "finance.read",
            "finance.payment.read",
            "finance.ledger.read",
            "finance.split.read",
            "finance.payout.read",
            "finance.dispute.read",
            "finance.reconciliation.read",
            "finance.treasury.read",
            "finance.refund.read",
          ].some((key) => permissions.has(key))
            ? [{ href: "/app/financeiro", label: "Financeiro", icon: "financeiro" as const }]
            : []),
          ...(permissions.has("finance.split.read") || permissions.has("finance.payout.read")
            ? [
                {
                  href: "/app/financeiro/splits",
                  label: "Splits e repasses",
                  icon: "financeiro" as const,
                },
              ]
            : []),
          ...(permissions.has("finance.reconciliation.read") || permissions.has("finance.reconcile")
            ? [
                {
                  href: "/app/financeiro/conciliacao",
                  label: "Conciliação",
                  icon: "financeiro" as const,
                },
              ]
            : []),
          ...(permissions.has("finance.treasury.read")
            ? [
                {
                  href: "/app/financeiro/tesouraria",
                  label: "Tesouraria",
                  icon: "financeiro" as const,
                },
              ]
            : []),
          ...(permissions.has("monetization.read")
            ? [
                {
                  href: "/app/financeiro/monetizacao",
                  label: "Monetização",
                  icon: "financeiro" as const,
                },
              ]
            : []),
          ...([
            "control.read",
            "analytics.read",
            "workflow.read",
            "control.hr.read",
            "control.finance.read",
            "control.legal.read",
            "control.compliance.read",
            "control.vendor.read",
            "control.product.read",
          ].some((key) => permissions.has(key))
            ? [
                {
                  href: "/app/control",
                  label: "VerasJuris Control",
                  icon: "control" as const,
                },
              ]
            : []),
          ...(permissions.has("public_opportunity.read")
            ? [
                {
                  href: "/app/oportunidades-publicas",
                  label: "Oportunidades públicas",
                  icon: "oportunidades" as const,
                },
              ]
            : []),
          ...(["ai.config.manage", "ai.models.manage", "ai.prompts.read"].some((key) =>
            permissions.has(key),
          )
            ? [
                {
                  href: "/app/configuracoes/ia",
                  label: "Configurações de IA",
                  icon: "configuracoes-ia" as const,
                },
              ]
            : []),
          {
            href: "/app/configuracoes/seguranca",
            label: "Segurança",
            icon: "configuracoes-ia" as const,
          },
          ...(["enterprise.read", "enterprise.manage", "enterprise.sso.manage"].some((key) =>
            permissions.has(key),
          )
            ? [
                {
                  href: "/app/configuracoes/enterprise",
                  label: "Enterprise",
                  icon: "organizacao" as const,
                },
              ]
            : []),
          ...(permissions.has("crm.read")
            ? [
                { href: "/app/crm", label: "Visão geral", icon: "crm" as const },
                { href: "/app/crm/leads", label: "Leads", icon: "leads" as const },
                { href: "/app/crm/clientes", label: "Clientes", icon: "clientes" as const },
                { href: "/app/crm/contatos", label: "Contatos", icon: "contatos" as const },
                { href: "/app/crm/tags", label: "Tags", icon: "tags" as const },
              ]
            : []),
        ]
      : []),
  ];
  return (
    <AppShell
      brand={<BrandMark variant="negative" />}
      userName={session.account.user.displayName}
      email={session.account.user.email}
      organization={organization}
      organizations={session.account.memberships}
      items={items}
    >
      {children}
    </AppShell>
  );
}
