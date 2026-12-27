"use client";

import {
  Badge,
  ButtonLink,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { EXTERNAL_CASE_KEY } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { usePage } from "../../../components/business/use-page";
import { api } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";

type Item = {
  id: string;
  kind: keyof typeof KIND;
  title: string;
  status: string;
  news: string | null;
  at: string;
  href: string;
  by: keyof typeof BY;
  open: boolean;
};
const KIND = {
  processo: "Processo",
  extrajudicial: "Cartório ou órgão, com a equipe",
  orgao: "Pedido que você fez",
  contratado: "Serviço contratado",
  externo: "Caso de outro profissional",
  gemeo: "Gêmeo digital",
};
const BY = {
  automatico: "Atualiza sozinho",
  equipe: "Nossa equipe atualiza",
  voce: "Você atualiza",
  profissional: "O profissional atualiza",
};

export default function TrackingPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader
        title="Acompanhamento"
        description="Tudo o que está em andamento, com a última novidade."
        actions={
          <>
            <ButtonLink href="/app/casos">Cadastrar processo</ButtonLink>
            <ButtonLink
              variant="secondary"
              href={`/app/extrajudicial/nova?servico=${EXTERNAL_CASE_KEY}`}
            >
              Caso com outro profissional
            </ButtonLink>
          </>
        }
      />
      {orgId ? <Board orgId={orgId} /> : <LoadingState label="Carregando" />}
      <p className="vj-hint">
        Tudo que você contrata aqui entra sozinho, sem custo. O acompanhamento de caso feito com
        outro profissional é pago e dura 90 dias. Processo público é lido no CNJ uma vez por dia.
      </p>
    </div>
  );
}

function Board({ orgId }: { orgId: string }) {
  const load = useCallback(
    () => api<{ items: Item[] }>(`/organizations/${orgId}/tracking`),
    [orgId],
  );
  const { data, pending } = usePage(load);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [state, setState] = useState("abertos");
  if (!data) return pending;
  const text = q.trim().toLowerCase();
  const items = data.items.filter(
    (item) =>
      (!kind || item.kind === kind) &&
      (state === "todos" || item.open === (state === "abertos")) &&
      (!text || `${item.title} ${item.status} ${item.news ?? ""}`.toLowerCase().includes(text)),
  );
  return (
    <>
      <div className="vj-filters">
        <label htmlFor="t-q">
          Procurar
          <Input id="t-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label htmlFor="t-kind">
          Tipo
          <Select id="t-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(KIND).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        <label htmlFor="t-state">
          Situação
          <Select id="t-state" value={state} onChange={(e) => setState(e.target.value)}>
            <option value="abertos">Em andamento</option>
            <option value="encerrados">Encerrados</option>
            <option value="todos">Todos</option>
          </Select>
        </label>
      </div>
      {items.length ? (
        <ul className="vj-rows vj-card">
          {items.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              <div>
                <a href={item.href}>
                  <strong>{item.title}</strong>
                </a>
                {item.news ? <p>{item.news}</p> : null}
                <p className="vj-meta">
                  {KIND[item.kind]}. {BY[item.by]}. Última novidade em{" "}
                  {new Date(item.at).toLocaleDateString("pt-BR")}.
                </p>
              </div>
              <Badge tone={item.open ? "warning" : "neutral"}>{item.status}</Badge>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Nada com estes filtros">
          Cadastre um processo ou contrate um serviço para acompanhar por aqui.
        </EmptyState>
      )}
    </>
  );
}
