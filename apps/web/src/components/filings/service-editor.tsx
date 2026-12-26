"use client";

import { Alert, Button, FormField, Input, Select, Textarea } from "@verasjuris/ui";
import { FILING_GROUPS, type FilingServiceInput } from "@verasjuris/validation";
import { filingDesk, type AdminCatalog, type AdminService, type Person } from "../../lib/filings";
import { usePage } from "../business/use-page";
import { readLines, readTerms, TermsFields } from "./terms-fields";

export function ServiceEditor({
  service,
  staff,
  onClose,
  onSaved,
}: {
  service: AdminService | null;
  staff: Person[];
  onClose: () => void;
  onSaved: (catalog: AdminCatalog) => void;
}) {
  const { error, busy, run } = usePage<never>(null);
  return (
    <form
      className="vj-card vj-stack vj-form-narrow"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run("save", () =>
          filingDesk.save(service?.key ?? null, {
            name: String(form.get("name")),
            groupKey: form.get("groupKey") as FilingServiceInput["groupKey"],
            ...readTerms(form),
            freeOfficial: form.get("free") === "on",
            dueDays: Number(form.get("dueDays")),
            documents: readLines(form.get("documents")),
            responsibleUserId: String(form.get("responsible") ?? "") || null,
            active: form.get("active") === "on",
          }),
        ).then((res) => res && onSaved(res));
      }}
    >
      <h2 className="vj-card-title">{service ? service.name : "Novo serviço"}</h2>
      {error ? <Alert tone="error" title={error} /> : null}
      <FormField id="e-name" label="Nome">
        <Input id="e-name" name="name" required minLength={3} defaultValue={service?.name} />
      </FormField>
      <FormField id="e-group" label="Assunto">
        <Select id="e-group" name="groupKey" defaultValue={service?.groupKey ?? "outros"}>
          {FILING_GROUPS.map((item) => (
            <option key={item.key} value={item.key}>
              {item.name}
            </option>
          ))}
        </Select>
      </FormField>
      <TermsFields terms={service} />
      <FormField id="e-due" label="Dias para dar entrada">
        <Input
          id="e-due"
          name="dueDays"
          type="number"
          min={1}
          max={365}
          required
          defaultValue={service?.dueDays ?? 5}
        />
      </FormField>
      <FormField id="e-docs" label="Documentos, um por linha">
        <Textarea
          id="e-docs"
          name="documents"
          rows={6}
          defaultValue={service?.documents.join("\n")}
        />
      </FormField>
      <FormField
        id="e-who"
        label="Responsável"
        hint="Os pedidos novos já caem com esta pessoa. Vazio: fila geral."
      >
        <Select id="e-who" name="responsible" defaultValue={service?.responsibleUserId ?? ""}>
          <option value="">Fila geral</option>
          {staff.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </Select>
      </FormField>
      <label className="vj-check">
        <input type="checkbox" name="free" defaultChecked={service?.freeOfficial} />
        <span>Existe canal oficial gratuito. Avisar antes da compra</span>
      </label>
      <label className="vj-check">
        <input type="checkbox" name="active" defaultChecked={service?.active ?? true} />
        <span>À venda</span>
      </label>
      <div className="vj-form-actions">
        <Button type="submit" loading={busy === "save"}>
          Salvar
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Voltar
        </Button>
      </div>
    </form>
  );
}
