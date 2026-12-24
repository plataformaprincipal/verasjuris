"use client";

import { ErrorState, LoadingState, PageHeader } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { money } from "../../../lib/integration-hub";
import {
  fetchPlatformDashboard,
  isApiFailure,
  platformAdminErrorMessage,
  type PlatformDashboard,
} from "../../../lib/platform-admin";

const plain = (value: number) => value.toLocaleString("pt-BR");
const dollars = (micros: number) =>
  (micros / 1_000_000).toLocaleString("pt-BR", { style: "currency", currency: "USD" });
type Entry = readonly [
  key: string,
  label: string,
  href: string,
  format?: (value: number) => string,
];
const SECTIONS: ReadonlyArray<readonly [string, readonly Entry[]]> = [
  [
    "Precisa de você",
    [
      ["supportTicketsOpen", "Atendimentos esperando", "/admin/suporte"],
      ["marketplaceDisputesOpen", "Disputas", "/admin/marketplace"],
      ["socialReportsOpen", "Denúncias", "/admin/social"],
      ["pendingPayments", "Pagamentos em aberto", "/admin/financeiro"],
    ],
  ],
  [
    "Dinheiro neste mês",
    [
      ["netRevenueMonthCents", "Recebido, já sem taxas e devoluções", "/admin/financeiro", money],
      ["refundsMonthCents", "Devolvido", "/admin/financeiro", money],
      ["subscriptions", "Assinaturas ativas", "/admin/financeiro"],
      ["aiEstimatedSpendMonthMicros", "Custo de IA", "/admin/ia", dollars],
      ["marketplaceOrdersOpen", "Pedidos em andamento", "/admin/marketplace"],
    ],
  ],
  [
    "Pessoas",
    [
      ["usersRegistered", "Contas", "/admin/usuarios"],
      ["newRegistrationsToday", "Novas hoje", "/admin/usuarios"],
      ["newRegistrationsMonth", "Novas no mês", "/admin/usuarios"],
      ["organizations", "Organizações", "/admin/organizacoes"],
      ["activeSessions", "Sessões abertas", "/admin/seguranca"],
    ],
  ],
];

export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PlatformDashboard | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await fetchPlatformDashboard();
      if (cancelled) return;
      if (isApiFailure(res)) {
        setError(platformAdminErrorMessage(res));
        setData(null);
      } else {
        setData(res);
        setError(null);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="vj-stack">
      <PageHeader title="Visão geral" description="Números reais, calculados agora." />
      {loading ? <LoadingState label="Carregando indicadores" /> : null}
      {error ? <ErrorState title="Não foi possível carregar">{error}</ErrorState> : null}
      {data
        ? SECTIONS.map(([title, entries]) => (
            <section key={title} className="vj-stack" aria-labelledby={`v-${title}`}>
              <h2 id={`v-${title}`} className="vj-section-title">
                {title}
              </h2>
              <div className="vj-figures">
                {entries.map(([key, label, href, format]) => (
                  <a key={key} href={href}>
                    <span>{label}</span>
                    <strong>{(format ?? plain)(data.metrics[key] ?? 0)}</strong>
                  </a>
                ))}
              </div>
            </section>
          ))
        : null}
    </div>
  );
}
