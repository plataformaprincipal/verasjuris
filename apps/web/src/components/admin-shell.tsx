"use client";

import { Button } from "@verasjuris/ui";
import { PLATFORM_ROLE_NAMES, type PlatformRoleKey } from "@verasjuris/types";
import { SECTIONS, type SectionKey } from "@verasjuris/validation";
import { LayoutDashboard, LogOut, Menu as MenuIcon, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { backoffice, type Menu } from "../lib/backoffice";
import { hubError, isApiFailure } from "../lib/integration-hub";
import { logout } from "../lib/logout";
import { AreaView } from "./backoffice/area-view";
import { areaHref, ICONS, MenuContext } from "./backoffice/menu";
import { BrandMark } from "./brand-mark";

export function AdminShell({ children, roles }: { children: ReactNode; roles?: string[] }) {
  const pathname = usePathname();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void backoffice.menu().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setMenu(res);
    });
  }, []);
  // Trocar de tela fecha o menu no celular e no iPad.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reage à troca de endereço.
  useEffect(() => setOpen(false), [pathname]);

  const context = useMemo(() => ({ menu, setMenu }), [menu]);
  const current = menu?.areas.find((area) => areaHref(area) === pathname);
  const link = (href: string, label: string, Icon: (typeof ICONS)[string], active: boolean) => (
    <Link
      key={href}
      href={href}
      className={active ? "vj-admin-nav-link is-active" : "vj-admin-nav-link"}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={18} aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );

  return (
    <MenuContext.Provider value={context}>
      <div className="vj-admin-shell">
        <aside className="vj-admin-sidebar" aria-label="Navegação administrativa">
          <div className="vj-admin-brand">
            <div>
              <BrandMark />
              <span className="vj-meta">
                {current?.name ?? (pathname === "/admin" ? "Visão geral" : "Administração")}
              </span>
            </div>
            <button
              type="button"
              className="vj-button vj-button-secondary vj-admin-menu-button"
              aria-expanded={open}
              aria-controls="menu-admin"
              onClick={() => setOpen((value) => !value)}
            >
              {open ? (
                <X size={18} aria-hidden="true" />
              ) : (
                <MenuIcon size={18} aria-hidden="true" />
              )}
              Menu
            </button>
          </div>
          <div id="menu-admin" className="vj-admin-menu" data-open={open}>
            <nav className="vj-admin-nav">
              {link("/admin", "Visão geral", LayoutDashboard, pathname === "/admin")}
              {error ? (
                <div className="vj-stack">
                  <p role="alert">{error}</p>
                  <Button variant="secondary" onClick={() => window.location.reload()}>
                    Tentar de novo
                  </Button>
                </div>
              ) : null}
              {(Object.keys(SECTIONS) as SectionKey[]).map((section) => {
                const areas =
                  menu?.areas.filter((area) => area.section === section && !area.hidden) ?? [];
                return areas.length ? (
                  <div key={section} className="vj-admin-nav-group">
                    <p className="vj-admin-nav-title">{SECTIONS[section]}</p>
                    {areas.map((area) =>
                      link(
                        areaHref(area),
                        area.name,
                        ICONS[area.icon] ?? ICONS.folder!,
                        pathname === areaHref(area) || pathname.startsWith(`${areaHref(area)}/`),
                      ),
                    )}
                  </div>
                ) : null;
              })}
              {menu?.canManage
                ? link(
                    "/admin/menu",
                    "Organizar menu",
                    SlidersHorizontal,
                    pathname === "/admin/menu",
                  )
                : null}
            </nav>
            <div className="vj-admin-sidebar-foot">
              {roles?.length ? (
                <p className="vj-meta">
                  {roles
                    .map((role) => PLATFORM_ROLE_NAMES[role as PlatformRoleKey] ?? role)
                    .join(", ")}
                </p>
              ) : null}
              <Link href="/app">Voltar ao app</Link>
              <Button variant="secondary" onClick={() => void logout()}>
                <LogOut size={18} aria-hidden="true" /> Sair
              </Button>
            </div>
          </div>
        </aside>
        <div className="vj-admin-main">
          {children}
          {/* Todo módulo pronto aceita listas e integrações próprias, como as áreas. */}
          {current?.href ? <AreaView key={current.key} areaKey={current.key} attached /> : null}
        </div>
      </div>
    </MenuContext.Provider>
  );
}
