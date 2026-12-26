"use client";

import {
  Alert,
  Badge,
  Button,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { useCallback } from "react";
import { SectionTabs } from "../../../../components/ai-ui";
import { AUCTION_TABS } from "../../../../components/auction-ui";
import { usePage } from "../../../../components/business/use-page";
import { cents } from "../../../../components/market/quote-form";
import { filings } from "../../../../lib/filings";
import { dateTime } from "../../../../lib/integration-hub";
import { STATES } from "../../../../lib/market";
import { useOrgContext } from "../../../../lib/use-org-context";

const STATUS = {
  pending: ["Em conferência", "warning"],
  approved: ["Matrícula conferida", "success"],
  refused: ["Recusado. Confira os dados e envie de novo", "error"],
} as const;

export default function AuctioneerPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader
        title="Leiloeiro parceiro"
        description="Publique seus lotes no Shopping de leilões."
      />
      <SectionTabs
        label="Seções de leilões"
        items={AUCTION_TABS}
        current="/app/leiloes/leiloeiro"
      />
      {orgId ? <Panel orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

const Uf = ({ id, value }: { id: string; value?: string | undefined }) => (
  <Select id={id} name="state" required defaultValue={value ?? ""}>
    <option value="">Escolha</option>
    {STATES.map((uf) => (
      <option key={uf} value={uf}>
        {uf}
      </option>
    ))}
  </Select>
);

function Panel({ orgId }: { orgId: string }) {
  const load = useCallback(() => filings.auctioneer(orgId), [orgId]);
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  if (!data) return pending;
  const { person } = data;
  const ready = person?.status === "approved";
  return (
    <>
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      <form
        className="vj-card vj-stack vj-form-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          const body = Object.fromEntries(new FormData(event.currentTarget));
          void run("save", () => filings.saveAuctioneer(orgId, body), "Cadastro salvo").then(
            (res) => res && setData(res),
          );
        }}
      >
        <h2 className="vj-card-title">Seu cadastro</h2>
        {person ? <Badge tone={STATUS[person.status][1]}>{STATUS[person.status][0]}</Badge> : null}
        <FormField id="l-name" label="Nome completo">
          <Input id="l-name" name="name" required minLength={5} defaultValue={person?.name} />
        </FormField>
        <FormField
          id="l-reg"
          label="Matrícula na Junta Comercial"
          hint="A equipe confere na Junta antes de liberar."
        >
          <Input id="l-reg" name="registration" required defaultValue={person?.registration} />
        </FormField>
        <FormField id="l-uf" label="Estado da matrícula">
          <Uf id="l-uf" value={person?.state} />
        </FormField>
        <FormField id="l-site" label="Site oficial dos leilões">
          <Input
            id="l-site"
            name="website"
            type="url"
            required
            placeholder="https://"
            defaultValue={person?.website}
          />
        </FormField>
        <div>
          <Button type="submit" loading={busy === "save"}>
            Salvar
          </Button>
        </div>
      </form>
      {data.subscribed ? null : (
        <Alert tone="info" title="Publicar lotes custa R$ 199,90 por mês">
          Mande o cadastro primeiro. Assine quando a matrícula for conferida.{" "}
          <a href="/app/assinatura">Ver assinatura</a>
        </Alert>
      )}
      {ready && data.subscribed ? (
        <form
          className="vj-card vj-stack vj-form-narrow"
          onSubmit={(event) => {
            event.preventDefault();
            const element = event.currentTarget;
            const form = new FormData(element);
            void run(
              "lot",
              () =>
                filings.addLot(orgId, {
                  title: form.get("title"),
                  description: form.get("description"),
                  state: form.get("state"),
                  city: form.get("city"),
                  valueCents: cents(form.get("value")) ?? null,
                  closesAt: `${form.get("closesAt")}:00-03:00`,
                  url: form.get("url"),
                }),
              "Lote publicado",
            ).then((res) => {
              if (!res) return;
              setData(res);
              element.reset();
            });
          }}
        >
          <h2 className="vj-card-title">Publicar lote</h2>
          <FormField id="t-title" label="Título">
            <Input id="t-title" name="title" required minLength={5} maxLength={200} />
          </FormField>
          <FormField id="t-text" label="Descrição">
            <Textarea
              id="t-text"
              name="description"
              rows={4}
              required
              minLength={20}
              maxLength={4000}
            />
          </FormField>
          <FormField id="t-uf" label="Estado">
            <Uf id="t-uf" />
          </FormField>
          <FormField id="t-city" label="Cidade">
            <Input id="t-city" name="city" required minLength={2} />
          </FormField>
          <FormField id="t-value" label="Lance inicial, em R$ (opcional)">
            <Input id="t-value" name="value" inputMode="decimal" />
          </FormField>
          <FormField id="t-date" label="Dia e hora do leilão" hint="Horário de Brasília.">
            <Input id="t-date" name="closesAt" type="datetime-local" required />
          </FormField>
          <FormField id="t-url" label="Link do edital">
            <Input id="t-url" name="url" type="url" required placeholder="https://" />
          </FormField>
          <div>
            <Button type="submit" loading={busy === "lot"}>
              Publicar
            </Button>
          </div>
        </form>
      ) : null}
      {data.lots.length ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Seus lotes</h2>
          <ul className="vj-rows">
            {data.lots.map((lot) => (
              <li key={lot.id}>
                <span>
                  {lot.title}, {dateTime(lot.closesAt)}
                </span>
                <Button
                  variant="ghost"
                  loading={busy === lot.id}
                  onClick={() =>
                    void run(lot.id, () => filings.removeLot(orgId, lot.id)).then(
                      (res) => res && setData(res),
                    )
                  }
                >
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
