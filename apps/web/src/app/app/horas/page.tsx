"use client";

import { Alert, Breadcrumb, Button, Input, LoadingState, PageHeader } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { ListView } from "../../../components/backoffice/list-view";
import { fetchSessionAccount } from "../../../lib/crm";
import { backoffice, type AreaPage, type List } from "../../../lib/backoffice";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";
import { workspace } from "../../../lib/workspace";

const KEY = "vj_cronometro";
type Running = { since: number; what: string };
function saved(): Running | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Running | null;
  } catch {
    return null;
  }
}
function store(value: Running | null) {
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch {
    // Sem armazenamento, o cronômetro vale enquanto a tela estiver aberta.
  }
}
const clock = (ms: number) =>
  [3_600_000, 60_000, 1_000]
    .map((unit, i) => Math.floor(ms / unit) % (i === 0 ? 1_000 : 60))
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
/** Tem de ser a lista do modelo: atividade, data e horas. */
const isHours = (list: List) =>
  !list.archived &&
  ["nome", "data", "horas"].every((key) => list.fields.some((field) => field.key === key));

export default function HoursPage() {
  const { orgId } = useOrgContext();
  const [me, setMe] = useState<string | null>(null);
  const [page, setPage] = useState<AreaPage | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "ready">("loading");
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<Running | null>(null);
  const [now, setNow] = useState(0);
  const [round, setRound] = useState(0);

  const load = useCallback(async () => {
    if (!orgId) return;
    const menu = await workspace.spaces(orgId);
    if (isApiFailure(menu)) return setError(hubError(menu));
    setCanCreate(menu.canManage);
    for (const area of menu.areas) {
      if (area.name !== "Horas e honorários" && area.icon !== "calculator") continue;
      const found = await backoffice.area(area.key);
      if (!isApiFailure(found) && found.lists.some(isHours)) {
        setPage(found);
        return setState("ready");
      }
    }
    setState("missing");
  }, [orgId]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    setRunning(saved());
    setNow(Date.now());
    void fetchSessionAccount().then((account) => setMe(account?.user.id ?? null));
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const list = page?.lists.find(isHours);
  async function stop() {
    if (!running || !list || !page) return;
    const hours = Math.max(0.01, Math.round((Date.now() - running.since) / 36_000) / 100);
    const res = await backoffice.createRow(list.id, {
      nome: running.what || "Trabalho",
      data: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
      horas: hours,
      ...(me && page.people.some((item) => item.id === me) ? { pessoa: me } : {}),
      situacao: "Lançada",
    });
    // Se não salvou, o cronômetro continua: nenhuma hora se perde.
    if (isApiFailure(res)) return setError(hubError(res));
    setError(null);
    store(null);
    setRunning(null);
    setRound((value) => value + 1);
  }

  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Horas" }]} />
      <PageHeader title="Controle de horas" />
      {error ? <Alert tone="error" title={error} /> : null}
      {state === "loading" && !error ? <LoadingState label="Carregando horas" /> : null}
      {state === "missing" ? (
        <div className="vj-card vj-stack">
          <p>O controle de horas fica no espaço Horas e honorários.</p>
          {canCreate ? (
            <div>
              <Button
                onClick={async () => {
                  const res = await workspace.addSpace(orgId!, { template: "horas" });
                  if (isApiFailure(res)) setError(hubError(res));
                  else void load();
                }}
              >
                Começar a usar
              </Button>
            </div>
          ) : (
            <p className="vj-meta">Peça a quem administra a organização para criar.</p>
          )}
        </div>
      ) : null}
      {list && page ? (
        <>
          <form
            className="vj-card vj-inline-actions"
            onSubmit={(event) => {
              event.preventDefault();
              if (running) return void stop();
              const what = String(new FormData(event.currentTarget).get("what") ?? "").trim();
              const next = { since: Date.now(), what };
              store(next);
              setNow(Date.now());
              setRunning(next);
            }}
          >
            {running ? (
              <>
                <strong className="vj-widget-number" role="timer">
                  {clock(Math.max(0, now - running.since))}
                </strong>
                <span>{running.what}</span>
                <Button type="submit">Parar e guardar</Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (!window.confirm("Descartar este tempo?")) return;
                    store(null);
                    setRunning(null);
                  }}
                >
                  Descartar
                </Button>
              </>
            ) : (
              <>
                <label className="vj-visually-hidden" htmlFor="h-que">
                  No que vai trabalhar
                </label>
                <Input
                  id="h-que"
                  name="what"
                  required
                  maxLength={200}
                  placeholder="No que vai trabalhar"
                />
                <Button type="submit">Começar</Button>
              </>
            )}
          </form>
          <ListView key={round} list={list} page={page} />
          <p>
            <a href={`/app/espacos/${page.area.key}`}>Honorários, metas e automações</a>
          </p>
        </>
      ) : null}
    </div>
  );
}
