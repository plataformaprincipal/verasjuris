/** Texto simples das políticas: "## " vira título e "- " vira item. */
export function PolicyText({ body }: { body: string }) {
  const blocks = body.split(/\n{2,}|\n(?=## )|(?<=^## .*)\n/m).filter((block) => block.trim());
  return (
    <div className="vj-prose" translate="no">
      {blocks.map((block, index) => {
        const key = `${index}-${block.slice(0, 20)}`;
        if (block.startsWith("## ")) return <h2 key={key}>{block.slice(3).trim()}</h2>;
        const lines = block.split("\n");
        const items = lines.filter((line) => line.startsWith("- "));
        const text = lines.filter((line) => !line.startsWith("- ")).join(" ");
        return (
          <div key={key}>
            {text ? <p>{text}</p> : null}
            {items.length ? (
              <ul>
                {items.map((line) => (
                  <li key={line}>{line.slice(2)}</li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
