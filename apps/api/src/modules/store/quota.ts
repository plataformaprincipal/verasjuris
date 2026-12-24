/** Limites do plano na hora de criar algo novo. O que já existe nunca é apagado nem escondido. */
import {
  courtCommunicationMonitors,
  crmClients,
  documentVersions,
  inpiMonitoredProcesses,
  judicialProcesses,
  legalMatters,
  organizationInvitations,
  organizationMembers,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { and, count, eq, gt, isNull, sum } from "drizzle-orm";
import { EntitlementService } from "../finance/entitlement-service.js";

const GB = 1024 ** 3;
type Usage = (db: AppDatabase, organizationId: string) => Promise<number>;
const first = (rows: Array<{ value: number | string | null }>) => Number(rows[0]?.value ?? 0);

const QUOTAS = {
  seats: {
    label: "usuários",
    usage: async (db, id) => {
      const [members, invites] = await Promise.all([
        db
          .select({ value: count() })
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.organizationId, id),
              eq(organizationMembers.status, "active"),
            ),
          ),
        db
          .select({ value: count() })
          .from(organizationInvitations)
          .where(
            and(
              eq(organizationInvitations.organizationId, id),
              isNull(organizationInvitations.acceptedAt),
              isNull(organizationInvitations.revokedAt),
              gt(organizationInvitations.expiresAt, new Date()),
            ),
          ),
      ]);
      return first(members) + first(invites);
    },
  },
  "clients.active": {
    label: "clientes ativos",
    usage: async (db, id) =>
      first(
        await db
          .select({ value: count() })
          .from(crmClients)
          .where(and(eq(crmClients.organizationId, id), eq(crmClients.status, "active"))),
      ),
  },
  "matters.active": {
    label: "casos",
    usage: async (db, id) =>
      first(
        await db
          .select({ value: count() })
          .from(legalMatters)
          .where(and(eq(legalMatters.organizationId, id), isNull(legalMatters.archivedAt))),
      ),
  },
  "processes.active": {
    label: "processos",
    usage: async (db, id) =>
      first(
        await db
          .select({ value: count() })
          .from(judicialProcesses)
          .where(
            and(eq(judicialProcesses.organizationId, id), eq(judicialProcesses.status, "active")),
          ),
      ),
  },
  "processes.monitored": {
    label: "monitoramentos",
    usage: async (db, id) => {
      const [inpi, courts] = await Promise.all([
        db
          .select({ value: count() })
          .from(inpiMonitoredProcesses)
          .where(
            and(
              eq(inpiMonitoredProcesses.organizationId, id),
              eq(inpiMonitoredProcesses.active, true),
            ),
          ),
        db
          .select({ value: count() })
          .from(courtCommunicationMonitors)
          .where(
            and(
              eq(courtCommunicationMonitors.organizationId, id),
              eq(courtCommunicationMonitors.active, true),
            ),
          ),
      ]);
      return first(inpi) + first(courts);
    },
  },
  "storage.gb": {
    label: "GB de armazenamento",
    usage: async (db, id) =>
      first(
        await db
          .select({ value: sum(documentVersions.sizeBytes) })
          .from(documentVersions)
          .where(eq(documentVersions.organizationId, id)),
      ) / GB,
  },
} satisfies Record<string, { label: string; usage: Usage }>;

export type QuotaKey = keyof typeof QUOTAS;
export const QUOTA_KEYS = Object.keys(QUOTAS) as QuotaKey[];

export async function assertQuota(
  db: AppDatabase,
  organizationId: string,
  key: QuotaKey,
  adding = 1,
): Promise<void> {
  const { limitValue } = await new EntitlementService(db).checkFeature({
    organizationId,
    featureKey: key,
  });
  if (limitValue === null) return;
  const { label, usage } = QUOTAS[key];
  if ((await usage(db, organizationId)) + adding <= limitValue) return;
  throw new AppError(
    "PLAN_LIMIT_REACHED",
    `Seu plano inclui ${limitValue.toLocaleString("pt-BR")} ${label} e o limite foi atingido. Veja as opções em Assinatura.`,
    [{ path: key, message: "Limite do plano atingido." }],
  );
}

export async function planUsage(db: AppDatabase, organizationId: string) {
  const entitlements = new EntitlementService(db);
  return Promise.all(
    QUOTA_KEYS.map(async (key) => {
      const [{ limitValue }, used] = await Promise.all([
        entitlements.checkFeature({ organizationId, featureKey: key }),
        QUOTAS[key].usage(db, organizationId),
      ]);
      return {
        key,
        label: QUOTAS[key].label,
        used: Math.round(used * 100) / 100,
        limit: limitValue,
      };
    }),
  );
}
