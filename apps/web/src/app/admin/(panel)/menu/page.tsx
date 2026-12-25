"use client";

import { Alert, Button, IconButton, LoadingState, PageHeader } from "@verasjuris/ui";
import { SECTIONS, type SectionKey } from "@verasjuris/validation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import { AreaForm } from "../../../../components/backoffice/area-form";
import { ConfirmButton } from "../../../../components/backoffice/confirm";
import { areaHref, useMenu } from "../../../../components/backoffice/menu";
import { backoffice, type Menu } from "../../../../lib/backoffice";
import { hubError, isApiFailure } from "../../../../lib/integration-hub";
import type { ApiFailure } from "../../../../lib/types";

export default function AdminMenuPage() {
  const { menu, setMenu } = useMenu();
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!menu) return <LoadingState label="Carregando menu" />;
  if (!menu.canManage) {
    return <Alert tone="info" title="Só o super administrador organiza o menu." />;
  }
  async function run(action: () => Promise<Menu | ApiFailure>): Promise<string | null> {
    setBusy(true);
    setError(null);
    const res = await action();
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return hubError(res);
    }
    setMenu(res);
    setEditing(null);
    return null;
  }
  function move(key: string, other: string) {
    const keys = menu!.areas.map((area) => area.key);
    const [from, to] = [keys.indexOf(key), keys.indexOf(other)];
    [keys[from], keys[to]] = [keys[to]!, keys[from]!];
    void run(() => backoffice.order(keys));
  }
  return (
    <div className="vj-stack">
      <PageHeader
        title="Organizar menu"
        description="Mude o nome, a ordem e quem vê cada módulo. Ocultar não apaga nada."
        actions={
          editing === "new" ? undefined : (
            <Button onClick={() => setEditing("new")}>Nova área</Button>
          )
        }
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {editing === "new" ? (
        <AreaForm
          area={null}
          onCancel={() => setEditing(null)}
          onSubmit={(body) => run(() => backoffice.createArea(body))}
        />
      ) : null}
      {(Object.keys(SECTIONS) as SectionKey[]).map((section) => {
        const areas = menu.areas.filter((area) => area.section === section);
        if (!areas.length) return null;
        return (
          <section key={section} className="vj-stack" aria-labelledby={`s-${section}`}>
            <h2 id={`s-${section}`} className="vj-section-title">
              {SECTIONS[section]}
            </h2>
            <ul className="vj-rows">
              {areas.map((area, i) => (
                <li key={area.key}>
                  <div>
                    <strong>
                      <a href={areaHref(area)}>{area.name}</a>
                    </strong>
                    {area.hidden ? <p className="vj-meta">Oculta do menu</p> : null}
                  </div>
                  <div className="vj-form-actions">
                    <IconButton
                      label={`Subir ${area.name}`}
                      disabled={busy || i === 0}
                      onClick={() => move(area.key, areas[i - 1]!.key)}
                    >
                      <ArrowUp size={18} aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      label={`Descer ${area.name}`}
                      disabled={busy || i === areas.length - 1}
                      onClick={() => move(area.key, areas[i + 1]!.key)}
                    >
                      <ArrowDown size={18} aria-hidden="true" />
                    </IconButton>
                    <Button
                      variant="secondary"
                      onClick={() => setEditing(editing === area.key ? null : area.key)}
                    >
                      Editar
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(() => backoffice.updateArea(area.key, { hidden: !area.hidden }))
                      }
                    >
                      {area.hidden ? "Mostrar" : "Ocultar"}
                    </Button>
                  </div>
                  {editing === area.key ? (
                    <div className="vj-row-wide vj-stack">
                      <AreaForm
                        area={area}
                        onCancel={() => setEditing(null)}
                        onSubmit={(body) => run(() => backoffice.updateArea(area.key, body))}
                      />
                      {area.builtIn ? null : (
                        <div>
                          <ConfirmButton
                            label="Apagar área"
                            title={`Apagar ${area.name}?`}
                            text="Todas as listas, registros e integrações dela serão apagados. Não dá para desfazer."
                            danger
                            onConfirm={() => run(() => backoffice.deleteArea(area.key))}
                          />
                        </div>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
