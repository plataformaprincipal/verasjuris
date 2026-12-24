import type { Metadata } from "next";
import { LivePolicy } from "../../../components/legal/live-policy";
import { POLICIES } from "@verasjuris/validation";

export const metadata: Metadata = { title: POLICIES["verificacao-profissional"].title };

export default function Page() {
  return <LivePolicy slug="verificacao-profissional" />;
}
