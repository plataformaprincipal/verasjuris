import type { AssistantChart } from "../../lib/assistant-app";

const W = 640;
const H = 260;
const PAD = { left: 56, right: 12, top: 12, bottom: 40 };

/** Gráfico simples com a mesma informação em tabela, para leitor de tela e conferência. */
export function Chart({ chart }: { chart: AssistantChart }) {
  const values = chart.series.flatMap((item) => item.valores);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const y = (value: number) => PAD.top + ((max - value) / span) * innerH;
  const slot = innerW / chart.rotulos.length;
  const format = (value: number) =>
    `${value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}${chart.unidade ? ` ${chart.unidade}` : ""}`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((step) => min + span * step);
  const every = Math.ceil(chart.rotulos.length / 8);
  return (
    <figure className="vj-chart">
      <figcaption>{chart.titulo}</figcaption>
      {chart.series.length > 1 ? (
        <ul className="vj-chart-legend">
          {chart.series.map((item, s) => (
            <li key={item.nome}>
              <span className={`vj-chart-key vj-chart-c${s}`} aria-hidden="true" />
              {item.nome}
            </li>
          ))}
        </ul>
      ) : null}
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} />
            <text x={PAD.left - 6} y={y(tick) + 4} textAnchor="end">
              {tick.toLocaleString("pt-BR", { notation: "compact", maximumFractionDigits: 1 })}
            </text>
          </g>
        ))}
        {chart.rotulos.map((label, i) =>
          i % every === 0 ? (
            <text
              key={label}
              x={PAD.left + slot * (i + 0.5)}
              y={H - PAD.bottom + 18}
              textAnchor="middle"
            >
              {label.length > 14 ? `${label.slice(0, 13)}…` : label}
            </text>
          ) : null,
        )}
        {chart.series.map((item, s) =>
          chart.tipo === "linhas" ? (
            <polyline
              key={item.nome}
              className={`vj-chart-line vj-chart-c${s}`}
              points={item.valores
                .map((value, i) => `${PAD.left + slot * (i + 0.5)},${y(value)}`)
                .join(" ")}
            />
          ) : (
            item.valores.map((value, i) => {
              const width = (slot * 0.7) / chart.series.length;
              return (
                <rect
                  key={`${item.nome}-${chart.rotulos[i]}`}
                  className={`vj-chart-bar vj-chart-c${s}`}
                  x={PAD.left + slot * (i + 0.15) + width * s}
                  y={Math.min(y(value), y(0))}
                  width={Math.max(1, width - 2)}
                  height={Math.max(1, Math.abs(y(value) - y(0)))}
                >
                  <title>{`${chart.rotulos[i]}: ${format(value)}`}</title>
                </rect>
              );
            })
          ),
        )}
      </svg>
      <details>
        <summary>Ver em tabela</summary>
        <div className="vj-table-wrap">
          <table className="vj-table">
            <thead>
              <tr>
                <th scope="col">Item</th>
                {chart.series.map((item) => (
                  <th key={item.nome} scope="col">
                    {item.nome}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chart.rotulos.map((label, i) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {chart.series.map((item) => (
                    <td key={item.nome}>{format(item.valores[i] ?? 0)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
