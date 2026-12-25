"use client";

import { Alert, Button, FormField, Input, PageHeader, Select } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { CopyValue } from "../../../../components/business/copy";
import { usePage } from "../../../../components/business/use-page";
import { corporateAdmin } from "../../../../lib/business";
import { dateTime, isApiFailure } from "../../../../lib/integration-hub";
import { financeAdmin } from "../../../../lib/store";

const DOMAIN: Record<string, { tone: string; text: string }> = {
  verification_pending: { tone: "warning", text: "Cliente precisa criar o DNS" },
  failed: { tone: "error", text: "DNS não encontrado" },
  verified: { tone: "warning", text: "Falta você adicionar na Vercel" },
  active: { tone: "success", text: "No ar" },
};
const ENVIRONMENT = {
  pending: { tone: "neutral", text: "Ainda não conferido" },
  online: { tone: "success", text: "No ar" },
  offline: { tone: "error", text: "Fora do ar" },
} as const;

export default function AdminCompaniesPage() {
  const load = useCallback(() => corporateAdmin.brands(), []);
  const brands = usePage(load);
  const environments = usePage(corporateAdmin.environments);
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    // Só quem contratou o ambiente pode receber um.
    void financeAdmin.proposals().then((res) => {
      if (isApiFailure(res)) return;
      setClients(
        res.items
          .filter((item) => item.sku === "ENV_DEDICATED" && item.status === "accepted")
          .map((item) => ({ id: item.organizationId, name: item.organization })),
      );
    });
  }, []);
  if (!brands.data) return brands.pending;
  if (!environments.data) return environments.pending;
  return (
    <div className="vj-hub">
      <PageHeader
        title="Grandes clientes"
        description="Endereços de marca própria e ambientes dedicados."
      />
      {brands.error || environments.error ? (
        <Alert tone="error" title={(brands.error ?? environments.error)!} />
      ) : null}
      <section className="vj-card vj-stack" aria-labelledby="marcas">
        <h2 id="marcas" className="vj-card-title">
          Marca própria
        </h2>
        {brands.data.items.length === 0 ? <p>Nenhum cliente com marca própria.</p> : null}
        <ul className="vj-rows">
          {brands.data.items.map((item) => {
            const status = item.status ? DOMAIN[item.status] : null;
            return (
              <li key={item.organizationId}>
                <div>
                  <strong>
                    {item.organization}: {item.name}
                  </strong>
                  <p>{item.monthly ? "Mensalidade ativa" : "Sem mensalidade: fora do ar"}</p>
                  {status ? (
                    <p>
                      <span className={`vj-state vj-state-${status.tone}`}>{status.text}</span>
                    </p>
                  ) : null}
                  {item.domain && item.status === "verified" ? (
                    <>
                      <p>Na Vercel, abra o projeto do site, Settings, Domains, e adicione:</p>
                      <CopyValue label="Domínio" value={item.domain} />
                    </>
                  ) : null}
                </div>
                {item.domain && item.status !== "active" ? (
                  <Button
                    variant="secondary"
                    loading={brands.busy === item.organizationId}
                    onClick={() =>
                      void brands
                        .run(item.organizationId, () =>
                          corporateAdmin.checkBrand(item.organizationId),
                        )
                        .then((res) => res && brands.setData(res))
                    }
                  >
                    Conferir
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="vj-card vj-stack" aria-labelledby="ambientes">
        <h2 id="ambientes" className="vj-card-title">
          Ambientes dedicados
        </h2>
        <p>Conferimos cada um a cada cinco minutos e avisamos se cair.</p>
        <ul className="vj-rows">
          {environments.data.items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.organization}</strong>
                <p translate="no">{item.url}</p>
                <p>
                  <span className={`vj-state vj-state-${ENVIRONMENT[item.status].tone}`}>
                    {ENVIRONMENT[item.status].text}
                  </span>
                  {item.lastCheckAt ? `, conferido em ${dateTime(item.lastCheckAt)}` : ""}
                </p>
                {item.lastError ? <p className="vj-meta">{item.lastError}</p> : null}
              </div>
              <div className="vj-form-actions">
                <Button
                  variant="secondary"
                  loading={environments.busy === item.id}
                  onClick={() =>
                    void environments
                      .run(item.id, () => corporateAdmin.environment(item.id, "check"))
                      .then((res) => res && environments.setData(res))
                  }
                >
                  Conferir
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm("Parar de acompanhar? A instalação continua funcionando."))
                      void environments
                        .run(item.id, () => corporateAdmin.environment(item.id, "stop"))
                        .then((res) => res && environments.setData(res));
                  }}
                >
                  Parar de acompanhar
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {clients.length === 0 ? (
          <p>Nenhum cliente contratou um ambiente dedicado.</p>
        ) : (
          <form
            className="vj-stack vj-form-narrow"
            onSubmit={(event) => {
              event.preventDefault();
              const body = Object.fromEntries(new FormData(event.currentTarget));
              void environments
                .run("novo", () => corporateAdmin.addEnvironment(body), "Ambiente registrado.")
                .then((res) => res && environments.setData(res));
            }}
          >
            <FormField id="a-org" label="Cliente">
              <Select id="a-org" name="organizationId">
                {clients.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="a-url" label="Endereço da instalação">
              <Input id="a-url" name="url" type="url" placeholder="https://" required />
            </FormField>
            <FormField id="a-reg" label="Região (se quiser)">
              <Input id="a-reg" name="region" maxLength={80} placeholder="São Paulo" />
            </FormField>
            <div>
              <Button type="submit" loading={environments.busy === "novo"}>
                Registrar ambiente
              </Button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
