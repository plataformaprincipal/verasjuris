"use client";

import { EmptyState, LoadingState } from "@verasjuris/ui";
import type { ReactNode } from "react";
import { useOrgContext } from "../../lib/use-org-context";

/** Espera a organização ativa e confere a permissão antes de montar a tela. */
export function OrgGate({
  children,
}: {
  children: (context: { orgId: string; canWrite: boolean }) => ReactNode;
}) {
  const { ready, orgId, permissions } = useOrgContext();
  if (!ready) return <LoadingState label="Carregando" />;
  if (!orgId || !permissions.includes("administrative_process.read")) {
    return (
      <EmptyState title="Sem acesso">
        Escolha uma organização em que você tenha acesso a processos administrativos.
      </EmptyState>
    );
  }
  return children({
    orgId,
    canWrite: permissions.includes("administrative_process.manage_requests"),
  });
}
