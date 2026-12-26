"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { upfrontCents } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { usePage } from "../../../../components/business/use-page";
import { cents } from "../../../../components/market/quote-form";
import { filings, priceText } from "../../../../lib/filings";
import { money } from "../../../../lib/integration-hub";
import { useOrgContext } from "../../../../lib/use-org-context";

export default function NewFilingPage() {
  const { orgId } = useOrgContext();
  return orgId ? <NewFiling orgId={orgId} /> : <LoadingState label="Carregando" />;
}

function NewFiling({ orgId }: { orgId: string }) {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const storyId = params.get("relato") ?? undefined;
  const { data, pending, error, busy, run } = usePage(useCallback(() => filings.catalog(), []));
  const [value, setValue] = useState("");
  const [urgent, setUrgent] = useState(false);
  if (!data) return pending;
  const service = data.items.find((item) => item.key === params.get("servico"));
  const property = service?.shareBase === "property";
  const base = property ? (cents(value) ?? null) : null;
  const price = service
    ? upfrontCents(service, base, urgent && service.fixedCents !== 0 ? data.urgentBps : 0)
    : null;
  const quoted = service && service.fixedCents === null && !property;
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Extrajudicial", href: "/app/extrajudicial" },
          { label: service?.name ?? "Pedir orçamento" },
        ]}
      />
      <PageHeader
        title={service?.name ?? "Pedir orçamento"}
        description={
          service ? priceText(service) : "Conte o que precisa. O preço chega antes de cobrar."
        }
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {service?.freeOfficial ? (
        <Alert tone="info" title="Você pode fazer isso de graça">
          Este pedido não custa nada no canal oficial. Aqui você paga pela equipe que prepara, entra
          com o pedido e acompanha.
        </Alert>
      ) : null}
      {service?.professional === "advogado" ? (
        <Alert tone="info" title="Precisa de advogado">
          A lei exige advogado neste ato. O preço abaixo é da condução pela equipe. O advogado faz
          contrato próprio com você e recebe direto de você.
        </Alert>
      ) : null}
      {service?.professional === "tecnico" || service?.professional === "contador" ? (
        <p className="vj-hint">
          Um {service.professional === "contador" ? "contador" : "técnico habilitado"} assina este
          serviço.
        </p>
      ) : null}
      <form
        className="vj-card vj-stack vj-form-narrow"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const title = String(form.get("title") ?? "").trim();
          const res = await run("create", () =>
            filings.create(orgId, {
              ...(service ? { serviceKey: service.key } : title ? { title } : {}),
              description: String(form.get("description") ?? ""),
              ...(base ? { baseCents: base } : {}),
              urgent,
              ...(storyId ? { storyId } : {}),
            }),
          );
          if (res) window.location.assign(`/app/extrajudicial/${res.id}`);
        }}
      >
        {service ? null : (
          <FormField id="n-title" label="Título">
            <Input
              id="n-title"
              name="title"
              required={!storyId}
              minLength={5}
              maxLength={120}
              placeholder="Ex.: corrigir número da casa"
            />
          </FormField>
        )}
        {property ? (
          <FormField
            id="n-value"
            label="Valor do imóvel, em R$"
            hint="Use o maior: o do contrato ou o que a prefeitura considera no imposto."
          >
            <Input
              id="n-value"
              inputMode="decimal"
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </FormField>
        ) : null}
        <FormField
          id="n-text"
          label={service ? "Quer contar algum detalhe? (opcional)" : "O que você precisa"}
          hint={storyId ? "O relato que você já escreveu vai junto." : undefined}
        >
          <Textarea
            id="n-text"
            name="description"
            rows={5}
            maxLength={6000}
            required={!service && !storyId}
            minLength={service || storyId ? undefined : 30}
            defaultValue={params.get("detalhe") ?? ""}
          />
        </FormField>
        {service && !quoted && service.fixedCents !== 0 ? (
          <label className="vj-check">
            <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
            <span>Urgente: passa na frente da fila, por mais {data.urgentBps / 100}%</span>
          </label>
        ) : null}
        {price !== null ? (
          <p className="vj-plan-price">
            {price === 0 ? (
              <strong>Você não paga nada para começar</strong>
            ) : (
              <>
                Para começar: <strong>{money(price)}</strong>
              </>
            )}
          </p>
        ) : null}
        {service ? (
          <p className="vj-hint">
            Prazo para dar entrada: até {service.dueDays} dias depois dos documentos. O tempo do
            cartório ou do órgão não depende da equipe. Taxas oficiais à parte.
          </p>
        ) : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy === "create"}>
            {service && !quoted ? "Continuar" : "Pedir orçamento"}
          </Button>
        </div>
        <p className="vj-hint">Nada é cobrado agora.</p>
      </form>
      {service?.documents.length ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Documentos que vamos pedir</h2>
          <ul>
            {service.documents.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
