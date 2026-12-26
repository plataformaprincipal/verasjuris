"use client";

import { CSRF_HEADER } from "@verasjuris/security/constants";
import {
  Alert,
  Badge,
  Breadcrumb,
  Button,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { ONBOARDING_PERSONA_META, type OnboardingPersona } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { fetchSessionAccount, getActiveOrgId } from "../../../lib/crm";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import type { Membership } from "../../../lib/types";
import { workspace } from "../../../lib/workspace";

async function enter(organizationId: string) {
  await fetch("/session/organizacao", {
    method: "POST",
    headers: { "content-type": "application/json", [CSRF_HEADER]: "1" },
    body: JSON.stringify({ organizationId }),
  });
  window.location.assign("/app");
}

export default function EnvironmentsPage() {
  const [items, setItems] = useState<Membership[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void Promise.all([fetchSessionAccount(), getActiveOrgId()]).then(([account, current]) => {
      setItems(account?.memberships.filter((item) => item.membershipStatus === "active") ?? []);
      setActive(current);
    });
  }, []);
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Ambientes" }]} />
      <PageHeader
        title="Ambientes"
        description="Uma conta só. Cada ambiente tem painel, menu e dados separados."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {items ? (
        <ul className="vj-bento">
          {items.map((item) => (
            <li key={item.organizationId} className="vj-tile vj-stack">
              <strong>{item.organizationName}</strong>
              <p className="vj-meta">
                {item.persona
                  ? ONBOARDING_PERSONA_META[item.persona as OnboardingPersona]?.label
                  : "Todos os módulos"}
              </p>
              <div>
                {item.organizationId === active ? (
                  <Badge tone="success">Em uso</Badge>
                ) : (
                  <Button variant="secondary" onClick={() => void enter(item.organizationId)}>
                    Entrar
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <LoadingState label="Carregando ambientes" />
      )}
      <form
        className="vj-card vj-stack vj-form-narrow"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setBusy(true);
          const res = await workspace.createEnvironment(
            String(form.get("persona")),
            String(form.get("name")),
          );
          if (isApiFailure(res)) {
            setBusy(false);
            setError(hubError(res));
          } else await enter(res.organization.id);
        }}
      >
        <h2 className="vj-card-title">Novo ambiente</h2>
        <label className="vj-stack" htmlFor="am-tipo">
          Para quê
          <Select id="am-tipo" name="persona" required defaultValue="">
            <option value="" disabled>
              Escolha
            </option>
            {Object.entries(ONBOARDING_PERSONA_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="vj-stack" htmlFor="am-nome">
          Nome
          <Input id="am-nome" name="name" required minLength={2} maxLength={120} />
        </label>
        <p className="vj-meta">
          Criar um ambiente não dá habilitação: advogado e parceiro continuam passando pela
          conferência.
        </p>
        <div>
          <Button type="submit" loading={busy}>
            Criar e entrar
          </Button>
        </div>
      </form>
    </div>
  );
}
