"use client";

import { CSRF_HEADER } from "@verasjuris/security/constants";
import { Menu } from "@verasjuris/ui";
import {
  ArrowLeft,
  BookOpen,
  BrainCircuit,
  Briefcase,
  Building2,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  Columns3,
  ContactRound,
  Gavel,
  Handshake,
  HardHat,
  Hourglass,
  Inbox,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  KeyRound,
  Signature,
  Plug,
  ScrollText,
  Shield,
  SlidersHorizontal,
  FilePen,
  FileSignature,
  FileText,
  GitCompare,
  GraduationCap,
  Gauge,
  Scale,
  Tags,
  UserRound,
  Users,
  UsersRound,
  MessageSquare,
  Store,
  Video,
  Wallet,
  BadgeCheck,
  ListChecks,
  Search,
} from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";
import { PLATFORM_HOME_HREF, shouldShowBackToPlatform } from "../lib/platform-nav";
import type { Membership } from "../lib/types";
import { roleLabel } from "../lib/types";
import { LanguageSwitcher, useLocale } from "./locale-provider";
import { PublicMainNav } from "./public-main-nav";

type NavItem = {
  href: string;
  label: string;
  icon:
    | "painel"
    | "conta"
    | "organizacao"
    | "participantes"
    | "auditoria"
    | "crm"
    | "leads"
    | "clientes"
    | "contatos"
    | "tags"
    | "atendimentos"
    | "pipeline"
    | "casos"
    | "documentos"
    | "tarefas"
    | "agenda"
    | "prazos"
    | "intimacoes"
    | "inpi"
    | "procedimentos"
    | "integracoes"
    | "conexoes"
    | "assinar"
    | "assistido"
    | "assinatura"
    | "consultas"
    | "parceiro"
    | "ia"
    | "configuracoes-ia"
    | "oportunidades"
    | "pesquisa"
    | "leiloes"
    | "documentos-juridicos"
    | "comparador"
    | "previdenciario"
    | "trabalhista"
    | "tributario"
    | "areas"
    | "contratos"
    | "comunicacao"
    | "advogado-online"
    | "marketplace"
    | "educacao"
    | "financeiro"
    | "control"
    | "perfis";
};

const icons = {
  painel: LayoutDashboard,
  conta: UserRound,
  organizacao: Building2,
  participantes: Users,
  auditoria: ScrollText,
  atendimentos: ClipboardList,
  pipeline: Columns3,
  casos: Briefcase,
  documentos: FileText,
  tarefas: CheckSquare,
  agenda: CalendarDays,
  prazos: Hourglass,
  intimacoes: Inbox,
  inpi: Tags,
  procedimentos: Scale,
  integracoes: Plug,
  conexoes: KeyRound,
  assinar: Signature,
  assistido: ListChecks,
  assinatura: BadgeCheck,
  consultas: Search,
  parceiro: Handshake,
  crm: Handshake,
  leads: ContactRound,
  clientes: UsersRound,
  contatos: ContactRound,
  tags: Tags,
  perfis: UserRound,
  ia: BrainCircuit,
  "configuracoes-ia": SlidersHorizontal,
  oportunidades: Landmark,
  pesquisa: BookOpen,
  leiloes: Gavel,
  "documentos-juridicos": FilePen,
  comparador: GitCompare,
  previdenciario: Shield,
  trabalhista: HardHat,
  tributario: Landmark,
  areas: Scale,
  contratos: FileSignature,
  comunicacao: MessageSquare,
  "advogado-online": Video,
  marketplace: Store,
  educacao: GraduationCap,
  financeiro: Wallet,
  control: Gauge,
};

function NavLinks({ items, pathname }: { items: NavItem[]; pathname: string }) {
  const { t } = useLocale();
  return (
    <nav className="vj-nav" id="navegacao" aria-label={t("nav.areas", "Áreas")}>
      {items.map((item) => {
        const Icon = icons[item.icon];
        const current =
          item.href === "/app" || item.href === "/app/crm"
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const label = t(`nav.${item.icon}`, item.label);
        return (
          <a key={item.href} href={item.href} aria-current={current ? "page" : undefined}>
            <Icon size={20} aria-hidden="true" />
            <span>{label}</span>
            {current ? (
              <span className="vj-visually-hidden">{t("nav.currentPage", ", página atual")}</span>
            ) : null}
          </a>
        );
      })}
    </nav>
  );
}

export function AppShell({
  brand,
  userName,
  email,
  organization,
  organizations,
  items,
  children,
}: {
  brand: ReactNode;
  userName: string;
  email: string;
  organization: Membership | null;
  organizations: Membership[];
  items: NavItem[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const { t } = useLocale();

  async function chooseOrganization(organizationId: string) {
    await fetch("/session/organizacao", {
      method: "POST",
      headers: { "content-type": "application/json", [CSRF_HEADER]: "1" },
      body: JSON.stringify({ organizationId }),
    });
    window.location.assign("/app");
  }

  async function logout() {
    await fetch("/api/v1/auth/logout", {
      method: "POST",
      headers: { [CSRF_HEADER]: "1" },
    });
    await fetch("/session/organizacao", {
      method: "DELETE",
      headers: { [CSRF_HEADER]: "1" },
    });
    window.location.assign("/");
  }

  const showBack = shouldShowBackToPlatform(pathname);

  return (
    <div className="vj-shell">
      <aside className="vj-sidebar vj-sidebar-desktop">
        <a href="/app" className="vj-brand-text vj-brand-text-inverse">
          {brand}
        </a>
        <a href={PLATFORM_HOME_HREF} className="vj-button vj-button-secondary vj-back-platform">
          <ArrowLeft size={16} aria-hidden="true" />
          {t("nav.backToPlatform", "Voltar à plataforma")}
        </a>
        <NavLinks items={items} pathname={pathname} />
      </aside>
      <div className="vj-main">
        <header className="vj-topbar">
          <div className="vj-header-actions">
            <button
              type="button"
              className="vj-button vj-button-secondary vj-menu-button"
              onClick={() => setOpen(true)}
              aria-expanded={open}
              aria-controls="vj-mobile-nav"
            >
              <MenuIcon size={20} aria-hidden="true" />
              {t("nav.menu", "Menu")}
            </button>
            {showBack ? (
              <a
                href={PLATFORM_HOME_HREF}
                className="vj-button vj-button-secondary vj-back-platform-top"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                {t("nav.backToPlatform", "Voltar à plataforma")}
              </a>
            ) : null}
            {organization ? (
              organizations.length > 1 ? (
                <label className="vj-meta">
                  {t("nav.activeOrganization", "Organização ativa")}
                  <select
                    className="vj-select"
                    aria-label={t("nav.activeOrganization", "Organização ativa")}
                    value={organization.organizationId}
                    onChange={(event) => void chooseOrganization(event.target.value)}
                  >
                    {organizations.map((item) => (
                      <option key={item.organizationId} value={item.organizationId}>
                        {item.organizationName}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="vj-meta">
                  {t("nav.activeOrganization", "Organização ativa")}:{" "}
                  <strong>{organization.organizationName}</strong>
                </p>
              )
            ) : (
              <p className="vj-meta">{t("nav.noOrganization", "Nenhuma organização ativa")}</p>
            )}
          </div>
          <div className="vj-header-actions">
            <LanguageSwitcher compact />
            <Menu label={userName}>
              <p className="vj-meta" role="presentation">
                {email}
              </p>
              <a href="/app" role="menuitem">
                {t("nav.platformHome", "Início da plataforma")}
              </a>
              <a href="/app/conta" role="menuitem">
                {t("nav.account", "Minha conta")}
              </a>
              <a href="/app/configuracoes/seguranca" role="menuitem">
                {t("nav.settings", "Configurações")}
              </a>
              <a href="/app/carrinho" role="menuitem">
                {t("nav.cart", "Carrinho e compras")}
              </a>
              <a href="/app/marketplace" role="menuitem">
                {t("nav.orders", "Pedidos e marketplace")}
              </a>
              <a href="/explorar" role="menuitem">
                {t("nav.publications", "Publicações")}
              </a>
              <a href="/app/perfis" role="menuitem">
                {t("nav.profiles", "Perfis profissionais")}
              </a>
              <a href="/app/previsualizacao" role="menuitem">
                {t("nav.modulePreview", "Catálogo de módulos")}
              </a>
              <a href="/app/configuracoes/seguranca" role="menuitem">
                {t("nav.security", "Segurança")}
              </a>
              <button type="button" role="menuitem" onClick={() => void logout()}>
                <LogOut size={16} aria-hidden="true" /> {t("auth.logout", "Sair")}
              </button>
            </Menu>
          </div>
        </header>
        <nav className="vj-platform-strip-wrap" aria-label={t("public.nav.aria", "Principal")}>
          <PublicMainNav variant="app-strip" authenticated />
        </nav>
        <div className="vj-content" id="conteudo">
          {organization ? (
            <p className="vj-meta">
              {t("nav.role", "Papel")}:{" "}
              {organization.roles.map(roleLabel).join(", ") ||
                t("common.unspecified", "não informado")}
            </p>
          ) : null}
          {children}
        </div>
      </div>
      {open ? (
        <div className="vj-overlay">
          <button
            type="button"
            className="vj-overlay-dismiss"
            aria-label={t("nav.closeMenu", "Fechar menu")}
            onClick={() => setOpen(false)}
          />
          <aside
            id="vj-mobile-nav"
            className="vj-sidebar"
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.menu", "Menu")}
          >
            {brand}
            <a
              href={PLATFORM_HOME_HREF}
              className="vj-button vj-button-secondary vj-back-platform"
              onClick={() => setOpen(false)}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {t("nav.backToPlatform", "Voltar à plataforma")}
            </a>
            <PublicMainNav
              variant="mobile-drawer"
              authenticated
              onNavigate={() => setOpen(false)}
            />
            <NavLinks items={items} pathname={pathname} />
            <button
              type="button"
              className="vj-button vj-button-secondary"
              onClick={() => setOpen(false)}
            >
              {t("nav.closeMenu", "Fechar menu")}
            </button>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
