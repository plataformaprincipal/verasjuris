import type { Metadata } from "next";
import { LivePolicy } from "../../../components/legal/live-policy";
import { POLICIES } from "@verasjuris/validation";

export const metadata: Metadata = { title: POLICIES["inteligencia-estrategica"].title };

export default function Page() {
  return <LivePolicy slug="inteligencia-estrategica" />;
}
