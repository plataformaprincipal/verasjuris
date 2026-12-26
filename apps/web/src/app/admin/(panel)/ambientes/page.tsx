"use client";

import { Alert, Button, ErrorState, LoadingState, PageHeader } from "@verasjuris/ui";
import {
  ONBOARDING_PERSONA_META,
  type OnboardingPersona,
  type PersonaModules,
} from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { APP_SCREENS } from "../../../../lib/app-screens";
import { hubError, isApiFailure } from "../../../../lib/integration-hub";
import { workspace } from "../../../../lib/workspace";

const PERSONAS = Object.keys(ONBOARDING_PERSONA_META) as OnboardingPersona[];

export default function AdminEnvironmentsPage() {
  const [data, setData] = useState<PersonaModules | null>(null);
  const [persona, setPersona] = useState<OnboardingPersona>("client_pf");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void workspace
      .modules()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setData(res)));
  }, []);
  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando ambientes" />
    );
  }
  const hidden = data.hidden[persona] ?? [];
  return (
    <div className="vj-stack">
      <PageHeader
        title="Ambientes"
        description="O que aparece no menu de cada tipo de conta. Contas antigas, sem tipo, veem tudo."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {saved ? <Alert tone="success" title="Salvo" /> : null}
      <nav className="vj-market-tabs" aria-label="Tipos de ambiente">
        {PERSONAS.map((key) => (
          <button
            key={key}
            type="button"
            className="vj-chat-switch"
            aria-pressed={persona === key}
            onClick={() => {
              setPersona(key);
              setSaved(false);
            }}
          >
            {ONBOARDING_PERSONA_META[key].label}
          </button>
        ))}
      </nav>
      <fieldset className="vj-plain-fieldset vj-check-grid">
        <legend className="vj-label">Telas de {ONBOARDING_PERSONA_META[persona].label}</legend>
        {APP_SCREENS.map(([href, label]) => (
          <label key={href} className="vj-check">
            <input
              type="checkbox"
              checked={!hidden.includes(href)}
              onChange={(event) => {
                setSaved(false);
                setData({
                  hidden: {
                    ...data.hidden,
                    [persona]: event.target.checked
                      ? hidden.filter((item) => item !== href)
                      : [...hidden, href],
                  },
                });
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <p className="vj-meta">
        Tirar do menu não muda permissão: quem não pode, continua sem poder em qualquer endereço.
      </p>
      <div>
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true);
            const res = await workspace.saveModules(data);
            setBusy(false);
            if (isApiFailure(res)) return setError(hubError(res));
            setError(null);
            setData(res);
            setSaved(true);
          }}
        >
          Salvar
        </Button>
      </div>
    </div>
  );
}
