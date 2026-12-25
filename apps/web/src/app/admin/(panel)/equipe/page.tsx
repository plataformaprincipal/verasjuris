"use client";

import {
  Alert,
  Button,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { PLATFORM_ROLE_NAMES, type PlatformRoleKey } from "@verasjuris/types";
import { useCallback, useEffect, useState } from "react";
import { ConfirmButton } from "../../../../components/backoffice/confirm";
import { people, type Invites } from "../../../../lib/backoffice";
import { api, hubError, isApiFailure } from "../../../../lib/integration-hub";

type Person = {
  id: string;
  isMe: boolean;
  email: string | null;
  displayName: string | null;
  roleKey: PlatformRoleKey;
  status: "invited" | "active" | "suspended" | "revoked";
};
const STATUS = {
  invited: ["warning", "Convidada"],
  active: ["success", "Ativa"],
  suspended: ["warning", "Suspensa"],
  revoked: ["neutral", "Sem acesso"],
} as const;
const roles = Object.entries(PLATFORM_ROLE_NAMES);
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

export default function AdminStaffPage() {
  const [items, setItems] = useState<Person[] | null>(null);
  const [invites, setInvites] = useState<Invites["items"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [staff, pending] = await Promise.all([
      api<{ items: Person[] }>("/platform/staff"),
      people.invites(),
    ]);
    if (isApiFailure(staff)) setError(hubError(staff));
    else setItems(staff.items);
    if (!isApiFailure(pending)) setInvites(pending.items);
  }, []);
  useEffect(() => void load(), [load]);
  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await action();
    setBusy(false);
    if (isApiFailure(res as never)) {
      setError(hubError(res as never));
      return false;
    }
    setNotice(done);
    await load();
    return true;
  }
  const invite = (email: string, roleKey: string) =>
    run(() => people.invite(email, roleKey), `Convite enviado para ${email}.`);
  if (!items) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando equipe" />
    );
  }
  return (
    <div className="vj-stack">
      <PageHeader
        title="Equipe"
        description="Quem administra o VerasJuris. Cada entrada pede um código enviado por e-mail."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      <form
        className="vj-card vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          const element = event.currentTarget;
          const form = new FormData(element);
          void invite(String(form.get("email")), String(form.get("role"))).then(
            (ok) => ok && element.reset(),
          );
        }}
      >
        <h2 className="vj-card-title">Convidar pessoa</h2>
        <div className="vj-pair">
          <FormField id="s-email" label="E-mail">
            <Input id="s-email" name="email" type="email" required maxLength={320} />
          </FormField>
          <FormField id="s-role" label="Função">
            <Select id="s-role" name="role" defaultValue="ADMIN_OPERACIONAL">
              {roles.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        <div>
          <Button type="submit" loading={busy}>
            Enviar convite
          </Button>
        </div>
      </form>
      {invites.length ? (
        <section className="vj-stack" aria-labelledby="convites">
          <h2 id="convites" className="vj-section-title">
            Convites enviados
          </h2>
          <ul className="vj-rows">
            {invites.map((item) => (
              <li key={item.id}>
                <div>
                  <strong translate="no">{item.email}</strong>
                  <p>
                    {PLATFORM_ROLE_NAMES[item.roleKey] ?? item.roleKey}.{" "}
                    {item.expired ? "Venceu em" : "Vale até"} {day(item.expiresAt)}
                  </p>
                </div>
                <div className="vj-form-actions">
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void invite(item.email, item.roleKey)}
                  >
                    Enviar de novo
                  </Button>
                  <ConfirmButton
                    label="Cancelar convite"
                    title={`Cancelar o convite de ${item.email}?`}
                    text="O link enviado deixa de funcionar."
                    onConfirm={() => run(() => people.revokeInvite(item.id), "Convite cancelado.")}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="vj-stack" aria-labelledby="pessoas">
        <h2 id="pessoas" className="vj-section-title">
          Pessoas
        </h2>
        <ul className="vj-rows">
          {items.map((item) => {
            const [tone, label] = STATUS[item.status];
            const name = item.displayName ?? item.email ?? "Conta";
            return (
              <li key={item.id}>
                <div>
                  <strong translate="no">{name}</strong>
                  <p translate="no">{item.email}</p>
                  <p>
                    {PLATFORM_ROLE_NAMES[item.roleKey] ?? item.roleKey}
                    {item.isMe ? " (você) " : " "}
                    <span className={`vj-state vj-state-${tone}`}>{label}</span>
                  </p>
                </div>
                {item.isMe ? null : (
                  <div className="vj-list-bar">
                    <Select
                      aria-label={`Função de ${name}`}
                      value={item.roleKey}
                      disabled={busy || item.status !== "active"}
                      onChange={(event) =>
                        void run(
                          () => people.staff(item.id, { roleKey: event.target.value }),
                          `${name} mudou de função e precisa entrar de novo.`,
                        )
                      }
                    >
                      {roles.map(([key, text]) => (
                        <option key={key} value={key}>
                          {text}
                        </option>
                      ))}
                    </Select>
                    {item.status === "active" ? (
                      <>
                        <ConfirmButton
                          label="Suspender"
                          title={`Suspender ${name}?`}
                          text="A pessoa sai na hora e perde o acesso ao Admin. Você pode reativar."
                          onConfirm={() =>
                            run(
                              () => people.staff(item.id, { status: "suspended" }),
                              `${name} está sem acesso.`,
                            )
                          }
                        />
                        <ConfirmButton
                          label="Tirar da equipe"
                          title={`Tirar ${name} da equipe?`}
                          text="A conta de usuário continua, sem acesso ao Admin."
                          danger
                          onConfirm={() =>
                            run(
                              () => people.staff(item.id, { status: "revoked" }),
                              `${name} saiu da equipe.`,
                            )
                          }
                        />
                      </>
                    ) : (
                      <ConfirmButton
                        label="Reativar"
                        title={`Reativar ${name}?`}
                        text={`Volta com a função ${PLATFORM_ROLE_NAMES[item.roleKey] ?? item.roleKey}.`}
                        onConfirm={() =>
                          run(
                            () => people.staff(item.id, { status: "active" }),
                            `${name} voltou para a equipe.`,
                          )
                        }
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
