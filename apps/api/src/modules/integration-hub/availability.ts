import { hubExecutions, type AppDatabase } from "@verasjuris/database";
import { sql } from "drizzle-orm";

export type Availability = { down: boolean; lastWorkedAt: string | null };

const UP: Availability = { down: false, lastWorkedAt: null };

/**
 * Situação de cada fonte, medida só por chamadas reais dos últimos 60 dias. Fica fora do ar
 * quando a última resposta foi queda da própria fonte (rede, demora ou erro 5xx), e não uma
 * recusa ao que a pessoa pediu. Não revela quem fez a chamada.
 */
export async function loadAvailability(db: AppDatabase) {
  const outage = sql`(${hubExecutions.status} in ('failed', 'uncertain') and (${hubExecutions.errorCode} in ('NETWORK', 'TIMEOUT', 'EMPTY_SAMPLE') or ${hubExecutions.httpStatus} >= 500))`;
  const worked = sql`${hubExecutions.status} = 'succeeded'`;
  const utc = (value: ReturnType<typeof sql>) =>
    sql<string | null>`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  const rows = await db
    .select({
      connectorId: hubExecutions.connectorId,
      lastWorkedAt: utc(sql`max(${hubExecutions.startedAt}) filter (where ${worked})`),
      lastOutageAt: utc(sql`max(${hubExecutions.startedAt}) filter (where ${outage})`),
    })
    .from(hubExecutions)
    .where(sql`${hubExecutions.startedAt} >= now() - interval '60 days'`)
    .groupBy(hubExecutions.connectorId);
  const byConnector = new Map(
    rows.map((row) => [
      row.connectorId,
      {
        down: row.lastOutageAt !== null && row.lastOutageAt > (row.lastWorkedAt ?? ""),
        lastWorkedAt: row.lastWorkedAt,
      },
    ]),
  );
  return (connectorId: string): Availability => byConnector.get(connectorId) ?? UP;
}
