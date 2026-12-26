"use client";

import { Alert, Button, Input, Select } from "@verasjuris/ui";
import { useState } from "react";
import { backoffice, type AreaPage, type List, type Rule } from "../../lib/backoffice";
import { hubError, isApiFailure } from "../../lib/integration-hub";

/** Automações da lista, em frases: quando acontece isto, faça aquilo. */
export function Rules({ list, onPage }: { list: List; onPage: (page: AreaPage) => void }) {
  const [on, setOn] = useState<Rule["on"]>(() =>
    list.fields.some((field) => field.type === "date") ? "due" : "created",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dates = list.fields.filter((field) => field.type === "date");
  const people = list.fields.filter((field) => field.type === "person");
  const stage = list.fields.find((field) => field.key === list.statusField);
  const save = async (rules: Rule[]) => {
    setBusy(true);
    const res = await backoffice.updateList(list.id, { rules });
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      return false;
    }
    setError(null);
    onPage(res);
    return true;
  };
  const describe = (rule: Rule) => {
    const start =
      rule.on === "created"
        ? "Registro novo"
        : rule.on === "stage"
          ? `Chegou em ${rule.stage}`
          : `${list.fields.find((field) => field.key === rule.field)?.label ?? "Data"} ${rule.days ? `em até ${rule.days} dias` : "hoje"}`;
    const who =
      people.find((field) => field.key === rule.personField)?.label ?? "quem criou o registro";
    return `${start}: ${rule.do === "task" ? "criar tarefa para" : "avisar"} ${who}. ${rule.text}`;
  };
  return (
    <details className="vj-card">
      <summary>Automações{list.rules.length ? ` (${list.rules.length})` : ""}</summary>
      <div className="vj-stack">
        {error ? <Alert tone="error" title={error} /> : null}
        {list.rules.length ? (
          <ul className="vj-rows">
            {list.rules.map((rule) => (
              <li key={rule.id}>
                <span>{describe(rule)}</span>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void save(list.rules.filter((item) => item.id !== rule.id))}
                >
                  Tirar
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <form
          className="vj-stack vj-form-narrow"
          onSubmit={async (event) => {
            event.preventDefault();
            const target = event.currentTarget;
            const form = new FormData(target);
            const text = (key: string) => String(form.get(key) ?? "") || undefined;
            const ok = await save([
              ...list.rules,
              {
                on,
                do: text("do") as Rule["do"],
                text: text("text") ?? "",
                ...(text("person") ? { personField: text("person") } : {}),
                ...(on === "stage" ? { stage: text("stage") } : {}),
                ...(on === "due" ? { field: text("field"), days: Number(form.get("days")) } : {}),
              },
            ]);
            if (ok) target.reset();
          }}
        >
          <label className="vj-stack" htmlFor={`r-on-${list.id}`}>
            Quando
            <Select
              id={`r-on-${list.id}`}
              value={on}
              onChange={(event) => setOn(event.target.value as Rule["on"])}
            >
              {dates.length ? <option value="due">Uma data estiver perto</option> : null}
              {stage ? <option value="stage">Chegar a uma etapa</option> : null}
              <option value="created">Entrar um registro novo</option>
            </Select>
          </label>
          {on === "due" ? (
            <div className="vj-pair">
              <label className="vj-stack" htmlFor={`r-f-${list.id}`}>
                Data
                <Select id={`r-f-${list.id}`} name="field">
                  {dates.map((field) => (
                    <option key={field.key} value={field.key}>
                      {field.label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="vj-stack" htmlFor={`r-d-${list.id}`}>
                Dias antes
                <Input
                  id={`r-d-${list.id}`}
                  name="days"
                  type="number"
                  min={0}
                  max={90}
                  defaultValue={3}
                  required
                />
              </label>
            </div>
          ) : on === "stage" ? (
            <label className="vj-stack" htmlFor={`r-s-${list.id}`}>
              Etapa
              <Select id={`r-s-${list.id}`} name="stage">
                {stage?.options?.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </Select>
            </label>
          ) : null}
          <div className="vj-pair">
            <label className="vj-stack" htmlFor={`r-do-${list.id}`}>
              Fazer
              <Select id={`r-do-${list.id}`} name="do">
                <option value="notify">Avisar</option>
                <option value="task">Criar tarefa</option>
              </Select>
            </label>
            <label className="vj-stack" htmlFor={`r-p-${list.id}`}>
              Para quem
              <Select id={`r-p-${list.id}`} name="person">
                <option value="">Quem criou o registro</option>
                {people.map((field) => (
                  <option key={field.key} value={field.key}>
                    {field.label}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <label className="vj-stack" htmlFor={`r-t-${list.id}`}>
            Texto
            <Input id={`r-t-${list.id}`} name="text" required minLength={2} maxLength={160} />
          </label>
          <div>
            <Button type="submit" loading={busy}>
              Ligar automação
            </Button>
          </div>
        </form>
      </div>
    </details>
  );
}
