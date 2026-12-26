import { LEGAL_AREA_GROUPS, LEGAL_AREAS } from "@verasjuris/validation";

/** Todas as áreas e casos. Cada caso abre a tela já com o assunto escolhido. */
export function CaseAreas() {
  return LEGAL_AREA_GROUPS.map((group) => (
    <section key={group} className="vj-stack" aria-label={group}>
      <h2 className="vj-section-title">{group}</h2>
      <div className="vj-case-areas">
        {LEGAL_AREAS.filter((area) => area.group === group).map((area) => (
          <details key={area.key} className="vj-tile">
            <summary>
              <strong>{area.name}</strong>
              <span className="vj-meta">{area.cases.length} casos</span>
            </summary>
            <ul className="vj-case-list">
              {area.cases.map((item) => (
                <li key={item.key}>
                  <a href={`/app/meu-caso?area=${area.key}&caso=${item.key}`}>{item.name}</a>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  ));
}
