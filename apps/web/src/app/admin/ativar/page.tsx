"use client";

import { Alert, Button, ErrorState, FormField, Input, PageHeader } from "@verasjuris/ui";
import {
  evaluatePasswordRequirements,
  passwordPolicyError,
  type PasswordRequirements,
} from "@verasjuris/validation";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import {
  activatePlatformInvite,
  isApiFailure,
  platformAdminErrorMessage,
} from "../../../lib/platform-admin";

const REQUIREMENTS: Array<[keyof PasswordRequirements, string]> = [
  ["minLength", "8 caracteres ou mais"],
  ["uppercase", "Uma letra maiúscula"],
  ["lowercase", "Uma letra minúscula"],
  ["number", "Um número"],
  ["special", "Um símbolo, como @, # ou !"],
  ["notCommon", "Não ser uma senha muito comum"],
];

function ActivateForm() {
  const params = useSearchParams();
  const tokenFromQuery = params.get("token") ?? "";
  const [token, setToken] = useState(tokenFromQuery);
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const policy = passwordPolicyError(password);
    if (policy) {
      setError(policy);
      return;
    }
    if (password !== passwordConfirm) {
      setError("As senhas não coincidem.");
      return;
    }
    setBusy(true);
    const res = await activatePlatformInvite({
      token: token.trim(),
      password,
      displayName: displayName.trim() || undefined,
    });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(res.error?.details?.[0]?.message ?? platformAdminErrorMessage(res));
      return;
    }
    setDone(res.next.message);
  }

  const requirements = evaluatePasswordRequirements(password);

  if (done) {
    return (
      <div className="vj-stack">
        <Alert tone="success" title="Ativação concluída">
          {done}
        </Alert>
        <a className="vj-button" href="/entrar?redirect=%2Fadmin">
          Entrar no painel
        </a>
      </div>
    );
  }

  return (
    <form className="vj-card vj-stack" onSubmit={(e) => void submit(e)}>
      {tokenFromQuery ? null : (
        <FormField id="token" label="Código do convite">
          <Input
            id="token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
            autoComplete="off"
            spellCheck={false}
          />
        </FormField>
      )}
      <FormField id="displayName" label="Nome de exibição (opcional)">
        <Input
          id="displayName"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </FormField>
      <FormField id="password" label="Senha">
        <Input
          id="password"
          type={visible ? "text" : "password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="new-password"
          aria-describedby="password-requirements"
        />
      </FormField>
      <ul id="password-requirements" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {REQUIREMENTS.map(([key, label]) => {
          const met = password !== "" && requirements[key];
          return (
            <li key={key} style={{ fontWeight: met ? 600 : 400 }}>
              <span aria-hidden="true">{met ? "✓" : "○"}</span> {label}
              <span className="vj-visually-hidden">{met ? " (atendido)" : " (falta)"}</span>
            </li>
          );
        })}
      </ul>
      <FormField id="passwordConfirm" label="Confirmar senha">
        <Input
          id="passwordConfirm"
          type={visible ? "text" : "password"}
          value={passwordConfirm}
          onChange={(e) => setPasswordConfirm(e.target.value)}
          required
          autoComplete="new-password"
        />
      </FormField>
      <div>
        <Button variant="ghost" aria-pressed={visible} onClick={() => setVisible(!visible)}>
          {visible ? "Ocultar senha" : "Mostrar senha"}
        </Button>
      </div>
      {error ? <ErrorState title="Não foi possível ativar">{error}</ErrorState> : null}
      <Button type="submit" disabled={busy}>
        {busy ? "Ativando…" : "Ativar conta administrativa"}
      </Button>
      <p className="vj-hint">A cada login, enviaremos um código ao seu e-mail.</p>
    </form>
  );
}

export default function AdminActivatePage() {
  return (
    <main className="vj-admin-activate">
      <PageHeader
        title="Ativação administrativa"
        description="Defina uma senha forte para a conta da equipe VerasJuris. Nenhuma senha é armazenada em texto puro."
      />
      <Suspense fallback={<p className="vj-meta">Carregando…</p>}>
        <ActivateForm />
      </Suspense>
    </main>
  );
}
