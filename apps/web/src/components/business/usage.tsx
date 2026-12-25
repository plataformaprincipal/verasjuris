import type { UsageReport } from "../../lib/business";

export function Usage({ report }: { report: UsageReport }) {
  return (
    <div className="vj-stack">
      <p>Últimos {report.days} dias.</p>
      <ul className="vj-rows">
        {Object.entries(report.created).map(([key, value]) => (
          <li key={key}>
            <span>{key.charAt(0).toUpperCase() + key.slice(1)} criados</span>
            <strong>{value.toLocaleString("pt-BR")}</strong>
          </li>
        ))}
        <li>
          <span>Perguntas à IA</span>
          <strong>
            {report.ai.calls.toLocaleString("pt-BR")}, de {report.ai.people} pessoas
          </strong>
        </li>
        {report.limits
          .filter((item) => item.limit !== null)
          .map((item) => (
            <li key={item.key}>
              <span>Uso de {item.label}</span>
              <strong>
                {item.used.toLocaleString("pt-BR")} de {item.limit!.toLocaleString("pt-BR")}
              </strong>
            </li>
          ))}
      </ul>
    </div>
  );
}
