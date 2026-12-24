"use client";

import { Alert, Button } from "@verasjuris/ui";
import { useState } from "react";
import type { HubImport } from "../../lib/integration-hub";
import { createCnisImport, isApiFailure, previdentiaryErrorMessage } from "../../lib/previdentiary";
import { ImportPanel } from "./import-panel";

type Props = { orgId: string; caseId: string; clientId: string; onAdded: () => void };

/** Lê o extrato do CNIS e grava as competências no caso, sempre para revisão humana. */
export function CnisCaseImport({ orgId, caseId, clientId, onAdded }: Props) {
  return (
    <ImportPanel
      orgId={orgId}
      connector={{ key: "cnis", name: "CNIS" }}
      showHistory={false}
      action={(item) => (
        <AddToCase
          orgId={orgId}
          caseId={caseId}
          clientId={clientId}
          item={item}
          onAdded={onAdded}
        />
      )}
    />
  );
}

function AddToCase({ orgId, caseId, clientId, item, onAdded }: Props & { item: HubImport }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const jobs = item.result?.kind?.key === "cnis" ? item.result.employment : [];
  const entries = jobs.flatMap((job) =>
    (job.earnings ?? []).map((earning) => ({
      competence: earning.competence,
      relationshipType: job.affiliation?.slice(0, 80) || undefined,
      employer: job.employer,
      employerDocument: job.cnpj ?? undefined,
      remunerationCents: earning.remunerationCents ?? undefined,
      contributionCents: earning.contributionCents ?? undefined,
      source: "document" as const,
      reviewStatus: "needs_review" as const,
    })),
  );
  const linked = item.link?.linked;
  if (linked?.type === "client" && linked.id !== clientId) {
    return (
      <Alert tone="error" title={`Este extrato é de ${linked.label}, não do cliente deste caso.`} />
    );
  }
  if (entries.length === 0) {
    return <Alert tone="warning" title="Nenhuma competência com valor foi lida neste arquivo." />;
  }
  if (state === "done") {
    return <Alert tone="success" title="Competências adicionadas ao caso, para revisão." />;
  }

  async function add() {
    setState("busy");
    setError(null);
    const res = await createCnisImport(orgId, {
      previdentiaryCaseId: caseId,
      clientId,
      sourceDocumentId: item.documentId,
      importFormat: "pdf",
      source: "document",
      entries: entries.slice(0, 5_000),
    });
    if (isApiFailure(res)) {
      setState("idle");
      setError(previdentiaryErrorMessage(res, "Não foi possível adicionar ao caso."));
      return;
    }
    setState("done");
    onAdded();
  }

  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      <div>
        <Button loading={state === "busy"} loadingLabel="Adicionando" onClick={() => void add()}>
          Adicionar {entries.length} competência(s) ao caso
        </Button>
      </div>
    </div>
  );
}
