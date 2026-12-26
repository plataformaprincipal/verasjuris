"use client";

import { Badge, LoadingState, PageHeader } from "@verasjuris/ui";
import { FILING_STATUS } from "@verasjuris/validation";
import { useCallback } from "react";
import { usePage } from "../../../components/business/use-page";
import { FilingCatalogView } from "../../../components/filings/catalog";
import { filings, filingTone } from "../../../lib/filings";
import { useOrgContext } from "../../../lib/use-org-context";

export default function ExtrajudicialPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <PageHeader
        title="Extrajudicial"
        description="A equipe dá entrada em cartórios e órgãos e acompanha até o fim."
      />
      {orgId ? <Mine orgId={orgId} /> : <LoadingState label="Carregando" />}
      <FilingCatalogView />
    </div>
  );
}

function Mine({ orgId }: { orgId: string }) {
  const { data, pending } = usePage(useCallback(() => filings.list(orgId), [orgId]));
  if (!data) return pending;
  if (!data.items.length) return null;
  return (
    <section className="vj-card vj-stack" aria-labelledby="meus">
      <h2 id="meus" className="vj-card-title">
        Meus pedidos
      </h2>
      <ul className="vj-rows">
        {data.items.map((item) => (
          <li key={item.id}>
            <a href={`/app/extrajudicial/${item.id}`}>{item.title}</a>
            <Badge tone={filingTone(item.status)}>{FILING_STATUS[item.status]}</Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}
