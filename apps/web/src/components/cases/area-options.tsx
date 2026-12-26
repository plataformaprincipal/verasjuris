import { LEGAL_AREA_GROUPS, LEGAL_AREAS } from "@verasjuris/validation";

/** Opções de área do direito, agrupadas por assunto. */
export function AreaOptions() {
  return LEGAL_AREA_GROUPS.map((group) => (
    <optgroup key={group} label={group}>
      {LEGAL_AREAS.filter((item) => item.group === group).map((item) => (
        <option key={item.key} value={item.key}>
          {item.name}
        </option>
      ))}
    </optgroup>
  ));
}
