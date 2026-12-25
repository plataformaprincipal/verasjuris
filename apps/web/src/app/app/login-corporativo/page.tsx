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
import { useMemo, useState } from "react";
import {
  ContractFirst,
  CopyValue,
  DnsRecords,
  SecretOnce,
} from "../../../components/business/copy";
import { usePage } from "../../../components/business/use-page";
import { corporate } from "../../../lib/business";
import { dateTime } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

export default function CorporateLoginPage() {
  const org = useOrgContext();
  const load = useMemo(() => (org.orgId ? () => corporate.sso(org.orgId!) : null), [org.orgId]);
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  const [token, setToken] = useState<string | null>(null);
  if (org.ready && !org.orgId) {
    return <EmptyState title="Escolha uma organização">O login é da organização.</EmptyState>;
  }
  if (!data) return pending;
  const orgId = org.orgId!;
  const act = (key: string, action: () => ReturnType<typeof corporate.sso>, done?: string) =>
    void run(key, action, done).then((res) => res && setData(res));
  const verified = data.domains.some((item) => item.verified);
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Login corporativo" }]} />
      <PageHeader
        title="Login corporativo"
        description="A equipe entra com a conta da empresa: Microsoft, Google, Okta e outros."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      {!data.allowed ? (
        <ContractFirst sku="ENT_SSO_SCIM">
          O login corporativo é contratado por proposta, com ajuda na configuração.
        </ContractFirst>
      ) : (
        <>
          {token ? (
            <SecretOnce
              title="Chave de sincronização"
              label="Chave"
              value={token}
              onClose={() => setToken(null)}
            />
          ) : null}
          <section className="vj-card vj-stack" aria-labelledby="dominio">
            <h2 id="dominio" className="vj-card-title">
              1. Prove que o domínio é seu
            </h2>
            {data.domains.map((item) => (
              <div key={item.id} className="vj-stack">
                <p>
                  <strong translate="no">{item.domain}</strong>{" "}
                  <span className={`vj-state vj-state-${item.verified ? "success" : "warning"}`}>
                    {item.verified ? "Confirmado" : "Falta o registro no DNS"}
                  </span>
                </p>
                {item.verified ? null : <DnsRecords records={[item.record]} />}
                <div className="vj-form-actions">
                  {item.verified ? null : (
                    <Button
                      variant="secondary"
                      loading={busy === item.id}
                      onClick={() =>
                        act(
                          item.id,
                          () => corporate.verifyDomain(orgId, item.id),
                          "Domínio confirmado.",
                        )
                      }
                    >
                      Conferir agora
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Tirar ${item.domain}? Quem usa este e-mail volta a entrar com senha.`,
                        )
                      )
                        act(item.id, () => corporate.removeDomain(orgId, item.id));
                    }}
                  >
                    Tirar
                  </Button>
                </div>
              </div>
            ))}
            <form
              className="vj-stack vj-form-narrow"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                act("dominio", () =>
                  corporate.addDomain(orgId, String(new FormData(form).get("domain")).trim()),
                );
                form.reset();
              }}
            >
              <FormField id="l-dom" label="Domínio de e-mail da empresa">
                <Input
                  id="l-dom"
                  name="domain"
                  autoCapitalize="none"
                  placeholder="empresa.com.br"
                  required
                />
              </FormField>
              <div>
                <Button type="submit" variant="secondary" loading={busy === "dominio"}>
                  Adicionar domínio
                </Button>
              </div>
            </form>
          </section>

          <form
            className="vj-card vj-stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const text = (key: string) => String(form.get(key) ?? "").trim();
              act(
                "salvar",
                () =>
                  corporate.saveSso(orgId, {
                    issuer: text("issuer"),
                    clientId: text("clientId"),
                    clientSecret: text("clientSecret"),
                    enabled: form.has("enabled"),
                    autoProvision: form.has("autoProvision"),
                    required: form.has("required"),
                  }),
                "Login salvo. O provedor respondeu.",
              );
            }}
          >
            <h2 className="vj-card-title">2. Ligue o provedor da empresa</h2>
            <p>Crie um aplicativo OpenID Connect no provedor e use este endereço de retorno:</p>
            <CopyValue label="Endereço de retorno" value={data.redirectUri} />
            <div className="vj-stack vj-form-narrow">
              <FormField
                id="l-iss"
                label="Emissor (issuer)"
                hint="Google: https://accounts.google.com. Microsoft: https://login.microsoftonline.com/ID-DA-EMPRESA/v2.0"
              >
                <Input
                  id="l-iss"
                  name="issuer"
                  type="url"
                  required
                  autoCapitalize="none"
                  defaultValue={data.issuer}
                />
              </FormField>
              <FormField id="l-id" label="ID do aplicativo (client ID)">
                <Input
                  id="l-id"
                  name="clientId"
                  required
                  autoComplete="off"
                  defaultValue={data.clientId}
                />
              </FormField>
              <FormField
                id="l-seg"
                label="Segredo do aplicativo"
                hint={
                  data.hasSecret
                    ? "Guardado e criptografado. Deixe vazio para manter."
                    : "Fica criptografado. Não aparece de novo."
                }
              >
                <Input
                  id="l-seg"
                  name="clientSecret"
                  type="password"
                  autoComplete="off"
                  required={!data.hasSecret}
                />
              </FormField>
              <label className="vj-check">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={data.enabled}
                  disabled={!verified}
                />
                <span>Ligar o login da empresa{verified ? "" : " (confirme o domínio antes)"}</span>
              </label>
              <label className="vj-check">
                <input type="checkbox" name="autoProvision" defaultChecked={data.autoProvision} />
                <span>Criar a conta de quem entra pela primeira vez, como membro comum</span>
              </label>
              <label className="vj-check">
                <input
                  type="checkbox"
                  name="required"
                  defaultChecked={data.required}
                  disabled={!data.lastSuccessAt}
                />
                <span>
                  Exigir o login da empresa. O dono mantém a senha, por segurança.
                  {data.lastSuccessAt ? "" : " Entre uma vez por ele antes de exigir."}
                </span>
              </label>
              <div>
                <Button type="submit" loading={busy === "salvar"}>
                  Salvar e testar
                </Button>
              </div>
            </div>
          </form>

          <section className="vj-card vj-stack" aria-labelledby="scim">
            <h2 id="scim" className="vj-card-title">
              3. Criar e bloquear pessoas sozinho (SCIM)
            </h2>
            <p>
              Quem sai da empresa perde o acesso no mesmo momento. Cole no provedor o endereço e a
              chave.
            </p>
            <CopyValue label="Endereço SCIM" value={data.scim.url} />
            <p>
              <span className={`vj-state vj-state-${data.scim.active ? "success" : "neutral"}`}>
                {data.scim.active ? "Chave ativa" : "Sem chave"}
              </span>
              {data.scim.lastUsedAt ? `, usada em ${dateTime(data.scim.lastUsedAt)}` : ""}
            </p>
            <div className="vj-form-actions">
              <Button
                variant="secondary"
                loading={busy === "scim"}
                onClick={() => {
                  if (
                    data.scim.active &&
                    !window.confirm("Criar outra chave? A atual para de funcionar.")
                  )
                    return;
                  void run("scim", () => corporate.scimKey(orgId)).then((res) => {
                    if (!res) return;
                    setData(res);
                    setToken(res.token);
                  });
                }}
              >
                {data.scim.active ? "Trocar chave" : "Criar chave"}
              </Button>
              {data.scim.active ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm("Desligar a sincronização? Ninguém perde o acesso."))
                      act("scim", () => corporate.dropScimKey(orgId));
                  }}
                >
                  Desligar
                </Button>
              ) : null}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
