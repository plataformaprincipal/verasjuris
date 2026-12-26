import type { Filing } from "../../lib/filings";
import { dateTime, formatDay } from "../../lib/integration-hub";

const EVENT: Record<string, string> = {
  created: "Pedido feito",
  quoted: "Orçamento enviado",
  accepted: "Condições aceitas",
  paid: "Pagamento confirmado",
  refunded: "Valor devolvido",
  file: "Documento enviado",
  sent: "Documentos enviados para conferência",
  note: "Mensagem",
  review: "Em conferência",
  filed: "Entrada feita",
  requirement: "Exigência",
  done: "Concluído",
  cancelled: "Cancelado",
  share_proposed: "Percentual enviado para conferência",
  share_accepted: "Percentual aceito",
  share_contested: "Percentual contestado",
  share_waived: "Percentual dispensado",
  share_paid: "Percentual pago",
  late: "Prazo interno vencido",
};

export function FilingHistory({
  filing,
  fileUrl,
  staff = false,
}: {
  filing: Filing;
  fileUrl: (documentId: string) => string;
  staff?: boolean;
}) {
  const events = filing.events.filter((item) => staff || item.kind !== "late").toReversed();
  return (
    <section className="vj-card vj-stack" aria-labelledby="historico">
      <h2 id="historico" className="vj-card-title">
        Histórico
      </h2>
      <ol className="vj-rows">
        {events.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{EVENT[item.kind] ?? "Atualização"}</strong>
              {item.note ? <p className="vj-prewrap">{item.note}</p> : null}
              {item.dueOn && item.kind === "requirement" ? (
                <p>Responda até {formatDay(item.dueOn)}.</p>
              ) : null}
              <p className="vj-hint">
                {[
                  { client: staff ? "Cliente" : "Você", staff: "Equipe", system: "" }[item.side],
                  dateTime(item.createdAt),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </div>
            {item.documentId ? <a href={fileUrl(item.documentId)}>Baixar arquivo</a> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
