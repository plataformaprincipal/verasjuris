import { Breadcrumb, PageHeader } from "@verasjuris/ui";
import { API_EVENTS, API_SCOPES } from "@verasjuris/validation";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "API para desenvolvedores",
  description: "Como ler os dados da sua organização e receber avisos automáticos.",
};

const EXAMPLE = `curl "https://www.verasjuris.com/api/v1/public/clients?limit=50" \\
  -H "Authorization: Bearer SUA_CHAVE"`;
const VERIFY = `import { createHmac, timingSafeEqual } from "node:crypto";

// body: o texto exato recebido, antes de qualquer conversão
export function confere(body, header, chave) {
  const [, t, v1] = header.match(/^t=(\\d+),v1=(\\w+)$/) ?? [];
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const esperado = createHmac("sha256", chave).update(\`\${t}.\${body}\`).digest("hex");
  return v1.length === esperado.length
    && timingSafeEqual(Buffer.from(v1), Buffer.from(esperado));
}`;
const ERRORS = [
  ["401", "Chave ausente, errada ou apagada"],
  ["402", "Sem plano de API ou cota do mês esgotada"],
  ["403", "A chave não tem esta permissão"],
  ["429", "Muitas consultas por minuto. Espere e tente de novo"],
] as const;

export default function DevelopersPage() {
  return (
    <main className="vj-page" id="conteudo">
      <div className="vj-hub">
        <Breadcrumb items={[{ label: "Início", href: "/" }, { label: "Desenvolvedores" }]} />
        <PageHeader
          title="API"
          description="Leia os dados da sua organização e receba avisos quando algo mudar."
        />
        <section className="vj-card vj-stack" aria-labelledby="comecar">
          <h2 id="comecar" className="vj-card-title">
            Primeira consulta
          </h2>
          <p>
            <a href="/planos#api">Contrate um plano de API</a>, crie uma chave em{" "}
            <a href="/app/api">Painel, API</a> e envie em cada consulta:
          </p>
          <pre className="vj-pre">
            <code>{EXAMPLE}</code>
          </pre>
          <p>A API só lê. A chave fica no seu servidor, nunca no navegador nem no aplicativo.</p>
        </section>
        <section className="vj-card vj-stack" aria-labelledby="dados">
          <h2 id="dados" className="vj-card-title">
            O que dá para ler
          </h2>
          <ul className="vj-rows">
            {Object.entries(API_SCOPES).map(([scope, label]) => (
              <li key={scope}>
                <span>{label}</span>
                <code translate="no">/{scope.split(".")[0]}</code>
              </li>
            ))}
            <li>
              <span>Quanto da cota já foi usado</span>
              <code translate="no">/usage</code>
            </li>
          </ul>
          <p>
            Processos em segredo de justiça e documentos sigilosos nunca aparecem. Para o próximo
            grupo de itens, envie <code>cursor</code> com o valor de <code>nextCursor</code>. Para
            buscar só o que mudou, envie <code>updatedSince</code>.
          </p>
          <p>
            <a href="/api/v1/public/openapi.json">Manual completo em OpenAPI</a>
          </p>
        </section>
        <section className="vj-card vj-stack" aria-labelledby="avisos">
          <h2 id="avisos" className="vj-card-title">
            Avisos automáticos
          </h2>
          <p>
            Na API Profissional, chamamos o seu endereço quando algo muda. O aviso traz só o tipo e
            o código do item. Responda com HTTP 200 em até 10 segundos. Se falhar, tentamos mais
            cinco vezes, por até 14 horas.
          </p>
          <ul className="vj-rows">
            {Object.entries(API_EVENTS).map(([event, label]) => (
              <li key={event}>
                <span>{label}</span>
                <code translate="no">{event}</code>
              </li>
            ))}
          </ul>
          <p>
            Confira a assinatura do cabeçalho <code>x-verasjuris-signature</code> antes de usar:
          </p>
          <pre className="vj-pre">
            <code>{VERIFY}</code>
          </pre>
        </section>
        <section className="vj-card vj-stack" aria-labelledby="erros">
          <h2 id="erros" className="vj-card-title">
            Erros
          </h2>
          <ul className="vj-rows">
            {ERRORS.map(([code, text]) => (
              <li key={code}>
                <code>{code}</code>
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
