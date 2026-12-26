"use client";

import { Alert, Badge, Breadcrumb, Button, Input, LoadingState, PageHeader } from "@verasjuris/ui";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ICONS } from "../../../components/backoffice/menu";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";
import { workspace, type SpaceMenu } from "../../../lib/workspace";

export default function SpacesPage() {
  const { orgId } = useOrgContext();
  const router = useRouter();
  const [menu, setMenu] = useState<SpaceMenu | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!orgId) return;
    void workspace.spaces(orgId).then((res) => {
      if (isApiFailure(res)) return setError(hubError(res));
      setMenu(res);
      setAdding(res.areas.length === 0);
    });
  }, [orgId]);
  async function add(body: Record<string, unknown>, id: string) {
    setBusy(id);
    const res = await workspace.addSpace(orgId!, body);
    setBusy(null);
    if (isApiFailure(res)) setError(hubError(res));
    else router.push(`/app/espacos/${res.key}`);
  }
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Espaços" }]} />
      <PageHeader
        title="Espaços"
        description="Listas, quadros e automações do seu jeito. Só a sua organização vê."
        actions={
          menu?.canManage && menu.areas.length ? (
            <Button variant="secondary" onClick={() => setAdding(!adding)}>
              {adding ? "Fechar modelos" : "Novo espaço"}
            </Button>
          ) : undefined
        }
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {!menu && !error ? <LoadingState label="Carregando espaços" /> : null}
      {menu?.areas.length ? (
        <ul className="vj-bento">
          {menu.areas
            .filter((area) => !area.hidden)
            .map((area) => {
              const Icon = ICONS[area.icon] ?? ICONS.folder!;
              return (
                <li key={area.key} className="vj-tile">
                  <a className="vj-tile-link" href={`/app/espacos/${area.key}`}>
                    <Icon size={22} aria-hidden="true" />
                    <strong>{area.name}</strong>
                    <span>{area.description}</span>
                  </a>
                </li>
              );
            })}
        </ul>
      ) : menu && !menu.canManage ? (
        <p className="vj-meta">Quem administra a organização ainda não criou espaços.</p>
      ) : null}
      {menu?.canManage && adding ? (
        <section className="vj-stack" aria-labelledby="modelos">
          <h2 id="modelos" className="vj-section-title">
            Modelos prontos
          </h2>
          <ul className="vj-bento">
            {[...menu.templates]
              .sort((a, b) => Number(b.recommended) - Number(a.recommended))
              .map((item) => (
                <li key={item.key} className="vj-tile vj-stack">
                  <strong>
                    {item.name}{" "}
                    {item.recommended ? <Badge tone="success">Para o seu ambiente</Badge> : null}
                  </strong>
                  <p className="vj-meta">{item.lists.join(", ")}</p>
                  <div>
                    <Button
                      variant="secondary"
                      disabled={item.added}
                      loading={busy === item.key}
                      onClick={() => void add({ template: item.key }, item.key)}
                    >
                      {item.added ? "Já adicionado" : "Usar"}
                    </Button>
                  </div>
                </li>
              ))}
          </ul>
          <form
            className="vj-card vj-stack vj-form-narrow"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void add(
                { name: form.get("name"), description: form.get("description"), icon: "folder" },
                "new",
              );
            }}
          >
            <h2 className="vj-card-title">Começar do zero</h2>
            <label className="vj-stack" htmlFor="e-nome">
              Nome
              <Input id="e-nome" name="name" required minLength={2} maxLength={40} />
            </label>
            <label className="vj-stack" htmlFor="e-texto">
              Para que serve (opcional)
              <Input id="e-texto" name="description" maxLength={200} />
            </label>
            <div>
              <Button type="submit" loading={busy === "new"}>
                Criar
              </Button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}
