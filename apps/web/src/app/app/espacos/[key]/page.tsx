"use client";

import { Breadcrumb } from "@verasjuris/ui";
import { useParams } from "next/navigation";
import { AreaView } from "../../../../components/backoffice/area-view";

export default function SpacePage() {
  const { key } = useParams<{ key: string }>();
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Painel", href: "/app" },
          { label: "Espaços", href: "/app/espacos" },
          { label: "Espaço" },
        ]}
      />
      <AreaView key={key} areaKey={key} />
    </div>
  );
}
