"use client";

import { Alert, Button, Dialog, Select, Textarea } from "@verasjuris/ui";
import { useState } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { network, REPORT_REASONS } from "../../lib/network";

export type ReportTarget = { kind: "posts" | "comments" | "users"; id: string };

export function ReportDialog({
  target,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const [state, setState] = useState<{ busy?: boolean; error?: string; done?: boolean }>({});
  const close = () => {
    setState({});
    onClose();
  };
  return (
    <Dialog open={Boolean(target)} title="Denunciar" onClose={close}>
      {state.done ? (
        <>
          <Alert tone="success" title="Denúncia enviada">
            A administração vai analisar.
          </Alert>
          <Button onClick={close}>Fechar</Button>
        </>
      ) : (
        <form
          className="vj-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const description = String(form.get("description") ?? "").trim();
            setState({ busy: true });
            const res = await network.report(target!.kind, target!.id, {
              reasonCode: form.get("reason"),
              ...(description ? { description } : {}),
            });
            setState(isApiFailure(res) ? { error: hubError(res) } : { done: true });
          }}
        >
          <label className="vj-stack" htmlFor="d-motivo">
            Motivo
            <Select id="d-motivo" name="reason">
              {Object.entries(REPORT_REASONS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
          <label className="vj-stack" htmlFor="d-texto">
            O que aconteceu (opcional)
            <Textarea id="d-texto" name="description" minLength={5} maxLength={2_000} rows={3} />
          </label>
          {state.error ? <Alert tone="error" title={state.error} /> : null}
          <div className="vj-inline-actions">
            <Button type="submit" loading={Boolean(state.busy)}>
              Enviar
            </Button>
            <Button variant="ghost" onClick={close}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
