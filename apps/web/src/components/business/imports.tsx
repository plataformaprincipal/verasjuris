"use client";

import { Alert, Button, FormField, Select } from "@verasjuris/ui";
import { IMPORT_COLUMNS, IMPORT_KINDS, type ImportKind } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { importBase, imports, type Import } from "../../lib/business";
import { usePage } from "./use-page";

const KINDS = Object.keys(IMPORT_KINDS) as ImportKind[];
const STATUS = {
  preview: { tone: "warning", text: "Esperando você conferir" },
  done: { tone: "success", text: "Importada" },
  undone: { tone: "neutral", text: "Desfeita" },
} as const;

/** Modelo com os nomes de coluna certos, aberto direto no Excel. */
function template(kind: ImportKind) {
  const header = IMPORT_COLUMNS[kind].map((column) => column.label).join(";");
  return `data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${header}\r\n`)}`;
}

export function Imports({
  jobId,
  orgId,
  sku,
  open,
}: {
  jobId: string;
  /** Nulo na área da equipe. */
  orgId: string | null;
  sku: string;
  open: boolean;
}) {
  const base = importBase(jobId, orgId);
  const load = useCallback(() => imports.list(base), [base]);
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  const allowed = sku === "SRV_MIG_BASICA" ? KINDS.slice(0, 2) : KINDS;
  const [kind, setKind] = useState<ImportKind>("clients");
  if (!data) return pending;
  const put = (item: Import) =>
    setData({ items: [item, ...data.items.filter((other) => other.id !== item.id)] });
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {open ? (
        <div className="vj-stack vj-form-narrow">
          <FormField
            id={`tipo-${jobId}`}
            label="O que está na planilha"
            hint={`Colunas: ${IMPORT_COLUMNS[kind].map((c) => (c.required ? `${c.label} (obrigatória)` : c.label)).join(", ")}.`}
          >
            <Select
              id={`tipo-${jobId}`}
              value={kind}
              onChange={(event) => setKind(event.target.value as ImportKind)}
            >
              {allowed.map((key) => (
                <option key={key} value={key}>
                  {IMPORT_KINDS[key]}
                </option>
              ))}
            </Select>
          </FormField>
          <div className="vj-form-actions">
            <label className="vj-button vj-button-primary vj-upload">
              {busy === "envio" ? "Lendo a planilha" : "Enviar planilha"}
              <input
                className="vj-visually-hidden"
                type="file"
                accept=".xlsx,.csv"
                disabled={busy !== null}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file)
                    void run("envio", () => imports.send(base, kind, file)).then(
                      (item) => item && put(item),
                    );
                }}
              />
            </label>
            <a
              className="vj-button vj-button-ghost"
              href={template(kind)}
              download={`modelo-${kind}.csv`}
            >
              Baixar modelo
            </a>
          </div>
          <p className="vj-hint">
            Comece pelos clientes. Nada é gravado antes de você conferir. Arquivo de até 4 MB.
          </p>
        </div>
      ) : null}
      {data.items.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <h4 className="vj-card-title">
            {IMPORT_KINDS[item.kind]}: {item.fileName}
          </h4>
          <p>
            <span className={`vj-state vj-state-${STATUS[item.status].tone}`}>
              {STATUS[item.status].text}
            </span>
          </p>
          {item.status === "undone" ? null : (
            <p>
              <strong>{item.ready.toLocaleString("pt-BR")}</strong>{" "}
              {item.status === "preview" ? "prontas para entrar" : "itens criados"}.{" "}
              {item.problemCount > 0
                ? item.problemCount === 1
                  ? "Uma linha ficou de fora."
                  : `${item.problemCount.toLocaleString("pt-BR")} linhas ficaram de fora.`
                : "Nenhuma linha com problema."}
            </p>
          )}
          {item.problems.length > 0 && item.status !== "undone" ? (
            <details>
              <summary>Ver o que ficou de fora</summary>
              <ul>
                {item.problems.map((problem) => (
                  <li key={problem.line}>
                    Linha {problem.line}: {problem.message}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {item.status === "preview" && item.sample.length > 0 ? (
            <details open>
              <summary>Primeiras linhas</summary>
              <Sample item={item} />
            </details>
          ) : null}
          {open && item.status === "preview" ? (
            <div className="vj-form-actions">
              <Button
                loading={busy === item.id}
                disabled={item.ready === 0}
                onClick={() =>
                  void run(item.id, () => imports.confirm(base, item.id), "Dados importados.").then(
                    (done) => done && put(done),
                  )
                }
              >
                Importar {item.ready.toLocaleString("pt-BR")}
              </Button>
              <Button
                variant="ghost"
                disabled={busy !== null}
                onClick={() =>
                  void run(item.id, () => imports.discard(base, item.id)).then(
                    (list) => list && setData(list),
                  )
                }
              >
                Descartar
              </Button>
            </div>
          ) : null}
          {item.canUndo ? (
            <div>
              <Button
                variant="ghost"
                loading={busy === item.id}
                onClick={() => {
                  if (
                    window.confirm(
                      `Apagar os ${item.ready.toLocaleString("pt-BR")} itens criados por esta planilha? O que você cadastrou de outro jeito continua.`,
                    )
                  )
                    void run(
                      item.id,
                      () => imports.undo(base, item.id),
                      "Importação desfeita.",
                    ).then((list) => list && setData(list));
                }}
              >
                Desfazer importação
              </Button>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function Sample({ item }: { item: Import }) {
  const columns = IMPORT_COLUMNS[item.kind].filter((column) =>
    item.sample.some((row) => row[column.key]),
  );
  return (
    <div className="vj-table-cards">
      <div className="vj-table-wrap">
        <table className="vj-table">
          <caption className="vj-visually-hidden">Primeiras linhas da planilha</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {item.sample.map((row, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: amostra fixa, sem reordenar.
              <tr key={index}>
                {columns.map((column) => (
                  <td key={column.key} data-label={column.label}>
                    {row[column.key] || "Vazio"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
