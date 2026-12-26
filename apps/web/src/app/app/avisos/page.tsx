import { Breadcrumb, PageHeader } from "@verasjuris/ui";
import { PushToggle } from "../../../components/push-toggle";
import { NoticeList } from "../../../components/notices";

export const metadata = { title: "Avisos" };

export default function NoticesPage() {
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Avisos" }]} />
      <PageHeader title="Avisos" />
      <PushToggle />
      <NoticeList />
    </div>
  );
}
