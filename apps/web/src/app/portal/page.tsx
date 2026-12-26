"use client";

import {
  Badge,
  Breadcrumb,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { PortalAccessDenied, PortalDashboardCards } from "../../components/client-portal-ui";
import {
  fetchPortalCases,
  formatDateTime,
  isApiFailure,
  portalErrorMessage,
  type PortalMatterSummary,
} from "../../lib/client-portal";
import { usePortalContext } from "../../lib/use-portal-context";

export default function PortalDashboardPage() {
  const portal = usePortalContext();
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<PortalMatterSummary[] | null>(null);

  useEffect(() => {
    if (!portal.ready || !portal.linked || !portal.orgId) return;
    let cancelled = false;
    void (async () => {
      const cases = await fetchPortalCases(portal.orgId!, { limit: 20 });
      if (cancelled) return;
      if (isApiFailure(cases)) {
        setError(portalErrorMessage(cases, "Não foi possível carregar o painel."));
      } else {
        setItems(cases.cases);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [portal.ready, portal.linked, portal.orgId]);

  const breadcrumb = [{ label: "Portal", href: "/portal" }, { label: "Painel" }];

  if (portal.ready && !portal.linked) {
    return (
      <div className="vj-stack">
        <Breadcrumb items={breadcrumb} />
        <PortalAccessDenied message={portal.deniedMessage ?? undefined} />
      </div>
    );
  }

  return (
    <div className="vj-stack">
      <Breadcrumb items={breadcrumb} />
      <PageHeader
        title="Portal do Cliente"
        description="Como está o seu caso, o que vem depois e o que falta de você."
      />
      <div className="vj-inline-actions">
        <a className="vj-button vj-button-secondary" href="/portal/perfil">
          Meu perfil
        </a>
        <a className="vj-button vj-button-ghost" href="/portal/solicitacoes">
          Solicitações
        </a>
        <a className="vj-button vj-button-ghost" href="/portal/notificacoes">
          Notificações
        </a>
      </div>
      {!portal.ready ? <LoadingState label="Carregando portal" /> : null}
      {error ? <ErrorState title="Erro">{error}</ErrorState> : null}
      {items?.length ? (
        <section className="vj-stack" aria-labelledby="situacao">
          <h2 id="situacao" className="vj-section-title">
            Como está cada caso
          </h2>
          <ul className="vj-rows vj-card">
            {items.map((item) => (
              <li key={item.id}>
                <div>
                  <a href={`/portal/casos/${item.id}`}>
                    <strong>{item.title}</strong>
                  </a>
                  <p>
                    {item.latest
                      ? `${item.latest.title}${item.latest.at ? `, em ${formatDateTime(item.latest.at)}` : ""}`
                      : "Sem novidade desde a abertura. Você recebe um aviso quando houver."}
                  </p>
                  {item.next ? (
                    <p className="vj-meta">
                      Próximo: {item.next.title}
                      {item.next.at ? `, ${formatDateTime(item.next.at)}` : ""}
                    </p>
                  ) : null}
                </div>
                <Badge tone={item.closedAt ? "neutral" : "success"}>
                  {item.closedAt ? "Encerrado" : "Em andamento"}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {portal.dashboard ? <PortalDashboardCards counts={portal.dashboard} /> : null}
      {portal.ready && portal.linked && items?.length === 0 && !error ? (
        <EmptyState title="Sem casos visíveis ainda">
          Seu vínculo portal está ativo. Quando um escritório compartilhar casos ou documentos
          autorizados, eles aparecerão aqui. Você pode abrir solicitações e acompanhar notificações
          enquanto isso.
        </EmptyState>
      ) : null}
    </div>
  );
}
