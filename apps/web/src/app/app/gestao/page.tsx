"use client";

import { Alert, LoadingState, PageHeader } from "@verasjuris/ui";
import { PRACTICE_SKU } from "@verasjuris/validation";
import { useCallback } from "react";
import { usePage } from "../../../components/business/use-page";
import { BuyHere } from "../../../components/practice/shared";
import { isApiFailure } from "../../../lib/integration-hub";
import { practice } from "../../../lib/practice";
import { useOrgContext } from "../../../lib/use-org-context";

/** Reúne as telas que já existem. Nada aqui é uma segunda versão delas. */
const PARTS = [
  [
    "O dia",
    [
      ["/app/agenda", "Agenda", "Audiências, reuniões e compromissos"],
      ["/app/prazos", "Prazos", "Conta, avisa e conclui"],
      ["/app/tarefas", "Tarefas", "Quem faz o quê e até quando"],
      ["/app/intimacoes", "Intimações", "Buscadas pela OAB no Diário de Justiça"],
    ],
  ],
  [
    "Os casos",
    [
      ["/app/casos", "Casos e processos", "Andamentos, documentos e dossiê"],
      ["/app/crm", "Clientes", "Contatos, atendimentos e funil"],
      ["/app/documentos", "Arquivos", "Versões, busca e permissões"],
      ["/app/gestao/fluxogramas", "Fluxogramas", "O caminho do caso em um desenho"],
    ],
  ],
  [
    "As peças",
    [
      ["/app/documentos-juridicos/minutas/nova", "Escrever peça", "Mais de 570 peças"],
      ["/app/documentos-juridicos/templates", "Modelos", "Os textos do escritório"],
      ["/app/entendimentos", "Radar de jurisprudência", "Decisões novas no seu assunto"],
      ["/app/pesquisa", "Pesquisa jurídica", "Leis, súmulas e precedentes"],
    ],
  ],
  [
    "O escritório",
    [
      ["/app/financeiro", "Financeiro", "Honorários, contas e caixa"],
      ["/app/horas", "Horas", "Tempo por caso"],
      ["/app/participantes", "Equipe", "Convites e permissões"],
      ["/app/auditoria", "Histórico", "Quem fez cada mudança"],
    ],
  ],
  [
    "À parte",
    [
      ["/app/estrategia", "Strategic Intelligence", "Direitos, provas, recursos e patrimônio"],
      ["/app/jurimetria", "Jurimetria", "Como decide quem vai julgar o caso"],
      ["/app/fixador", "Fixador de casos", "Sugestões durante o encontro"],
    ],
  ],
] as const;

export default function PracticePage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader title="GestaoJuris" description="O escritório inteiro em um lugar." />
      {orgId ? <Plan orgId={orgId} /> : <LoadingState label="Carregando" />}
      {PARTS.map(([title, items]) => (
        <section key={title} className="vj-stack" aria-label={title}>
          <h2 className="vj-section-title">{title}</h2>
          <ul className="vj-bento vj-bento-tight">
            {items.map(([href, label, text]) => (
              <li key={href} className="vj-tile">
                <a href={href}>
                  <strong>{label}</strong>
                </a>
                <p className="vj-meta">{text}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Plan({ orgId }: { orgId: string }) {
  const load = useCallback(() => practice.panel(orgId), [orgId]);
  const { data, setData, pending } = usePage(load);
  if (!data) return pending;
  if (data.open) return <Alert tone="success" title="Sua assinatura está ativa" />;
  return (
    <BuyHere
      orgId={orgId}
      skus={[PRACTICE_SKU]}
      onPaid={() => void load().then((res) => !isApiFailure(res) && setData(res))}
    />
  );
}
