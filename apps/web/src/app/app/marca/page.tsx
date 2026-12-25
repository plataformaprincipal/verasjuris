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
import { readableOnWhite } from "@verasjuris/validation";
import { useMemo, useState } from "react";
import { ContractFirst, DnsRecords } from "../../../components/business/copy";
import { usePage } from "../../../components/business/use-page";
import { corporate, type BrandSettings } from "../../../lib/business";
import { readBase64 } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

const DOMAIN: Record<string, { tone: string; text: string }> = {
  verification_pending: { tone: "warning", text: "Falta criar os registros no DNS" },
  failed: { tone: "error", text: "Os registros não foram encontrados" },
  verified: { tone: "info", text: "DNS certo. A equipe está ligando o endereço" },
  active: { tone: "success", text: "No ar" },
};

export default function BrandPage() {
  const org = useOrgContext();
  const load = useMemo(() => (org.orgId ? () => corporate.brand(org.orgId!) : null), [org.orgId]);
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  if (org.ready && !org.orgId) {
    return <EmptyState title="Escolha uma organização">A marca é da organização.</EmptyState>;
  }
  if (!data) return pending;
  const orgId = org.orgId!;
  const status = data.domain ? DOMAIN[data.domain.status] : null;
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Marca própria" }]} />
      <PageHeader
        title="Marca própria"
        description="O nome, a cor, a logo e o endereço da sua empresa no sistema e nos e-mails."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {!data.allowed ? (
        <ContractFirst sku="WL_SETUP">
          A marca própria é contratada por proposta: uma implantação e uma mensalidade.
        </ContractFirst>
      ) : (
        <>
          {!data.monthly ? (
            <Alert tone="info" title="Prepare a marca agora">
              Ela vai ao ar para a equipe quando a mensalidade estiver ativa.{" "}
              <a href="/app/assinatura?plano=WL_MONTHLY">Pedir proposta da mensalidade</a>
            </Alert>
          ) : null}
          <BrandForm
            key={data.domain?.name ?? ""}
            data={data}
            busy={busy === "salvar"}
            onSave={(body) =>
              void run("salvar", () => corporate.saveBrand(orgId, body), "Marca salva.").then(
                (res) => res && setData(res),
              )
            }
          />
          {data.domain ? (
            <section className="vj-card vj-stack" aria-labelledby="endereco">
              <h2 id="endereco" className="vj-card-title">
                Endereço: {data.domain.name}
              </h2>
              {status ? (
                <p>
                  <span className={`vj-state vj-state-${status.tone}`}>{status.text}</span>
                </p>
              ) : null}
              {data.domain.status === "active" ? null : (
                <>
                  <p>Peça a quem cuida do domínio para criar estes registros:</p>
                  <DnsRecords records={data.domain.records} />
                  <div>
                    <Button
                      variant="secondary"
                      loading={busy === "dns"}
                      onClick={() =>
                        void run("dns", () => corporate.checkBrand(orgId)).then(
                          (res) => res && setData(res),
                        )
                      }
                    >
                      Conferir agora
                    </Button>
                  </div>
                  <p className="vj-hint">
                    O DNS pode levar algumas horas. Conferimos sozinhos a cada cinco minutos.
                  </p>
                </>
              )}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function BrandForm({
  data,
  busy,
  onSave,
}: {
  data: BrandSettings;
  busy: boolean;
  onSave: (body: unknown) => void;
}) {
  const [name, setName] = useState(data.name);
  const [color, setColor] = useState(data.color);
  const [logo, setLogo] = useState(data.logo);
  const [problem, setProblem] = useState<string | null>(null);
  const readable = /^#[0-9a-f]{6}$/i.test(color) && readableOnWhite(color);
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onSave({
          name,
          color,
          supportEmail: String(form.get("supportEmail")),
          domain: String(form.get("domain")).trim().toLowerCase(),
          ...(logo === data.logo ? {} : { logo: logo ?? "" }),
        });
      }}
    >
      <div className="vj-stack vj-form-narrow">
        <FormField id="b-nome" label="Nome">
          <Input
            id="b-nome"
            required
            minLength={2}
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
        <FormField
          id="b-cor"
          label="Cor principal"
          error={
            readable
              ? undefined
              : "Escolha uma cor mais escura. O texto branco precisa ser legível."
          }
        >
          <Input
            id="b-cor"
            type="color"
            className="vj-color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
        </FormField>
        <div className="vj-stack">
          <span>Logo</span>
          <div className="vj-form-actions">
            <label className="vj-button vj-button-secondary vj-upload">
              {logo ? "Trocar logo" : "Enviar logo"}
              <input
                className="vj-visually-hidden"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  if (file.size > 200 * 1024) {
                    setProblem("A logo precisa ter até 200 KB.");
                    return;
                  }
                  setProblem(null);
                  setLogo(`data:${file.type};base64,${await readBase64(file)}`);
                }}
              />
            </label>
            {logo ? (
              <Button type="button" variant="ghost" onClick={() => setLogo(null)}>
                Tirar logo
              </Button>
            ) : null}
          </div>
          <p className="vj-hint">PNG com fundo transparente, na horizontal, até 200 KB.</p>
          {problem ? <Alert tone="error" title={problem} /> : null}
        </div>
      </div>
      <figure
        className="vj-brand-preview"
        style={{ "--marca": readable ? color : undefined } as never}
      >
        <figcaption className="vj-meta">Como fica</figcaption>
        <div>
          {logo ? (
            <span className="vj-logo-plate">
              {/* biome-ignore lint/performance/noImgElement: prévia local, em data URI. */}
              <img src={logo} alt={name} />
            </span>
          ) : (
            <strong>{name || "Nome da empresa"}</strong>
          )}
        </div>
        <span className="vj-brand-preview-button" aria-hidden="true">
          Entrar
        </span>
      </figure>
      <div className="vj-stack vj-form-narrow">
        <FormField id="b-mail" label="E-mail de ajuda (se quiser)">
          <Input
            id="b-mail"
            name="supportEmail"
            type="email"
            defaultValue={data.supportEmail}
            placeholder="ajuda@empresa.com.br"
          />
        </FormField>
        <FormField
          id="b-dom"
          label="Endereço próprio (se quiser)"
          hint="Use um endereço novo, só para o sistema."
        >
          <Input
            id="b-dom"
            name="domain"
            inputMode="url"
            autoCapitalize="none"
            defaultValue={data.domain?.name ?? ""}
            placeholder="painel.empresa.com.br"
          />
        </FormField>
        <div>
          <Button type="submit" loading={busy} disabled={!readable}>
            Salvar marca
          </Button>
        </div>
      </div>
    </form>
  );
}
