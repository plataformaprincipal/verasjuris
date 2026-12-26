"use client";

import { ButtonLink } from "@verasjuris/ui";
import {
  Bot,
  Briefcase,
  Building2,
  FileText,
  Landmark,
  LifeBuoy,
  ListChecks,
  MessagesSquare,
  Scale,
  Store,
  Users,
} from "lucide-react";
import type { SiteSettings } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { isApiFailure } from "../lib/integration-hub";
import { store, type StoreProduct } from "../lib/store";
import { HomeTry } from "./home-try";
import { Needs } from "./market/needs";
import { PublicPageShell, PublicSection } from "./public-page-shell";
import { PlanGrid } from "./store/plan-grid";

const FEATURES = [
  {
    icon: Briefcase,
    title: "Casos e prazos",
    text: "Clientes, processos, agenda e tarefas no mesmo lugar.",
  },
  {
    icon: Landmark,
    title: "Tribunais e órgãos",
    text: "Intimações pela OAB e consultas em fontes oficiais.",
  },
  {
    icon: ListChecks,
    title: "Pedidos passo a passo",
    text: "INSS, Receita, cartórios e outros órgãos, com guia e documentos.",
  },
  {
    icon: Bot,
    title: "Juris One",
    text: "Lê arquivos, pesquisa, escreve documentos e prepara tarefas.",
  },
  {
    icon: FileText,
    title: "Documentos",
    text: "Modelos, contratos, versões e assinatura digital.",
  },
  {
    icon: Users,
    title: "Equipe e clientes",
    text: "Permissões por pessoa e área do cliente para acompanhar o caso.",
  },
  {
    icon: Store,
    title: "Marketplace",
    text: "Conte o que precisa e acompanhe até a entrega.",
  },
  {
    icon: MessagesSquare,
    title: "Conversas",
    text: "Mensagens ligadas ao caso, com histórico.",
  },
] as const;

const PATHS = [
  {
    icon: Scale,
    title: "Sou advogado",
    text: "Comece grátis e organize seus casos.",
    href: "/cadastro",
  },
  {
    icon: Building2,
    title: "Tenho um escritório",
    text: "Equipe, financeiro e processos.",
    href: "/planos",
  },
  {
    icon: LifeBuoy,
    title: "Preciso de ajuda jurídica",
    text: "Conte o que precisa e veja o caminho.",
    href: "/marketplace-juridico",
  },
] as const;

const FAQ = [
  [
    "Preciso pagar para começar?",
    "Não. O plano gratuito não pede cartão. Você só paga se escolher um plano maior.",
  ],
  [
    "A IA substitui o advogado?",
    "Não. Ela ajuda a entender, pesquisar e escrever. Decisões e peças precisam da revisão de um advogado.",
  ],
  [
    "Meus dados ficam protegidos?",
    "Cada conta vê apenas o que é seu. Credenciais e certificados são guardados com criptografia.",
  ],
  [
    "O VerasJuris é um escritório?",
    "Não. É uma plataforma. O serviço jurídico é prestado pelo profissional que você escolher.",
  ],
] as const;

const SHOWN = ["PRO_INDIVIDUAL", "PLAN_ESSENCIAL", "PLAN_PROFISSIONAL"];

export function HomeCommercial({ home }: { home?: SiteSettings["home"] }) {
  const faq = home?.faq.length
    ? home.faq.map((item) => [item.question, item.answer] as const)
    : FAQ;
  const [plans, setPlans] = useState<StoreProduct[]>([]);
  useEffect(() => {
    void store.catalog().then((res) => {
      if (isApiFailure(res)) return;
      const sellable = res.products.filter((item) => item.type === "plan" && item.monthlyCents);
      const chosen = sellable.filter((item) => SHOWN.some((sku) => item.sku.includes(sku)));
      setPlans((chosen.length >= 3 ? chosen : sellable).slice(0, 3));
    });
  }, []);

  return (
    <PublicPageShell wide className="vj-home">
      {home?.notice ? (
        <p className="vj-home-notice">
          {home.noticeLink ? <a href={home.noticeLink}>{home.notice}</a> : home.notice}
        </p>
      ) : null}
      <div className="vj-home-bento">
        <section className="vj-home-top">
          <h1 className="vj-display">{home?.title || "Resolva a parte jurídica em um só lugar"}</h1>
          <p className="vj-lead">
            {home?.lead ||
              "Para advogados, escritórios, empresas e para quem precisa de um advogado. Teste agora, sem cadastro."}
          </p>
          <div className="vj-form-actions">
            <ButtonLink href="/cadastro">{home?.button || "Criar conta grátis"}</ButtonLink>
            <ButtonLink href="/planos" variant="secondary">
              Ver planos
            </ButtonLink>
          </div>
        </section>
        <ul className="vj-home-paths">
          {PATHS.map(({ icon: Icon, title, text, href }) => (
            <li key={title} className="vj-tile">
              <a className="vj-tile-link" href={href}>
                <Icon size={24} aria-hidden="true" />
                <strong>{title}</strong>
                <span>{text}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>

      <PublicSection title="Teste agora">
        <HomeTry />
      </PublicSection>

      <PublicSection title="O que você encontra aqui">
        <ul className="vj-home-features">
          {FEATURES.map(({ icon: Icon, title, text }, index) => (
            <li key={title} className={index % 5 === 0 ? "vj-tile vj-tile-wide" : "vj-tile"}>
              <Icon size={22} aria-hidden="true" />
              <div>
                <strong>{title}</strong>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </PublicSection>

      <PublicSection title="O que você precisa resolver?">
        <Needs base="/app/marketplace?aba=ajuda&necessidade=" />
      </PublicSection>

      {plans.length ? (
        <PublicSection title="Planos">
          <PlanGrid
            products={plans}
            billing="monthly"
            action={() => (
              <ButtonLink href="/planos" variant="secondary">
                Ver detalhes
              </ButtonLink>
            )}
          />
        </PublicSection>
      ) : null}

      <PublicSection title="Perguntas frequentes">
        <div className="vj-stack">
          {faq.map(([question, answer]) => (
            <details key={question} className="vj-card">
              <summary>
                <strong>{question}</strong>
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </PublicSection>
    </PublicPageShell>
  );
}
