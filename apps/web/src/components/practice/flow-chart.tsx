import type { FlowStep } from "@verasjuris/validation";

const WIDTH = 220;
const HEIGHT = 76;
const GAP_X = 28;
const GAP_Y = 56;

/** Cada passo fica uma linha abaixo de quem leva a ele pela primeira vez. */
function place(steps: FlowStep[]) {
  const level = new Map<string, number>();
  const byId = new Map(steps.map((step) => [step.id, step]));
  const rows: FlowStep[][] = [];
  const visit = (start: FlowStep) => {
    let current = [start];
    for (let depth = 0; current.length; depth += 1) {
      const fresh = current.filter((step) => !level.has(step.id));
      for (const step of fresh) level.set(step.id, depth);
      if (fresh.length) rows[depth] = [...(rows[depth] ?? []), ...new Set(fresh)];
      current = fresh.flatMap((step) => step.next.flatMap((link) => byId.get(link.to) ?? []));
    }
  };
  const reached = new Set(steps.flatMap((step) => step.next.map((link) => link.to)));
  for (const step of steps) if (!reached.has(step.id)) visit(step);
  // Sobra só o que dá voltas sem começo.
  for (const step of steps) if (!level.has(step.id)) visit(step);
  const widest = Math.max(...rows.map((row) => row.length));
  const full = widest * WIDTH + (widest - 1) * GAP_X;
  const spots = new Map<string, { x: number; y: number }>();
  rows.forEach((row, y) => {
    const span = row.length * WIDTH + (row.length - 1) * GAP_X;
    for (const [x, step] of row.entries()) {
      spots.set(step.id, {
        x: (full - span) / 2 + x * (WIDTH + GAP_X),
        y: y * (HEIGHT + GAP_Y),
      });
    }
  });
  return { spots, width: full, height: rows.length * (HEIGHT + GAP_Y) - GAP_Y };
}

/** O SVG não quebra linha sozinho. */
function lines(text: string): string[] {
  const out = [""];
  for (const word of text.split(" ")) {
    const last = out.at(-1)!;
    if (`${last} ${word}`.trim().length <= 28) out[out.length - 1] = `${last} ${word}`.trim();
    else out.push(word);
  }
  return out.length <= 4 ? out : [...out.slice(0, 3), `${out[3]!.slice(0, 25)}…`];
}

export function FlowChart({ title, steps }: { title: string; steps: FlowStep[] }) {
  const { spots, width, height } = place(steps);
  return (
    <div className="vj-flow">
      <svg
        id="fluxograma"
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`-4 -4 ${width + 60} ${height + 8}`}
        width={width + 60}
        role="img"
        aria-label={`Fluxograma: ${title}. Os passos estão escritos na lista abaixo.`}
        fontFamily="system-ui, sans-serif"
        fontSize="13"
      >
        <defs>
          <marker
            id="seta"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0 0 10 5 0 10z" fill="currentColor" />
          </marker>
        </defs>
        {steps.flatMap((step) =>
          step.next.map((link) => {
            const from = spots.get(step.id)!;
            const to = spots.get(link.to)!;
            const x1 = from.x + WIDTH / 2;
            const x2 = to.x + WIDTH / 2;
            const y1 = from.y + HEIGHT;
            const down = to.y > from.y;
            // Volta para cima passa pela direita, sem cortar os outros passos.
            const path = down
              ? `M${x1} ${y1} C${x1} ${y1 + GAP_Y / 2} ${x2} ${to.y - GAP_Y / 2} ${x2} ${to.y}`
              : `M${from.x + WIDTH} ${from.y + HEIGHT / 2} H${width + 30} V${to.y + HEIGHT / 2} H${to.x + WIDTH}`;
            return (
              <g key={`${step.id}-${link.to}`}>
                <path
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  markerEnd="url(#seta)"
                />
                {link.label ? (
                  <text
                    x={down ? (x1 * 2 + x2) / 3 + (x2 < x1 ? -8 : 8) : from.x + WIDTH + 6}
                    textAnchor={down && x2 < x1 ? "end" : "start"}
                    y={down ? y1 + 18 : from.y + HEIGHT / 2 - 6}
                    fill="currentColor"
                    fontWeight="600"
                  >
                    {link.label}
                  </text>
                ) : null}
              </g>
            );
          }),
        )}
        {steps.map((step) => {
          const { x, y } = spots.get(step.id)!;
          const text = lines(step.text);
          return (
            <g key={step.id}>
              <rect
                x={x}
                y={y}
                width={WIDTH}
                height={HEIGHT}
                rx={step.kind === "start" || step.kind === "end" ? 38 : 8}
                fill="var(--vj-white, #fff)"
                stroke="currentColor"
                strokeWidth={step.kind === "decision" ? 3 : 1.5}
                strokeDasharray={step.kind === "decision" ? "7 4" : undefined}
              />
              <text x={x + WIDTH / 2} textAnchor="middle" fill="currentColor">
                {text.map((line, index) => (
                  <tspan
                    key={line}
                    x={x + WIDTH / 2}
                    y={y + HEIGHT / 2 + 5 + (index - (text.length - 1) / 2) * 16}
                  >
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
