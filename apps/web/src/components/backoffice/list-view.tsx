"use client";

import { Alert, Button, Dialog, EmptyState, Input, LoadingState, Select } from "@verasjuris/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  backoffice,
  type AreaPage,
  type ImportResult,
  type List,
  type Row,
  type Rows,
} from "../../lib/backoffice";
import { dateTime, hubError, isApiFailure } from "../../lib/integration-hub";
import { ConfirmButton } from "./confirm";
import { asText, FieldInput, readForm, ShowValue } from "./value";

type View = "table" | "board";
const viewKey = (list: List) => `vj_lista_${list.id}`;
/** Cada pessoa vê a lista do jeito que deixou neste aparelho. */
function savedView(list: List): View {
  if (!list.statusField) return "table";
  try {
    return localStorage.getItem(viewKey(list)) === "table" ? "table" : "board";
  } catch {
    return "board";
  }
}

export function ListView({ list, page }: { list: List; page: AreaPage }) {
  const [data, setData] = useState<Rows | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [filter, setFilter] = useState({ q: "", status: "", archived: false });
  const [view, setView] = useState(() => savedView(list));
  /** Registro aberto; "new" = formulário vazio. */
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const canEdit = page.canWrite && !list.archived;
  const stage = list.fields.find((field) => field.key === list.statusField);
  const board = view === "board" && stage && !filter.archived;

  const load = useCallback(
    async (offset = 0) => {
      latest.current += 1;
      const ticket = latest.current;
      const res = await backoffice.rows(list.id, { ...filter, offset });
      // Uma busca mais antiga que demorou não troca o resultado da mais nova.
      if (ticket !== latest.current) return;
      if (isApiFailure(res)) {
        setError(hubError(res));
        return;
      }
      setError(null);
      setData((old) => (offset && old ? { ...res, items: [...old.items, ...res.items] } : res));
    },
    [list.id, filter],
  );
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), filter.q ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, filter.q]);

  const close = useCallback(() => {
    setEditing(null);
    setFormError(null);
  }, []);
  async function save(values: Record<string, unknown>) {
    setBusy(true);
    const res =
      editing === "new"
        ? await backoffice.createRow(list.id, values)
        : await backoffice.updateRow((editing as Row).id, { values });
    setBusy(false);
    if (isApiFailure(res)) {
      setFormError(hubError(res));
      return;
    }
    close();
    setNotice("Salvo.");
    await load();
  }
  async function change(row: Row, body: Record<string, unknown>, done: string) {
    const res = await backoffice.updateRow(row.id, body);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    close();
    setNotice(done);
    await load();
  }
  async function importFile(file: File) {
    setBusy(true);
    setImported(null);
    const res = await backoffice.import(list.id, file);
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    if (isApiFailure(res)) {
      setError(hubError(res));
      return;
    }
    setImported(res);
    await load();
  }

  const open = (row: Row) => {
    setNotice(null);
    setEditing(row);
  };
  const title = (row: Row) =>
    asText(list.fields[0]!, row.values[list.fields[0]!.key], page.people) || "Sem nome";
  const [first, ...others] = list.fields;
  const card = (row: Row) => (
    <li key={row.id} className="vj-board-card">
      <button type="button" className="vj-link-button" onClick={() => open(row)}>
        {title(row)}
      </button>
      {others
        .filter((field) => field.key !== stage?.key && row.values[field.key] !== undefined)
        .slice(0, 3)
        .map((field) => (
          <p key={field.key} className="vj-meta">
            {field.label}: {asText(field, row.values[field.key], page.people).slice(0, 80)}
          </p>
        ))}
      {canEdit && stage ? (
        <Select
          aria-label={`${stage.label} de ${title(row)}`}
          value={String(row.values[stage.key] ?? "")}
          onChange={(event) =>
            void change(
              row,
              { values: { [stage.key]: event.target.value || null } },
              `${title(row)}: ${event.target.value || "sem etapa"}.`,
            )
          }
        >
          <option value="">Sem etapa</option>
          {stage.options?.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </Select>
      ) : null}
    </li>
  );

  return (
    <section className="vj-stack" aria-label={list.name}>
      <div className="vj-list-bar">
        {canEdit ? <Button onClick={() => setEditing("new")}>Adicionar</Button> : null}
        <Input
          type="search"
          aria-label={`Buscar em ${list.name}`}
          placeholder="Buscar"
          value={filter.q}
          onChange={(event) => setFilter({ ...filter, q: event.target.value })}
        />
        {stage && !board ? (
          <Select
            aria-label={stage.label}
            value={filter.status}
            onChange={(event) => setFilter({ ...filter, status: event.target.value })}
          >
            <option value="">{stage.label}: todas</option>
            {stage.options?.map((option) => (
              <option key={option}>{option}</option>
            ))}
            <option value="-">Sem etapa</option>
          </Select>
        ) : null}
        {stage ? (
          <Button
            variant="secondary"
            onClick={() => {
              const next = view === "board" ? "table" : "board";
              setView(next);
              try {
                localStorage.setItem(viewKey(list), next);
              } catch {
                // Sem armazenamento, a escolha vale até sair da tela.
              }
              setFilter({ ...filter, status: "", archived: false });
            }}
          >
            {board ? "Ver em tabela" : "Ver em quadro"}
          </Button>
        ) : null}
        <details className="vj-more">
          <summary className="vj-button vj-button-secondary">Mais</summary>
          <div className="vj-more-panel">
            {canEdit ? (
              <Button
                variant="ghost"
                loading={busy && !editing}
                onClick={() => fileRef.current?.click()}
              >
                Importar planilha
              </Button>
            ) : null}
            <a className="vj-button vj-button-ghost" href={backoffice.exportUrl(list.id)} download>
              Baixar planilha
            </a>
            <Button
              variant="ghost"
              onClick={() => {
                setView("table");
                setFilter({ ...filter, status: "", archived: !filter.archived });
              }}
            >
              {filter.archived ? "Ver ativos" : "Ver arquivados"}
            </Button>
          </div>
        </details>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".csv,.xlsx,.txt"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importFile(file);
          }}
        />
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {imported ? (
        <Alert
          tone={imported.rejectedTotal ? "warning" : "success"}
          title={`${imported.created} ${imported.created === 1 ? "registro importado" : "registros importados"}.`}
        >
          {imported.rejectedTotal
            ? `${imported.rejectedTotal === 1 ? "1 linha ficou" : `${imported.rejectedTotal} linhas ficaram`} de fora. ${imported.rejected
                .slice(0, 5)
                .map((item) => `Linha ${item.line}: ${item.reason}`)
                .join(" ")}`
            : null}
          {imported.ignored.length
            ? ` Colunas sem campo igual: ${imported.ignored.join(", ")}.`
            : null}
        </Alert>
      ) : null}
      {filter.archived ? <p className="vj-meta">Mostrando os arquivados.</p> : null}

      {!data ? (
        error ? null : (
          <LoadingState label="Carregando registros" />
        )
      ) : data.total === 0 ? (
        <EmptyState title={filter.q || filter.status ? "Nada encontrado" : "Nada aqui ainda"}>
          {canEdit && !filter.q && !filter.archived
            ? "Adicione o primeiro registro ou importe uma planilha."
            : "Mude a busca ou o filtro."}
        </EmptyState>
      ) : (
        <>
          <p className="vj-meta">
            {data.total.toLocaleString("pt-BR")} {data.total === 1 ? "registro" : "registros"}
            {data.sums
              .filter((sum) => sum.value !== 0)
              .map((sum) => {
                const field = list.fields.find((item) => item.key === sum.key)!;
                return `. ${field.label}: ${asText(field, sum.value, page.people)}`;
              })
              .join("")}
          </p>
          {board ? (
            <div className="vj-board">
              {[...(stage.options ?? []), null].map((option) => {
                const rows = data.items.filter((row) => (row.values[stage.key] ?? null) === option);
                const total = data.stages.find((item) => item.value === option)?.count ?? 0;
                if (option === null && total === 0) return null;
                return (
                  <section key={option ?? "-"} className="vj-board-column">
                    <h3>
                      {option ?? "Sem etapa"} <span className="vj-meta">{total}</span>
                    </h3>
                    <ul>{rows.map(card)}</ul>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="vj-table-wrap vj-list-table">
              <table className="vj-table">
                <thead>
                  <tr>
                    {list.fields.map((field) => (
                      <th key={field.key} scope="col">
                        {field.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">
                        <button type="button" className="vj-link-button" onClick={() => open(row)}>
                          {title(row)}
                        </button>
                      </th>
                      {others.map((field) => (
                        <td
                          key={field.key}
                          data-label={field.label}
                          data-empty={row.values[field.key] === undefined}
                        >
                          <ShowValue
                            field={field}
                            value={row.values[field.key]}
                            people={page.people}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.items.length < data.total ? (
            <div>
              <Button variant="secondary" onClick={() => void load(data.items.length)}>
                Mostrar mais
              </Button>
            </div>
          ) : null}
        </>
      )}

      <Dialog
        open={editing !== null}
        title={
          editing === "new"
            ? `Adicionar em ${list.name}`
            : editing
              ? title(editing).slice(0, 80)
              : ""
        }
        onClose={close}
      >
        {editing ? (
          <form
            className="vj-stack"
            onSubmit={(event) => {
              event.preventDefault();
              void save(readForm(list.fields, new FormData(event.currentTarget)));
            }}
          >
            {formError ? <Alert tone="error" title={formError} /> : null}
            <fieldset className="vj-plain-fieldset" disabled={!canEdit}>
              {(first ? list.fields : []).map((field) => (
                <FieldInput
                  key={field.key}
                  field={field}
                  value={editing === "new" ? undefined : editing.values[field.key]}
                  people={page.people}
                />
              ))}
            </fieldset>
            {editing === "new" ? null : (
              <p className="vj-meta">
                Criado em {dateTime(editing.createdAt)}. Alterado em {dateTime(editing.updatedAt)}.
                {editing.external ? " Veio de uma integração." : ""}
              </p>
            )}
            <div className="vj-form-actions">
              {canEdit ? (
                <Button type="submit" loading={busy}>
                  Salvar
                </Button>
              ) : null}
              {canEdit && editing !== "new" ? (
                <Button
                  variant="secondary"
                  onClick={() =>
                    void change(
                      editing,
                      { archived: !editing.archived },
                      editing.archived ? "Registro restaurado." : "Registro arquivado.",
                    )
                  }
                >
                  {editing.archived ? "Restaurar" : "Arquivar"}
                </Button>
              ) : null}
              <Button variant="ghost" onClick={close}>
                Fechar
              </Button>
            </div>
          </form>
        ) : null}
        {canEdit && editing && editing !== "new" && editing.archived ? (
          <ConfirmButton
            label="Apagar de vez"
            title="Apagar este registro?"
            text="Não dá para desfazer."
            danger
            onConfirm={async () => {
              const res = await backoffice.deleteRow(editing.id);
              if (isApiFailure(res)) {
                setFormError(hubError(res));
                return;
              }
              close();
              setNotice("Registro apagado.");
              await load();
            }}
          />
        ) : null}
      </Dialog>
    </section>
  );
}
