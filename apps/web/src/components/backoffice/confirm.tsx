"use client";

import { Button, Dialog, FormField, Input } from "@verasjuris/ui";
import { useCallback, useId, useState, type ReactNode } from "react";

/** Botão que pergunta antes. Com `reason`, exige o motivo, que vai para o histórico. */
export function ConfirmButton({
  label,
  title,
  text,
  reason = false,
  danger = false,
  disabled,
  onConfirm,
}: {
  label: string;
  title: string;
  text: ReactNode;
  reason?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button variant="secondary" disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} title={title} onClose={close}>
        <form
          className="vj-stack"
          onSubmit={(event) => {
            event.preventDefault();
            const why = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
            setBusy(true);
            void onConfirm(why).finally(() => {
              setBusy(false);
              setOpen(false);
            });
          }}
        >
          <p>{text}</p>
          {reason ? (
            <FormField id={id} label="Motivo" hint="Fica registrado no histórico.">
              <Input id={id} name="reason" required minLength={5} maxLength={500} />
            </FormField>
          ) : null}
          <div className="vj-form-actions">
            <Button type="submit" variant={danger ? "danger" : "primary"} loading={busy}>
              {label}
            </Button>
            <Button variant="ghost" onClick={close}>
              Cancelar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
