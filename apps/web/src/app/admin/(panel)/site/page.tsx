"use client";

import {
  Alert,
  Button,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import type { SiteSettings } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { siteAdmin } from "../../../../lib/backoffice";
import { hubError, isApiFailure } from "../../../../lib/integration-hub";
import { COMPANY } from "../../../../lib/legal/company";

type Text = readonly [key: string, label: string, hint?: string, factory?: string];
const COMPANY_FIELDS: readonly Text[] = [
  ["legalName", "Razão social", undefined, COMPANY.legalName],
  ["cnpj", "CNPJ", undefined, COMPANY.cnpj],
  ["forum", "Cidade e estado", undefined, COMPANY.forum],
  ["supportEmail", "E-mail de atendimento", undefined, COMPANY.supportEmail],
  ["privacyEmail", "E-mail para pedidos da LGPD", undefined, COMPANY.privacyEmail],
  ["dpoName", "Encarregado de dados", "Aparece na página da LGPD."],
  ["phone", "Telefone", "Aparece em Contato."],
];
const SOCIAL_FIELDS: readonly Text[] = [
  ["instagram", "Instagram"],
  ["linkedin", "LinkedIn"],
  ["facebook", "Facebook"],
  ["youtube", "YouTube"],
  ["tiktok", "TikTok"],
];
const TRACKING_FIELDS: readonly Text[] = [
  ["ga4", "Google Analytics", "Começa com G-"],
  ["googleAds", "Google Ads", "Começa com AW-"],
  ["meta", "Pixel do Meta", "Só números"],
  ["tiktok", "Pixel do TikTok", "Letras e números"],
  ["linkedin", "LinkedIn", "Partner ID, só números"],
];

export default function AdminSitePage() {
  const [site, setSite] = useState<SiteSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void siteAdmin.get().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setSite(res.site);
    });
  }, []);
  if (!site) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando dados do site" />
    );
  }
  const set = (part: keyof SiteSettings, key: string, value: string) => {
    setSaved(false);
    setSite({ ...site, [part]: { ...site[part], [key]: value } });
  };
  const faq = site.home.faq;
  const setFaq = (next: typeof faq) => {
    setSaved(false);
    setSite({ ...site, home: { ...site.home, faq: next } });
  };
  const inputs = (part: "company" | "social" | "tracking", fields: readonly Text[]) =>
    fields.map(([key, label, hint, factory]) => (
      <FormField key={key} id={`${part}-${key}`} label={label} hint={hint}>
        <Input
          id={`${part}-${key}`}
          value={(site[part] as Record<string, string>)[key] ?? ""}
          placeholder={factory}
          autoCapitalize={part === "company" ? undefined : "none"}
          onChange={(event) => set(part, key, event.target.value)}
        />
      </FormField>
    ));
  return (
    <form
      className="vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        void siteAdmin.save(site).then((res) => {
          setBusy(false);
          if (isApiFailure(res)) setError(hubError(res));
          else {
            setSite(res.site);
            setSaved(true);
          }
        });
      }}
    >
      <PageHeader
        title="Site e empresa"
        description="O que você deixar vazio usa o texto padrão, que aparece em cinza. As mudanças entram no ar em cerca de um minuto."
      />
      <section className="vj-card vj-stack" aria-labelledby="empresa">
        <h2 id="empresa" className="vj-card-title">
          Dados da empresa
        </h2>
        <p>
          Aparecem em Sobre, Contato e LGPD. O texto dos termos é editado em{" "}
          <a href="/admin/politicas">Políticas e termos</a>.
        </p>
        <div className="vj-pair">{inputs("company", COMPANY_FIELDS)}</div>
      </section>
      <section className="vj-card vj-stack" aria-labelledby="inicial">
        <h2 id="inicial" className="vj-card-title">
          Página inicial
        </h2>
        <FormField id="home-title" label="Título">
          <Input
            id="home-title"
            maxLength={90}
            placeholder="Resolva a parte jurídica em um só lugar"
            value={site.home.title}
            onChange={(event) => set("home", "title", event.target.value)}
          />
        </FormField>
        <FormField id="home-lead" label="Frase de apoio">
          <Textarea
            id="home-lead"
            rows={3}
            maxLength={240}
            placeholder="Para advogados, escritórios, empresas e para quem precisa de um advogado. Teste agora, sem cadastro."
            value={site.home.lead}
            onChange={(event) => set("home", "lead", event.target.value)}
          />
        </FormField>
        <FormField id="home-button" label="Botão principal">
          <Input
            id="home-button"
            maxLength={40}
            placeholder="Criar conta grátis"
            value={site.home.button}
            onChange={(event) => set("home", "button", event.target.value)}
          />
        </FormField>
        <FormField id="home-notice" label="Aviso no topo" hint="Vazio, nada aparece.">
          <Input
            id="home-notice"
            maxLength={160}
            value={site.home.notice}
            onChange={(event) => set("home", "notice", event.target.value)}
          />
        </FormField>
        <FormField id="home-link" label="Link do aviso" hint="Por exemplo: /planos">
          <Input
            id="home-link"
            maxLength={300}
            autoCapitalize="none"
            value={site.home.noticeLink}
            onChange={(event) => set("home", "noticeLink", event.target.value)}
          />
        </FormField>
      </section>
      <section className="vj-card vj-stack" aria-labelledby="perguntas">
        <h2 id="perguntas" className="vj-card-title">
          Perguntas frequentes
        </h2>
        <p>Sem nenhuma pergunta aqui, o site mostra as perguntas padrão.</p>
        {faq.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a posição é a identidade da pergunta.
          <fieldset key={i} className="vj-plain-fieldset">
            <FormField id={`q-${i}`} label={`Pergunta ${i + 1}`}>
              <Input
                id={`q-${i}`}
                required
                minLength={3}
                maxLength={140}
                value={item.question}
                onChange={(event) =>
                  setFaq(
                    faq.map((row, at) =>
                      at === i ? { ...row, question: event.target.value } : row,
                    ),
                  )
                }
              />
            </FormField>
            <FormField id={`r-${i}`} label="Resposta">
              <Textarea
                id={`r-${i}`}
                rows={3}
                required
                minLength={3}
                maxLength={800}
                value={item.answer}
                onChange={(event) =>
                  setFaq(
                    faq.map((row, at) => (at === i ? { ...row, answer: event.target.value } : row)),
                  )
                }
              />
            </FormField>
            <div>
              <Button variant="ghost" onClick={() => setFaq(faq.filter((_, at) => at !== i))}>
                Tirar pergunta {i + 1}
              </Button>
            </div>
          </fieldset>
        ))}
        {faq.length < 20 ? (
          <div>
            <Button
              variant="secondary"
              onClick={() => setFaq([...faq, { question: "", answer: "" }])}
            >
              Adicionar pergunta
            </Button>
          </div>
        ) : null}
      </section>
      <section className="vj-card vj-stack" aria-labelledby="redes">
        <h2 id="redes" className="vj-card-title">
          Redes da empresa
        </h2>
        <p>Aparecem no rodapé. Cole o link completo.</p>
        <div className="vj-pair">{inputs("social", SOCIAL_FIELDS)}</div>
      </section>
      <section className="vj-card vj-stack" aria-labelledby="medicao">
        <h2 id="medicao" className="vj-card-title">
          Medição e anúncios
        </h2>
        <p>
          Os códigos só rodam nas páginas abertas do site e depois que a pessoa aceita. Ao ligar o
          primeiro, atualize a <a href="/admin/politicas">Política de Cookies</a>.
        </p>
        <div className="vj-pair">{inputs("tracking", TRACKING_FIELDS)}</div>
      </section>
      {error ? <Alert tone="error" title={error} /> : null}
      {saved ? (
        <Alert tone="success" title="Salvo. Aparece no site em cerca de um minuto." />
      ) : null}
      <div>
        <Button type="submit" loading={busy}>
          Salvar
        </Button>
      </div>
    </form>
  );
}
