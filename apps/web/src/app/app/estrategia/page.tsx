"use client";

import { Alert, Badge, ButtonLink, LoadingState, PageHeader } from "@verasjuris/ui";
import { STRATEGIC_PLANS, STRATEGIC_TOOLS, toolSku } from "@verasjuris/validation";
import { Lock } from "lucide-react";
import { useCallback } from "react";
import { usePage } from "../../../components/business/use-page";
import { BuyHere } from "../../../components/practice/shared";
import { money } from "../../../lib/integration-hub";
import { STATUS, strategic, TOOL_GROUPS, toolName } from "../../../lib/strategic";
import { useOrgContext } from "../../../lib/use-org-context";

export default function StrategicPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader
        title="Strategic Intelligence"
        description={`${STRATEGIC_TOOLS.length} ferramentas para achar direitos, testar a tese e recuperar valores.`}
        actions={
          <>
            <ButtonLink href="/app/estrategia/central" variant="secondary">
              Central de números
            </ButtonLink>
            <ButtonLink href="/app/estrategia/oportunidades" variant="secondary">
              Oportunidades
            </ButtonLink>
          </>
        }
      />
      {orgId ? <Desk orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Desk({ orgId }: { orgId: string }) {
  const load = useCallback(() => strategic.desk(orgId), [orgId]);
  const { data, setData, pending } = usePage(load);
  if (!data) return pending;
  const { plan, opportunities: found } = data;
  return (
    <>
      <dl className="vj-figures">
        <div>
          <dt>{plan ? "Análises do plano neste mês" : "Análises feitas"}</dt>
          <dd>
            {plan
              ? `${plan.used} de ${plan.limit}`
              : data.items.filter((item) => item.status === "ready").length}
          </dd>
        </div>
        <div>
          <dt>Valor potencial encontrado</dt>
          <dd>{money(found.potential)}</dd>
        </div>
        <div>
          <dt>Já recebido</dt>
          <dd>{money(found.received)}</dd>
        </div>
      </dl>
      {data.items.length ? (
        <section className="vj-stack" aria-labelledby="recentes">
          <h2 id="recentes" className="vj-section-title">
            Suas análises
          </h2>
          <ul className="vj-rows vj-card">
            {data.items.slice(0, 8).map((item) => {
              const [text, tone] = STATUS[item.status] ?? [item.status, "neutral" as const];
              return (
                <li key={item.id}>
                  <div>
                    <a href={`/app/estrategia/${item.id}`}>{item.title}</a>
                    <p className="vj-meta">
                      {toolName(item.mode)}, {new Date(item.createdAt).toLocaleDateString("pt-BR")}
                    </p>
                  </div>
                  <Badge tone={tone}>{text}</Badge>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {TOOL_GROUPS.map(([title, tools]) => (
        <section key={title} className="vj-stack" aria-label={title}>
          <h2 className="vj-section-title">{title}</h2>
          <ul className="vj-bento vj-bento-tight">
            {tools.map((tool) => {
              const off = data.off.includes(tool.key);
              const price = data.prices[toolSku(tool.key)];
              return (
                <li key={tool.key} className="vj-tile">
                  <a
                    className="vj-tile-link"
                    href={off ? undefined : `/app/estrategia/nova/${tool.key}`}
                    aria-disabled={off || undefined}
                  >
                    {tool.brand ? <span className="vj-meta">{tool.brand}</span> : null}
                    <strong>{tool.name}</strong>
                    <span>{tool.text}</span>
                    <span className="vj-meta vj-tile-foot">
                      {off
                        ? "Pausada"
                        : plan
                          ? "No seu plano"
                          : price
                            ? `${money(price)}${tool.key === "twin" ? " por mês" : ""}`
                            : "Em breve"}
                      {tool.restricted && !data.professional ? (
                        <>
                          <Lock size={14} aria-hidden="true" /> Só com OAB conferida
                        </>
                      ) : null}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {plan ? null : (
        <section className="vj-stack" aria-labelledby="planos">
          <h2 id="planos" className="vj-section-title">
            Use todas em uma mensalidade
          </h2>
          <BuyHere
            orgId={orgId}
            skus={STRATEGIC_PLANS.map(([sku]) => sku)}
            onPaid={() => void load().then((res) => "items" in res && setData(res))}
          />
        </section>
      )}
      <Alert tone="info" title="Apoio à decisão">
        Os resultados partem dos seus documentos e de fontes públicas. O advogado confere antes de
        usar. Não há promessa de resultado.{" "}
        <a href="/politicas/inteligencia-estrategica">Como tratamos os dados</a>
      </Alert>
    </>
  );
}
