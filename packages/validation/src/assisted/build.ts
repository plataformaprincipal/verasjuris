import type {
  AssistedDeadline,
  AssistedDocument,
  AssistedGuide,
  AssistedQuestion,
  AssistedService,
} from "./schema.js";

export const CHECKED_AT = "2026-12-24";

type Extra = Partial<Pick<AssistedQuestion, "help" | "options">> & { optional?: boolean };
const question =
  (type: AssistedQuestion["type"]) =>
  (key: string, label: string, { optional = false, ...extra }: Extra = {}): AssistedQuestion => ({
    key,
    label,
    type,
    required: !optional,
    ...extra,
  });
export const text = question("text");
export const long = question("long");
export const day = question("date");
export const choice = (key: string, label: string, options: string[], extra: Extra = {}) =>
  question("choice")(key, label, { ...extra, options });

export const doc = (key: string, label: string, required = true): AssistedDocument => ({
  key,
  label,
  required,
});

const rule =
  (from: AssistedDeadline["from"], actor: AssistedDeadline["actor"]) =>
  (
    key: string,
    label: string,
    days: number,
    basis: string,
    counting: AssistedDeadline["counting"] = "calendar",
  ): AssistedDeadline => ({ key, label, days, basis, counting, from, actor });
/** Prazo da pessoa, contado do que ela recebeu. */
export const myDeadline = rule("notice", "party");
/** Prazo do órgão ou da empresa, contado do protocolo. */
export const theirDeadline = rule("protocol", "agency");
/** Providência da pessoa contada do protocolo. */
export const followUp = rule("protocol", "party");

export const ID = doc("identidade", "Documento de identidade e CPF");
export const PROXY = doc(
  "representacao",
  "Se outra pessoa pedir por você: procuração ou termo de tutela, curatela ou guarda",
  false,
);
export const COMPANY = doc("empresa", "Contrato social ou ato constitutivo, se for empresa", false);
export const RECEIPT = "Guarde o comprovante em PDF e registre o número aqui.";

export const NAME = text("nome", "Nome completo de quem pede");
export const FACTS = long("fatos", "Conte o que aconteceu, em ordem", {
  help: "Datas, valores e nomes ajudam. Escreva só o que você pode provar.",
});
export const WANT = long("pedido", "O que você quer que seja feito");

export const service = (
  key: string,
  name: string,
  summary: string,
  url: string,
  content: Pick<AssistedService, "steps"> &
    Partial<
      Pick<AssistedService, "buttonLabel" | "questions" | "documents" | "template" | "deadlines">
    >,
): AssistedService => ({
  key,
  name,
  summary,
  url,
  buttonLabel: "Abrir o site oficial",
  questions: [],
  documents: [],
  template: "",
  deadlines: [],
  ...content,
});

export const guide = (
  key: string,
  area: string,
  sources: string[],
  services: AssistedService[],
  notices: string[] = [],
): AssistedGuide => ({ key, area, sources, services, notices, checkedAt: CHECKED_AT });

/** Petição simples: fatos, pedido e documentos, sem tese inventada. */
export const petition = (to: string, intro: string, extra: string[] = []) =>
  [
    to,
    "",
    "Requerente: {{nome}}",
    ...extra,
    "",
    intro,
    "",
    "1. Fatos",
    "{{fatos}}",
    "",
    "2. Pedido",
    "{{pedido}}",
    "",
    "Os documentos que comprovam o que foi dito seguem anexos.",
  ].join("\n");
