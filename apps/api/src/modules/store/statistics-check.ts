/** O Veras Jurimetria só fica à venda enquanto a estatística do CNJ responde de verdade. */
import type { DatajudProvider } from "@verasjuris/ai";
import type { AppDatabase } from "@verasjuris/database";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

const KEY = "datajud_statistics";
const SAMPLE = { tribunal: "TJPB", assunto: "dano moral", size: 100 };

export async function statisticsAvailable(db: AppDatabase): Promise<boolean> {
  return (await readSetting(db, KEY))?.value.ok !== false;
}

/** Uma consulta por dia quando está bom; a cada rotina enquanto falhar. */
export async function checkStatistics(
  db: AppDatabase,
  datajud: () => Promise<DatajudProvider | null>,
): Promise<string> {
  const last = await readSetting(db, KEY);
  if (last?.value.ok === true && last.updatedAt.getTime() > Date.now() - 20 * 3_600_000) {
    return String(last.value.detail);
  }
  const result = await (async () => {
    try {
      const found = await (await datajud())?.statistics(SAMPLE);
      if (!found) return { ok: false, detail: "Falta a chave pública do CNJ." };
      return {
        ok: found.amostra > 0 && found.comDecisao > 0,
        detail: `${found.encontrados} encontrados, amostra ${found.amostra}, ${found.comDecisao} com decisão, mediana ${found.diasAteDecisao?.mediana ?? "sem dado"} dias.`,
      };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message.slice(0, 300) : "Falha." };
    }
  })();
  await writeSetting(db, KEY, result, null);
  return result.detail;
}
