"use client";

import { useParams } from "next/navigation";
import { AreaView } from "../../../../../components/backoffice/area-view";

export default function AdminAreaPage() {
  const { key } = useParams<{ key: string }>();
  return <AreaView key={key} areaKey={key} />;
}
