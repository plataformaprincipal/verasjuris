import { Alert, Badge } from "@verasjuris/ui";
import type { VerificationCase } from "../lib/professional-verification";

export function VerificationDisclaimer() {
  return (
    <Alert tone="warning" title="Verificação profissional">
      Informar a OAB não basta: a administração confere a inscrição antes de dar o selo.
    </Alert>
  );
}

export function VerificationCaseRow({ item }: { item: VerificationCase }) {
  return (
    <tr>
      <td>{item.verificationType}</td>
      <td>
        <Badge tone="neutral">{item.status}</Badge>
      </td>
    </tr>
  );
}
