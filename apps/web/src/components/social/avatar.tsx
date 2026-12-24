import { BadgeCheck } from "lucide-react";
import type { ReactNode } from "react";
import type { Person } from "../../lib/network";

export function Avatar({
  name,
  url,
  size = 44,
}: {
  name: string;
  url: string | null;
  size?: number;
}) {
  return url ? (
    // biome-ignore lint/performance/noImgElement: foto enviada pela pessoa.
    <img className="vj-avatar" src={url} alt="" style={{ width: size, height: size }} />
  ) : (
    <span className="vj-avatar" style={{ width: size, height: size }} aria-hidden="true">
      {name.trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Foto, nome e atuação; abre o perfil. */
export function PersonLine({
  person,
  onOpen,
  children,
}: {
  person: Person;
  onOpen: (userId: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="vj-person">
      <button type="button" onClick={() => onOpen(person.userId)}>
        <Avatar name={person.displayName} url={person.avatarUrl} />
        <span>
          <strong>
            {person.displayName}
            {person.verified ? (
              <BadgeCheck size={16} role="img" aria-label="OAB conferida" />
            ) : null}
          </strong>
          {person.headline ? <span className="vj-meta">{person.headline}</span> : null}
        </span>
      </button>
      {children}
    </div>
  );
}
