import { Fragment, type ReactNode } from "react";
import { Figure } from "../practice/figures";

/** Mostra a resposta da IA como elementos React: nenhum HTML vindo do texto chega à página. */
const INLINE =
  /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)\]]+|\*[^*\s][^*]*\*)/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const key = `${i}-${part.slice(0, 8)}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    const href = link?.[2] ?? (/^https?:\/\//.test(part) ? part.replace(/[.,;:]+$/, "") : null);
    if (href) {
      return (
        <a key={key} href={href} target="_blank" rel="noreferrer nofollow">
          {link?.[1] ?? href}
        </a>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const key = `b${i}`;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (line.startsWith("```")) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.startsWith("```")) code.push(lines[i++]!);
      i += 1;
      const kind = line.slice(3).trim();
      if (["grafico", "mapa", "grafo"].includes(kind)) {
        blocks.push(<Figure key={key} kind={kind} source={code.join("\n")} />);
        continue;
      }
      blocks.push(
        <pre key={key}>
          <code>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const Tag = heading[1]!.length <= 2 ? "h3" : "h4";
      blocks.push(<Tag key={key}>{inline(heading[2]!)}</Tag>);
      i += 1;
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">")) {
        quote.push(lines[i++]!.replace(/^>\s?/, ""));
      }
      blocks.push(<blockquote key={key}>{inline(quote.join(" "))}</blockquote>);
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push(<hr key={key} />);
      i += 1;
      continue;
    }
    if (line.includes("|") && /^\s*\|?[\s:|-]+-[\s:|-]*$/.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.includes("|")) rows.push(cells(lines[i++]!));
      blocks.push(
        <div key={key} className="vj-table-wrap">
          <table className="vj-table">
            <thead>
              <tr>
                {head.map((cell) => (
                  <th key={cell} scope="col">
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.join("|")}>
                  {row.map((cell, c) => (
                    <td key={`${head[c] ?? c}-${cell.slice(0, 12)}`}>{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const bullet = /^\s*([-*•]|\d+[.)])\s+/;
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const start = ordered ? Number.parseInt(line.trim(), 10) : undefined;
      const items: string[] = [];
      while (i < lines.length && lines[i]!.trim()) {
        if (bullet.test(lines[i]!)) items.push(lines[i]!.replace(bullet, ""));
        else items[items.length - 1] += ` ${lines[i]!.trim()}`;
        i += 1;
      }
      const children = items.map((item) => <li key={item.slice(0, 40)}>{inline(item)}</li>);
      blocks.push(
        ordered ? (
          <ol key={key} start={start}>
            {children}
          </ol>
        ) : (
          <ul key={key}>{children}</ul>
        ),
      );
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">"))
        quote.push(lines[i++]!.replace(/^>\s?/, ""));
      blocks.push(<blockquote key={key}>{inline(quote.join(" "))}</blockquote>);
      continue;
    }
    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !bullet.test(lines[i]!) &&
      !/^(#{1,6}\s|>|```)/.test(lines[i]!)
    ) {
      paragraph.push(lines[i++]!);
    }
    blocks.push(<p key={key}>{inline(paragraph.join("\n"))}</p>);
  }
  return <div className="vj-md">{blocks}</div>;
}
