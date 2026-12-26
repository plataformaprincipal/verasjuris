"use client";

import { Alert, Button, ErrorState, LoadingState, PageHeader } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { backoffice, type AreaPage } from "../../lib/backoffice";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { AdsView } from "./ads";
import { AreaForm } from "./area-form";
import { Connections } from "./connections";
import { ListEditor, ListRemoval } from "./list-editor";
import { ListView } from "./list-view";
import { Rules } from "./rules";
import { useMenu } from "./menu";

/** Uma área inteira. `attached` = embaixo da tela pronta de um módulo do sistema. */
export function AreaView({ areaKey, attached = false }: { areaKey: string; attached?: boolean }) {
  const { setMenu } = useMenu();
  const [page, setPage] = useState<AreaPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** Lista aberta, "ads" ou "links". */
  const [tab, setTab] = useState("");
  const [form, setForm] = useState<"area" | "list" | "new" | null>(null);

  useEffect(() => {
    let current = true;
    void backoffice.area(areaKey).then((res) => {
      if (!current) return;
      if (isApiFailure(res)) setFailure(hubError(res));
      else {
        setPage(res);
        const wanted = new URLSearchParams(window.location.search).get("lista");
        const open = res.lists.filter((list) => !list.archived);
        setTab((open.find((list) => list.id === wanted) ?? open[0])?.id ?? "");
      }
    });
    return () => {
      current = false;
    };
  }, [areaKey]);
  const closeForm = useCallback(() => setForm(null), []);

  if (!page) {
    // Embaixo de um módulo pronto, uma falha daqui não pode esconder a tela dele.
    if (attached) return null;
    return failure ? (
      <ErrorState title="Não foi possível abrir">{failure}</ErrorState>
    ) : (
      <LoadingState label="Carregando área" />
    );
  }
  const { area, lists, canManage } = page;
  if (attached && !canManage && lists.length === 0) return null;
  const list = lists.find((item) => item.id === tab);
  const hasAds =
    area.key === "marketing" || page.connections.some((item) => /_ads$|^ga4$/.test(item.provider));
  const show = (next: AreaPage, open?: string | null) => {
    setPage(next);
    setForm(null);
    setError(null);
    if (open !== undefined) setTab(open ?? "");
  };
  const tabButton = (key: string, label: string) => (
    <button
      key={key}
      type="button"
      className="vj-chat-switch"
      aria-pressed={tab === key && form !== "new"}
      onClick={() => {
        setTab(key);
        setForm(null);
      }}
    >
      {label}
    </button>
  );

  return (
    <div className={attached ? "vj-stack vj-attached" : "vj-stack"}>
      {attached ? (
        <h2 className="vj-section-title">Listas e integrações deste módulo</h2>
      ) : (
        <PageHeader
          title={area.name}
          description={area.description || undefined}
          actions={
            canManage ? (
              <Button variant="secondary" onClick={() => setForm(form === "area" ? null : "area")}>
                Editar área
              </Button>
            ) : undefined
          }
        />
      )}
      {form === "area" ? (
        <AreaForm
          area={area}
          space={canManage && !page.canConnect}
          onCancel={closeForm}
          onSubmit={async (body) => {
            const res = await backoffice.updateArea(area.key, body);
            if (isApiFailure(res)) return hubError(res);
            setMenu(res);
            const next = res.areas.find((item) => item.key === area.key);
            if (next) setPage({ ...page, area: next });
            setForm(null);
            return null;
          }}
        />
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <nav className="vj-market-tabs" aria-label={`Partes de ${area.name}`}>
        {lists.filter((item) => !item.archived).map((item) => tabButton(item.id, item.name))}
        {hasAds ? tabButton("ads", "Anúncios") : null}
        {page.canConnect ? tabButton("links", "Integrações") : null}
        {canManage ? (
          <Button variant="secondary" onClick={() => setForm("new")}>
            Nova lista
          </Button>
        ) : null}
      </nav>
      {form === "new" || (form === "list" && list) ? (
        <ListEditor
          key={form === "new" ? "new" : list!.id}
          areaKey={area.key}
          list={form === "new" ? null : list!}
          onCancel={closeForm}
          onSaved={(next, id) => show(next, id)}
        />
      ) : tab === "ads" ? (
        <AdsView areaKey={area.key} canManage={canManage} />
      ) : tab === "links" ? (
        <Connections page={page} onPage={setPage} />
      ) : list ? (
        <>
          <div className="vj-header-actions">
            <h2 className="vj-section-title">
              {list.name}
              {list.archived ? " (arquivada)" : ""}
            </h2>
            {canManage ? (
              <Button variant="ghost" onClick={() => setForm("list")}>
                Editar lista
              </Button>
            ) : null}
          </div>
          {canManage && !page.canConnect ? (
            <Rules key={`r${list.id}`} list={list} onPage={setPage} />
          ) : null}
          <ListView key={`${list.id}:${JSON.stringify(list.fields)}`} list={list} page={page} />
        </>
      ) : attached ? null : (
        <p>Escolha uma lista ou crie outra.</p>
      )}
      {canManage && list && (form === "list" || list.archived) ? (
        <ListRemoval
          list={list}
          onError={setError}
          onDone={(next) =>
            show(
              next,
              next.lists.find((item) => item.id === list.id && !item.archived)?.id ??
                next.lists.find((item) => !item.archived)?.id ??
                null,
            )
          }
        />
      ) : null}
      {canManage && lists.some((item) => item.archived) ? (
        <details>
          <summary>Listas arquivadas</summary>
          <div className="vj-market-tabs">
            {lists.filter((item) => item.archived).map((item) => tabButton(item.id, item.name))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
