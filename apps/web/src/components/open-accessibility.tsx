"use client";

import { Button } from "@verasjuris/ui";
import { OPEN_A11Y_EVENT } from "./accessibility-panel";

export function OpenAccessibility() {
  return (
    <Button onClick={() => window.dispatchEvent(new Event(OPEN_A11Y_EVENT))}>Ajustar agora</Button>
  );
}
