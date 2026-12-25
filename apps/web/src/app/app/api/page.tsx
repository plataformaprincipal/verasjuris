"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  EmptyState,
  FormField,
  Input,
  PageHeader,
} from "@verasjuris/ui";
import { API_EVENTS, API_SCOPES } from "@verasjuris/validation";
import { useMemo, useState } from "react";
import { ContractFirst, SecretOnce } from "../../../components/business/copy";
import { usePage } from "../../../components/business/use-page";
import { apiAccess, type Delivery } from "../../../lib/business";
import { dateTime } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

const DELIVERY = {
  pending: { tone: "warning", text: "Vai tentar de novo" },
  sent: { tone: "success", text: "Entregue" },
  failed: { tone: "error", text: "Não entregue" },
} as const;

function Choices({ name, options }: { name: string; options: Record<string, string> }) {
  return Object.entries(options).map(([key, label]) => (
    <label key={key} className="vj-check">
      <input type="checkbox" name={name} value={key} defaultChecked />
      <span>{label}</span>
    </label>
  ));
}

export default function ApiPage() {
  const org = useOrgContext();
  const load = useMemo(() => (org.orgId ? () => apiAccess.get(org.orgId!) : null), [org.orgId]);
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  const [secret, setSecret] = useState<{ title: string; label: string; value: string } | null>(
    null,
  );
  const [log, setLog] = useState<{ id: string; items: Delivery[] } | null>(null);
  if (org.ready && !org.orgId) {
    return <EmptyState title="Escolha uma organização">A API é da organização.</EmptyState>;
  }
  if (!data) return pending;
  const orgId = org.orgId!;
  const { plan } = data;
  const max = Math.max(1, ...data.days.map((item) => item.calls));
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "API" }]} />
      <PageHeader
        title="API"
        description="Deixe outro sistema da empresa ler os dados daqui, com segurança."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {secret ? <SecretOnce {...secret} onClose={() => setSecret(null)} /> : null}
      {!plan.active ? (
        <ContractFirst sku="API_BASIC">
          A API ainda não está contratada. A Básica traz 10.000 consultas por mês.
        </ContractFirst>
      ) : (
        <section className="vj-card vj-stack" aria-labelledby="uso">
          <h2 id="uso" className="vj-card-title">
            Uso deste mês
          </h2>
          <p>
            <strong>{plan.used.toLocaleString("pt-BR")}</strong>
            {plan.limit === null ? " consultas" : ` de ${plan.limit.toLocaleString("pt-BR")}`}, até{" "}
            {plan.perMinute} por minuto
          </p>
          {plan.limit !== null ? (
            <progress
              aria-label="Uso da cota do mês"
              max={plan.limit}
              value={Math.min(plan.used, plan.limit)}
            />
          ) : null}
          {data.days.length > 0 ? (
            <details>
              <summary>Por dia</summary>
              <ul className="vj-usage">
                {data.days.map((item) => (
                  <li key={item.day}>
                    <div>
                      <span id={`d-${item.day}`}>{item.day.split("-").reverse().join("/")}</span>
                      <span>{item.calls.toLocaleString("pt-BR")}</span>
                    </div>
                    <progress aria-labelledby={`d-${item.day}`} max={max} value={item.calls} />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      )}

      <section className="vj-card vj-stack" aria-labelledby="chaves">
        <h2 id="chaves" className="vj-card-title">
          Chaves
        </h2>
        {data.keys.length === 0 ? <p>Nenhuma chave criada.</p> : null}
        <ul className="vj-rows">
          {data.keys.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <p>{item.scopes.map((scope) => API_SCOPES[scope]).join(", ")}</p>
                <p className="vj-meta">
                  <code translate="no">{item.hint}</code>,{" "}
                  {item.lastUsedAt ? `usada em ${dateTime(item.lastUsedAt)}` : "nunca usada"}
                </p>
              </div>
              <Button
                variant="ghost"
                loading={busy === item.id}
                onClick={() => {
                  if (
                    window.confirm(
                      `Apagar a chave ${item.name}? O sistema que usa ela para de funcionar na hora.`,
                    )
                  )
                    void run(
                      item.id,
                      () => apiAccess.revoke(orgId, item.id),
                      "Chave apagada.",
                    ).then((res) => res && setData(res));
                }}
              >
                Apagar
              </Button>
            </li>
          ))}
        </ul>
        {plan.active ? (
          <details open={data.keys.length === 0}>
            <summary>Criar chave</summary>
            <form
              className="vj-stack vj-form-narrow"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void run("chave", () =>
                  apiAccess.createKey(orgId, {
                    name: form.get("name"),
                    scopes: form.getAll("scopes"),
                  }),
                ).then((res) => {
                  if (!res) return;
                  setData(res);
                  setSecret({ title: "Sua chave da API", label: "Chave", value: res.key });
                });
              }}
            >
              <FormField id="k-nome" label="Nome" hint="Para você lembrar onde ela é usada.">
                <Input id="k-nome" name="name" required minLength={2} maxLength={80} />
              </FormField>
              <fieldset className="vj-stack vj-plain">
                <legend>O que ela pode ler</legend>
                <Choices name="scopes" options={API_SCOPES} />
              </fieldset>
              <div>
                <Button type="submit" loading={busy === "chave"}>
                  Criar chave
                </Button>
              </div>
            </form>
          </details>
        ) : null}
      </section>

      <section className="vj-card vj-stack" aria-labelledby="avisos">
        <h2 id="avisos" className="vj-card-title">
          Avisos automáticos
        </h2>
        <p>
          O VerasJuris chama o seu sistema em poucos minutos quando algo muda. O aviso leva só o
          tipo e o código do item, nunca dados pessoais.
        </p>
        {!plan.webhooks ? (
          <p>
            Faz parte da API Profissional.{" "}
            <a href="/app/assinatura?plano=API_PRO">Ver a API Profissional</a>
          </p>
        ) : null}
        <ul className="vj-rows">
          {data.webhooks.map((item) => (
            <li key={item.id}>
              <div>
                <strong translate="no">{item.url}</strong>
                <p>{item.events.map((event) => API_EVENTS[event]).join(", ")}</p>
                <p>
                  <span className={`vj-state vj-state-${item.active ? "success" : "neutral"}`}>
                    {item.active ? "Ligado" : "Pausado"}
                  </span>
                  {item.failures > 0 ? `, ${item.failures} falhas seguidas` : ""}
                </p>
                {log?.id === item.id ? (
                  <ul>
                    {log.items.length === 0 ? <li>Nenhum envio ainda.</li> : null}
                    {log.items.map((row) => (
                      <li key={row.id}>
                        {dateTime(row.createdAt)}, {API_EVENTS[row.event]}:{" "}
                        {DELIVERY[row.status].text}
                        {row.responseStatus ? ` (HTTP ${row.responseStatus})` : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <div className="vj-form-actions">
                <Button
                  variant="secondary"
                  onClick={() =>
                    void run(item.id, () => apiAccess.deliveries(orgId, item.id)).then(
                      (res) => res && setLog({ id: item.id, items: res.items }),
                    )
                  }
                >
                  Últimos envios
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    void run(item.id, () =>
                      apiAccess.webhook(orgId, item.id, item.active ? "pause" : "resume"),
                    ).then((res) => res && setData(res))
                  }
                >
                  {item.active ? "Pausar" : "Ligar"}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm("Apagar este aviso?"))
                      void run(item.id, () => apiAccess.webhook(orgId, item.id, "delete")).then(
                        (res) => res && setData(res),
                      );
                  }}
                >
                  Apagar
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {plan.webhooks ? (
          <details>
            <summary>Criar aviso</summary>
            <form
              className="vj-stack vj-form-narrow"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void run("aviso", () =>
                  apiAccess.createWebhook(orgId, {
                    url: form.get("url"),
                    events: form.getAll("events"),
                  }),
                ).then((res) => {
                  if (!res) return;
                  setData(res);
                  setSecret({
                    title: "Chave para conferir a assinatura",
                    label: "Chave de assinatura",
                    value: res.secret,
                  });
                });
              }}
            >
              <FormField id="w-url" label="Endereço do seu sistema">
                <Input id="w-url" name="url" type="url" placeholder="https://" required />
              </FormField>
              <fieldset className="vj-stack vj-plain">
                <legend>Avisar quando</legend>
                <Choices name="events" options={API_EVENTS} />
              </fieldset>
              <div>
                <Button type="submit" loading={busy === "aviso"}>
                  Criar aviso
                </Button>
              </div>
            </form>
          </details>
        ) : null}
      </section>
      <p>
        <a href="/developers">Como usar a API, com exemplos</a>
      </p>
    </div>
  );
}
