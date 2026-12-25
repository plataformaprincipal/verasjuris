"use client";

import {
  Alert,
  Button,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { ConfirmButton } from "../../../../components/backoffice/confirm";
import { people, type UserDetail } from "../../../../lib/backoffice";
import { api, dateTime, hubError, isApiFailure } from "../../../../lib/integration-hub";
import { updateUserStatus } from "../../../../lib/platform-admin";
import type { ApiFailure } from "../../../../lib/types";

type UserRow = {
  id: string;
  email: string;
  displayName: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
};
const STATUS: Record<string, readonly [string, string]> = {
  active: ["success", "Ativa"],
  pending_verification: ["warning", "E-mail por confirmar"],
  suspended: ["error", "Suspensa"],
  disabled: ["neutral", "Desativada"],
};
const PAGE = 50;

export default function AdminUsersPage() {
  const [filter, setFilter] = useState({ q: "", status: "" });
  const [items, setItems] = useState<UserRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<UserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (offset = 0) => {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (filter.q.trim()) params.set("q", filter.q.trim());
      if (filter.status) params.set("status", filter.status);
      const res = await api<{ items: UserRow[] }>(`/platform/users?${params}`);
      if (isApiFailure(res)) {
        setError(hubError(res));
        return;
      }
      setItems((old) => (offset && old ? [...old, ...res.items] : res.items));
      setMore(res.items.length === PAGE);
    },
    [filter],
  );
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function act<T>(action: () => Promise<T | ApiFailure>, done: string): Promise<T | null> {
    setError(null);
    setNotice(null);
    const res = await action();
    if (isApiFailure(res)) {
      setError(hubError(res));
      return null;
    }
    setNotice(done);
    return res as T;
  }
  async function show(id: string) {
    if (open?.id === id) {
      setOpen(null);
      return;
    }
    const res = await people.user(id);
    if (isApiFailure(res)) setError(hubError(res));
    else setOpen(res);
  }
  async function refresh(id: string) {
    const res = await people.user(id);
    if (!isApiFailure(res)) setOpen(res);
    await load();
  }

  return (
    <div className="vj-stack">
      <PageHeader
        title="Usuários"
        description="Edite contas e acessos. Senhas e documentos dos clientes não aparecem aqui."
      />
      <div className="vj-list-bar">
        <Input
          type="search"
          aria-label="Buscar usuários"
          placeholder="Buscar por nome ou e-mail"
          value={filter.q}
          onChange={(event) => setFilter({ ...filter, q: event.target.value })}
        />
        <Select
          aria-label="Situação"
          value={filter.status}
          onChange={(event) => setFilter({ ...filter, status: event.target.value })}
        >
          <option value="">Todas as situações</option>
          {Object.entries(STATUS).map(([key, [, label]]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {!items ? (
        error ? null : (
          <LoadingState label="Carregando usuários" />
        )
      ) : items.length === 0 ? (
        <EmptyState title="Nenhum usuário">Mude a busca ou o filtro.</EmptyState>
      ) : (
        <ul className="vj-rows">
          {items.map((item) => {
            const [tone, label] = STATUS[item.status] ?? ["neutral", item.status];
            const detail = open?.id === item.id ? open : null;
            return (
              <li key={item.id}>
                <div>
                  <strong translate="no">{item.displayName ?? "Sem nome"}</strong>
                  <p translate="no">{item.email}</p>
                  <p>
                    <span className={`vj-state vj-state-${tone}`}>{label}</span>
                    {item.lastLoginAt
                      ? `, último acesso em ${dateTime(item.lastLoginAt)}`
                      : ", nunca entrou"}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  aria-expanded={Boolean(detail)}
                  onClick={() => void show(item.id)}
                >
                  {detail ? "Fechar" : "Editar"}
                </Button>
                {detail ? (
                  <div className="vj-row-wide vj-stack">
                    <form
                      className="vj-stack vj-form-narrow"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const name = String(new FormData(event.currentTarget).get("name"));
                        void act(() => people.renameUser(item.id, name), "Nome salvo.").then(
                          (res) => res && refresh(item.id),
                        );
                      }}
                    >
                      <FormField id="u-name" label="Nome">
                        <Input
                          id="u-name"
                          name="name"
                          required
                          minLength={2}
                          maxLength={120}
                          defaultValue={detail.displayName ?? ""}
                        />
                      </FormField>
                      <div>
                        <Button type="submit">Salvar nome</Button>
                      </div>
                    </form>
                    <p>
                      {detail.organizations.length
                        ? `Organizações: ${detail.organizations.map((org) => org.name).join(", ")}.`
                        : "Não participa de nenhuma organização."}{" "}
                      Sessões abertas: {detail.openSessions}.
                    </p>
                    <div className="vj-form-actions">
                      <ConfirmButton
                        label="Enviar link de nova senha"
                        title="Enviar link de nova senha?"
                        text={`O link vai para ${item.email}.`}
                        onConfirm={() => act(() => people.reset(item.id), "Link enviado.")}
                      />
                      <ConfirmButton
                        label="Encerrar sessões"
                        title="Encerrar todas as sessões?"
                        text="A pessoa precisará entrar de novo em todos os aparelhos."
                        disabled={detail.openSessions === 0}
                        onConfirm={() =>
                          act(() => people.endSessions(item.id), "Sessões encerradas.").then(
                            (res) => res && refresh(item.id),
                          )
                        }
                      />
                      {detail.isMe ? null : item.status === "active" ? (
                        <ConfirmButton
                          label="Suspender conta"
                          title={`Suspender ${item.displayName ?? item.email}?`}
                          text="A pessoa sai na hora e não consegue entrar. Você pode reativar."
                          reason
                          danger
                          onConfirm={(reason) =>
                            act(
                              () => updateUserStatus(item.id, { status: "suspended", reason }),
                              "Conta suspensa.",
                            ).then((res) => res && refresh(item.id))
                          }
                        />
                      ) : (
                        <ConfirmButton
                          label="Reativar conta"
                          title={`Reativar ${item.displayName ?? item.email}?`}
                          text="A pessoa volta a poder entrar."
                          reason
                          onConfirm={(reason) =>
                            act(
                              () => updateUserStatus(item.id, { status: "active", reason }),
                              "Conta reativada.",
                            ).then((res) => res && refresh(item.id))
                          }
                        />
                      )}
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {more && items ? (
        <div>
          <Button variant="secondary" onClick={() => void load(items.length)}>
            Mostrar mais
          </Button>
        </div>
      ) : null}
    </div>
  );
}
