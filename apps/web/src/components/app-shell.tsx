"use client";

import { CSRF_HEADER } from "@verasjuris/security/constants";
import { Menu } from "@verasjuris/ui";
import {
  Bell,
  BookOpen,
  BrainCircuit,
  Briefcase,
  Building2,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  Columns3,
  Compass,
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
  Wrench,
} from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";
import { logout } from "../lib/logout";
import type { Membership } from "../lib/types";
import { LanguageSwitcher, useLocale } from "./locale-provider";
import { TopBell } from "./notices";

export type NavIcon =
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
  | "perfis"
  | "avisos"
  | "rede"
  | "seguranca"
  | "ferramentas";
type NavItem = { href: string; label: string; icon: NavIcon };
export type NavGroup = { label: string; items: NavItem[] };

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
  avisos: Bell,
  rede: Compass,
  seguranca: Shield,
  ferramentas: Wrench,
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

const isCurrent = (href: string, pathname: string) =>
  href === "/app" || href === "/app/crm"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);

function NavLinks({ groups, pathname }: { groups: NavGroup[]; pathname: string }) {
  const { t } = useLocale();
  const link = (item: NavItem) => {
    const Icon = icons[item.icon];
    return (
      <a
        key={item.href}
        href={item.href}
        aria-current={isCurrent(item.href, pathname) ? "page" : undefined}
      >
        <Icon size={20} aria-hidden="true" />
        <span>{item.label}</span>
      </a>
    );
  };
  return (
    <nav className="vj-nav" aria-label={t("nav.areas", "Áreas")}>
      {groups.map((group) =>
        group.label ? (
          <details
            key={group.label}
            open={group.items.some((item) => isCurrent(item.href, pathname)) || undefined}
          >
            <summary>{group.label}</summary>
            {group.items.map(link)}
          </details>
        ) : (
          group.items.map(link)
        ),
      )}
    </nav>
  );
}

export function AppShell({
  brand,
  userName,
  email,
  organization,
  organizations,
  groups,
  admin,
  children,
}: {
  brand: ReactNode;
  userName: string;
  email: string;
  organization: Membership | null;
  organizations: Membership[];
  groups: NavGroup[];
  /** Equipe do VerasJuris com o acesso confirmado. */
  admin: boolean;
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

  return (
    <div className="vj-shell">
      <aside className="vj-sidebar vj-sidebar-desktop">
        <a href="/app" className="vj-brand-text vj-brand-text-inverse">
          {brand}
        </a>
        <NavLinks groups={groups} pathname={pathname} />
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
          </div>
          <div className="vj-header-actions">
            <TopBell />
            <span className="vj-wide-only">
              <LanguageSwitcher />
            </span>
            <Menu label={userName}>
              <p className="vj-meta" role="presentation">
                {email}
              </p>
              <a href="/app/conta" role="menuitem">
                {t("nav.account", "Minha conta")}
              </a>
              <a href="/app/assinatura" role="menuitem">
                Plano e créditos
              </a>
              <a href="/app/marketplace?aba=pedidos" role="menuitem">
                Meus pedidos
              </a>
              <a href="/app/configuracoes/seguranca" role="menuitem">
                {t("nav.security", "Segurança")}
              </a>
              {admin ? (
                <a href="/admin" role="menuitem">
                  Administração
                </a>
              ) : null}
              {/* Só aparece para quem participa de mais de um espaço. */}
              {organizations
                .filter((item) => item.organizationId !== organization?.organizationId)
                .map((item) => (
                  <button
                    key={item.organizationId}
                    type="button"
                    role="menuitem"
                    onClick={() => void chooseOrganization(item.organizationId)}
                  >
                    Trocar para {item.organizationName}
                  </button>
                ))}
              <button type="button" role="menuitem" onClick={() => void logout()}>
                <LogOut size={16} aria-hidden="true" /> {t("auth.logout", "Sair")}
              </button>
            </Menu>
          </div>
        </header>
        <div className="vj-content" id="conteudo">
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
            <NavLinks groups={groups} pathname={pathname} />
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
