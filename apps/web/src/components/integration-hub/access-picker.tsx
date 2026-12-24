"use client";

import { Alert, Button, LoadingState } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { fetchOrganizationMembers, isApiFailure, type OrgMember } from "../../lib/matters";

/** Escolhe quem da organização pode usar uma conta ou certificado. */
export function AccessPicker({
  orgId,
  name,
  allowed,
  everyone,
  onSave,
}: {
  orgId: string;
  name: string;
  allowed: string[] | null;
  /** Texto da opção sem restrição; ausente = precisa escolher pessoas. */
  everyone?: string;
  onSave: (userIds: string[] | null) => Promise<string | null>;
}) {
  const [members, setMembers] = useState<OrgMember[] | null>(null);
  const [all, setAll] = useState(allowed === null);
  const [chosen, setChosen] = useState<string[]>(allowed ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchOrganizationMembers(orgId).then((res) => {
      if (isApiFailure(res)) setError("Não foi possível carregar as pessoas da organização.");
      else setMembers(res.members);
    });
  }, [orgId]);

  if (error && !members) return <Alert tone="error" title={error} />;
  if (!members) return <LoadingState label="Carregando pessoas" />;
  return (
    <form
      className="vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void onSave(everyone && all ? null : chosen).then((failure) => {
          setBusy(false);
          setError(failure);
        });
      }}
    >
      <fieldset className="vj-stack" style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="vj-card-title">Quem pode usar</legend>
        {everyone ? (
          <label className="vj-check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            {everyone}
          </label>
        ) : null}
        {everyone && all
          ? null
          : members.map((member) => (
              <label key={member.userId} className="vj-check">
                <input
                  type="checkbox"
                  checked={chosen.includes(member.userId)}
                  onChange={(e) =>
                    setChosen(
                      e.target.checked
                        ? [...chosen, member.userId]
                        : chosen.filter((id) => id !== member.userId),
                    )
                  }
                />
                <span>
                  {member.displayName}
                  <br />
                  <span className="vj-hint">{member.email}</span>
                </span>
              </label>
            ))}
      </fieldset>
      {error ? <Alert tone="error" title={error} /> : null}
      <div>
        <Button
          type="submit"
          variant="secondary"
          loading={busy}
          aria-label={`Salvar acesso: ${name}`}
        >
          Salvar acesso
        </Button>
      </div>
    </form>
  );
}
