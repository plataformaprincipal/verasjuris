"use client";

import { Alert, Badge, PageHeader } from "@verasjuris/ui";
import { RESTRICTED_SYSTEMS } from "@verasjuris/validation";
import { usePage } from "../../../../components/business/use-page";
import { money } from "../../../../lib/integration-hub";
import { strategic, type AdminStrategic } from "../../../../lib/strategic";

const reais = (value: number) => money(Math.round(value * 100));
const load = () => strategic.admin();

export default function AdminStrategicPage() {
  const { data, setData, error, notice, busy, run, pending } = usePage(load);
  if (!data) return pending;
  const save = async (key: string, field: "active" | "economy", value: boolean) => {
    const tools = data.tools.map((tool) => (tool.key === key ? { ...tool, [field]: value } : tool));
    const res = await run(
      key,
      () =>
        strategic.saveAdmin({
          off: tools.filter((tool) => !tool.active).map((tool) => tool.key),
          economy: tools.filter((tool) => tool.economy).map((tool) => tool.key),
        }),
      "Salvo.",
    );
    if (res) setData(res);
  };
  const failing = data.sources.filter((item) => !item.ok);
  return (
    <div className="vj-hub">
      <PageHeader
        title="Strategic Intelligence"
        description="Ferramentas, custo, margem e fontes dos últimos 30 dias."
        actions={
          <a className="vj-button vj-button-secondary" href="/admin/planos">
            Mudar preços
          </a>
        }
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      <dl className="vj-figures">
        <div>
          <dt>Análises prontas</dt>
          <dd>{data.tools.reduce((sum, tool) => sum + tool.runs, 0)}</dd>
        </div>
        <div>
          <dt>Custo de IA</dt>
          <dd>{reais(data.tools.reduce((sum, tool) => sum + tool.cost, data.reading))}</dd>
        </div>
        <div>
          <dt>Decisões na base</dt>
          <dd>{data.base.total.toLocaleString("pt-BR")}</dd>
        </div>
        <div>
          <dt>Fontes respondendo</dt>
          <dd>
            {data.sources.length - failing.length} de {data.sources.length}
          </dd>
        </div>
      </dl>
      <div className="vj-table-wrap">
        <table className="vj-table">
          <caption className="vj-sr-only">Ferramentas</caption>
          <thead>
            <tr>
              <th scope="col">Ferramenta</th>
              <th scope="col">Preço</th>
              <th scope="col">Análises</th>
              <th scope="col">Custo médio de IA</th>
              <th scope="col">Margem</th>
              <th scope="col">Modelo</th>
              <th scope="col">Situação</th>
            </tr>
          </thead>
          <tbody>
            {data.tools.map((tool) => (
              <Row key={tool.key} tool={tool} busy={busy === tool.key} save={save} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="vj-hint">
        A margem é o preço avulso menos o custo médio de IA. Taxa do Asaas e impostos não entram.
      </p>
      <section className="vj-card vj-stack">
        <h2 className="vj-card-title">Fontes públicas</h2>
        {data.sources.length ? (
          <ul className="vj-rows">
            {data.sources.map((item) => (
              <li key={item.key}>
                <div>
                  <strong>{item.key.replace("djen:", "Diário de Justiça: ")}</strong>
                  <p className="vj-meta">{item.detail}</p>
                </div>
                <Badge tone={item.ok ? "success" : "warning"}>
                  {item.ok ? "Conferida" : "Sem resposta"}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p>A primeira conferência roda em até 30 minutos.</p>
        )}
      </section>
      <section className="vj-card vj-stack">
        <h2 className="vj-card-title">Só com ordem judicial ou convênio</h2>
        <p>Não há ligação automática. A ferramenta escreve o pedido e lê o resultado importado.</p>
        <ul className="vj-rows">
          {RESTRICTED_SYSTEMS.map(([name, text]) => (
            <li key={name}>
              <strong>{name}</strong>
              <span className="vj-meta">{text}</span>
            </li>
          ))}
        </ul>
      </section>
      <p>
        <a href="/admin/seguranca">Ver os registros de pesquisa patrimonial na auditoria</a>
      </p>
    </div>
  );
}

function Row({
  tool,
  busy,
  save,
}: {
  tool: AdminStrategic["tools"][number];
  busy: boolean;
  save: (key: string, field: "active" | "economy", value: boolean) => void;
}) {
  const margin =
    tool.average !== null && tool.priceCents
      ? `${Math.round((1 - (tool.average * 100) / tool.priceCents) * 100)}%`
      : "Sem uso";
  return (
    <tr>
      <td data-label="Ferramenta">
        {tool.name}
        {tool.restricted ? <span className="vj-meta"> Só com OAB conferida</span> : null}
      </td>
      <td data-label="Preço">{tool.priceCents ? money(tool.priceCents) : "Sem preço"}</td>
      <td data-label="Análises">{tool.runs}</td>
      <td data-label="Custo médio de IA">
        {tool.average === null ? "Sem uso" : reais(tool.average)}
      </td>
      <td data-label="Margem">{margin}</td>
      <td data-label="Modelo">
        <label className="vj-check">
          <input
            type="checkbox"
            disabled={busy}
            checked={tool.economy}
            onChange={(e) => save(tool.key, "economy", e.target.checked)}
          />
          Econômico
        </label>
      </td>
      <td data-label="Situação">
        <label className="vj-check">
          <input
            type="checkbox"
            disabled={busy}
            checked={tool.active}
            onChange={(e) => save(tool.key, "active", e.target.checked)}
          />
          Ativa
        </label>
      </td>
    </tr>
  );
}
