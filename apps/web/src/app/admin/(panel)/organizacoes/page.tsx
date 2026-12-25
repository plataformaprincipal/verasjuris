"use client";

import {
  Alert,
  Button,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { ConfirmButton } from "../../../../components/backoffice/confirm";
import { people, type OrgDetail } from "../../../../lib/backoffice";
import { api, dateTime, hubError, isApiFailure } from "../../../../lib/integration-hub";

type OrgRow = {
  id: string;
  name: string;
  status: string;
  internalCompany: boolean;
  createdAt: string;
};
const PAGE = 50;

export default function AdminOrgsPage() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<OrgRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<OrgDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(
    async (offset = 0) => {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (q.trim()) params.set("q", q.trim());
      const res = await api<{ items: OrgRow[] }>(`/platform/organizations?${params}`);
      if (isApiFailure(res)) {
        setError(hubError(res));
        return;
      }
      setItems((old) => (offset && old ? [...old, ...res.items] : res.items));
      setMore(res.items.length === PAGE);
    },
    [q],
  );
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);
  async function show(id: string) {
    const res = await people.org(id);
    if (isApiFailure(res)) setError(hubError(res));
    else setOpen(res);
  }
  async function finish(res: unknown, id: string, done: string) {
    if (isApiFailure(res as never)) {
      setNotice(null);
      setError(hubError(res as never));
      return;
    }
    setError(null);
    setNotice(done);
    await Promise.all([show(id), load()]);
  }
  return (
    <div className="vj-stack">
      <PageHeader
        title="Organizações"
        description="Edite nome e situação. Processos e documentos dos clientes não aparecem aqui."
      />
      <div className="vj-list-bar">
        <Input
          type="search"
          aria-label="Buscar organizações"
          placeholder="Buscar por nome"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {!items ? (
        error ? null : (
          <LoadingState label="Carregando organizações" />
        )
      ) : items.length === 0 ? (
        <EmptyState title="Nenhuma organização">Mude a busca.</EmptyState>
      ) : (
        <ul className="vj-rows">
          {items.map((item) => {
            const detail = open?.id === item.id ? open : null;
            const active = item.status === "active";
            return (
              <li key={item.id}>
                <div>
                  <strong translate="no">{item.name}</strong>
                  <p>
                    <span className={`vj-state vj-state-${active ? "success" : "error"}`}>
                      {active ? "Ativa" : "Suspensa"}
                    </span>
                    , criada em {dateTime(item.createdAt)}
                    {item.internalCompany ? ". É a empresa do VerasJuris" : ""}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  aria-expanded={Boolean(detail)}
                  onClick={() => (detail ? setOpen(null) : void show(item.id))}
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
                        void people
                          .renameOrg(item.id, name)
                          .then((res) => finish(res, item.id, "Nome salvo."));
                      }}
                    >
                      <FormField id="o-name" label="Nome">
                        <Input
                          id="o-name"
                          name="name"
                          required
                          minLength={2}
                          maxLength={160}
                          defaultValue={detail.name}
                        />
                      </FormField>
                      <div>
                        <Button type="submit">Salvar nome</Button>
                      </div>
                    </form>
                    <div className="vj-stack">
                      <h3 className="vj-label">Pessoas</h3>
                      <ul>
                        {detail.members.map((member) => (
                          <li key={member.id} translate="no">
                            {member.name ? `${member.name}, ` : ""}
                            {member.email}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <ConfirmButton
                        label={active ? "Suspender organização" : "Reativar organização"}
                        title={`${active ? "Suspender" : "Reativar"} ${item.name}?`}
                        text={
                          active
                            ? "As pessoas dela perdem o acesso ao trabalho da organização. Nada é apagado."
                            : "As pessoas dela voltam a ter acesso."
                        }
                        reason
                        danger={active}
                        onConfirm={(reason) =>
                          people
                            .orgStatus(item.id, active ? "suspended" : "active", reason)
                            .then((res) =>
                              finish(
                                res,
                                item.id,
                                active ? "Organização suspensa." : "Organização reativada.",
                              ),
                            )
                        }
                      />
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
