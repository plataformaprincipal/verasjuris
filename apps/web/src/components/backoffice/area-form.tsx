"use client";

import { Alert, Button, FormField, Input, Select } from "@verasjuris/ui";
import { PLATFORM_ROLE_NAMES, type PlatformRoleKey } from "@verasjuris/types";
import { AREA_ICONS, SECTIONS } from "@verasjuris/validation";
import { useState } from "react";
import type { Area } from "../../lib/backoffice";
import { ICON_NAMES } from "./menu";

const ROLES = (Object.keys(PLATFORM_ROLE_NAMES) as PlatformRoleKey[]).filter(
  (role) => role !== "SUPER_ADMIN",
);

export function AreaForm({
  area,
  space = false,
  onSubmit,
  onCancel,
}: {
  area: Area | null;
  /** Espaço de uma organização: sem menu nem funções da equipe interna. */
  space?: boolean;
  /** Devolve a mensagem de erro, ou nulo quando deu certo. */
  onSubmit: (body: Record<string, unknown>) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        void onSubmit({
          name: form.get("name"),
          description: form.get("description"),
          ...(space ? {} : { section: form.get("section"), roles: form.getAll("roles") }),
          ...(form.get("icon") ? { icon: form.get("icon") } : {}),
        }).then((message) => {
          setBusy(false);
          setError(message);
        });
      }}
    >
      <h2 className="vj-card-title">{area ? "Editar área" : "Nova área"}</h2>
      <FormField id="a-name" label="Nome">
        <Input
          id="a-name"
          name="name"
          required
          minLength={2}
          maxLength={40}
          defaultValue={area?.name}
        />
      </FormField>
      <FormField id="a-desc" label="Descrição (opcional)">
        <Input id="a-desc" name="description" maxLength={200} defaultValue={area?.description} />
      </FormField>
      <div className="vj-pair">
        {space ? null : (
          <FormField id="a-section" label="Parte do menu">
            <Select id="a-section" name="section" defaultValue={area?.section ?? "empresa"}>
              {Object.entries(SECTIONS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        <FormField id="a-icon" label="Ícone">
          <Select id="a-icon" name="icon" defaultValue={area ? "" : "folder"}>
            {area ? <option value="">Manter o atual</option> : null}
            {AREA_ICONS.map((key) => (
              <option key={key} value={key}>
                {ICON_NAMES[key]}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      {space ? null : (
        <fieldset className="vj-plain-fieldset">
          <legend className="vj-label">Quem entra</legend>
          <p className="vj-hint">
            O super administrador sempre entra.
            {area?.href
              ? " Aqui você controla o menu; a tela continua exigindo a permissão dela."
              : ""}
          </p>
          {ROLES.map((role) => (
            <label key={role} className="vj-check">
              <input
                type="checkbox"
                name="roles"
                value={role}
                defaultChecked={area?.roles.includes(role)}
              />
              {PLATFORM_ROLE_NAMES[role]}
            </label>
          ))}
        </fieldset>
      )}
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-form-actions">
        <Button type="submit" loading={busy}>
          Salvar área
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
