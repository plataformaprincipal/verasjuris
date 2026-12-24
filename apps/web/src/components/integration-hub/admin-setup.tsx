"use client";

import { Alert, Button, FormField, Input } from "@verasjuris/ui";
import { useState } from "react";
import {
  hubAdmin,
  hubError,
  isApiFailure,
  type HubAdminConnector,
} from "../../lib/integration-hub";

type Task = {
  id: string;
  /** Conectores atendidos pelo mesmo cadastro. */
  keys: string[];
  title: string;
  releases: string;
  url: string;
  steps: string[];
  kind: "key" | "oauth";
};

const TASKS: Task[] = [
  {
    id: "transparencia",
    keys: ["portal_transparencia"],
    title: "Chave do Portal da Transparência",
    releases: "Libera Portal da Transparência, CEIS e CNEP. É gratuita.",
    url: "https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email",
    steps: ["Entre com a sua conta gov.br.", "A chave chega no seu e-mail.", "Cole aqui embaixo."],
    kind: "key",
  },
  {
    id: "dados",
    keys: ["consumidor_gov"],
    title: "Chave do dados.gov.br",
    releases: "Libera Consumidor.gov.br e PROCONs. É gratuita.",
    url: "https://dados.gov.br/dados/minha-conta",
    steps: [
      "Entre com a sua conta gov.br.",
      "Em Minha conta, gere a chave de acesso à API.",
      "Cole aqui embaixo.",
    ],
    kind: "key",
  },
  {
    id: "google",
    keys: ["google_drive", "google_calendar"],
    title: "Cadastro no Google",
    releases: "Libera Google Drive e Google Calendário.",
    url: "https://console.cloud.google.com/apis/credentials",
    steps: [
      "Crie um projeto chamado VerasJuris e ative as APIs Google Drive e Google Calendar.",
      "Na tela de consentimento, escolha usuários externos e publique o aplicativo.",
      "Em Credenciais, crie um ID do cliente OAuth do tipo aplicativo da Web.",
      "Em URIs de redirecionamento, cole o endereço de retorno.",
    ],
    kind: "oauth",
  },
  {
    id: "microsoft",
    keys: ["onedrive"],
    title: "Cadastro na Microsoft",
    releases: "Libera o OneDrive.",
    url: "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
    steps: [
      "Em Registros de aplicativo, crie um novo chamado VerasJuris.",
      "Aceite contas de qualquer organização e contas pessoais.",
      "Em URI de redirecionamento, escolha Web e cole o endereço de retorno.",
      "Em Certificados e segredos, crie um segredo e copie o valor.",
    ],
    kind: "oauth",
  },
  {
    id: "dropbox",
    keys: ["dropbox"],
    title: "Cadastro no Dropbox",
    releases: "Libera o Dropbox.",
    url: "https://www.dropbox.com/developers/apps",
    steps: [
      "Crie um aplicativo com acesso restrito a uma pasta (App folder).",
      "Em Permissions, marque files.metadata.read, files.content.read e files.content.write.",
      "Em Redirect URIs, cole o endereço de retorno.",
    ],
    kind: "oauth",
  },
];

/** O que só o dono da plataforma pode fazer, em um lugar só e na ordem que mais rende. */
export function AdminSetup({ items, onDone }: { items: HubAdminConnector[]; onDone: () => void }) {
  const pending = TASKS.filter((task) =>
    task.keys.some((key) => {
      const item = items.find((entry) => entry.key === key);
      return item && !item.hasPlatformCredential;
    }),
  );
  const [notice, setNotice] = useState<string | null>(null);
  if (pending.length === 0 && !notice) return null;
  return (
    <section className="vj-card vj-stack" aria-labelledby="falta">
      <h2 id="falta" className="vj-card-title">
        Opcional: ligar o modo automático
      </h2>
      <p className="vj-hint">
        Tudo já funciona em modo Assistido ou Consulta. Com estes cadastros gratuitos, que pedem o
        seu login, passa a ser automático.
      </p>
      {notice ? <Alert tone="info" title={notice} /> : null}
      {pending.map((task) => (
        <SetupTask
          key={task.id}
          task={task}
          items={items}
          onSaved={(message) => {
            setNotice(message);
            onDone();
          }}
        />
      ))}
    </section>
  );
}

function SetupTask({
  task,
  items,
  onSaved,
}: {
  task: Task;
  items: HubAdminConnector[];
  onSaved: (message: string) => void;
}) {
  const [values, setValues] = useState({ id: "", secret: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const redirect = `${typeof window === "undefined" ? "" : window.location.origin}/app/conexoes/autorizado`;

  async function save() {
    setBusy(true);
    setError(null);
    for (const key of task.keys) {
      const field = items.find((item) => item.key === key)?.auth.fields[0]?.key ?? "token";
      const res =
        task.kind === "key"
          ? await hubAdmin.saveCredentials(key, { [field]: values.secret.trim() })
          : await hubAdmin.saveOAuthApp(key, values.id.trim(), values.secret.trim());
      if (isApiFailure(res)) {
        setBusy(false);
        setError(hubError(res));
        return;
      }
    }
    if (task.kind === "oauth") {
      onSaved(`${task.title}: salvo. Os usuários já podem conectar.`);
      return;
    }
    const report = await hubAdmin.homologatePublic();
    if (isApiFailure(report)) {
      onSaved(`${task.title}: salva. O teste não terminou: ${hubError(report)}`);
      return;
    }
    const names =
      task.id === "dados" ? ["consumidor_gov", "procons"] : [...task.keys, "ceis", "cnep"];
    onSaved(
      report.items
        .filter((item) => names.includes(item.key))
        .map((item) =>
          item.result === "failed" || item.result === "needs_credential"
            ? `${item.name}: ${item.detail}`
            : `${item.name}: no ar.`,
        )
        .join(" "),
    );
  }

  return (
    <details>
      <summary>
        <strong>{task.title}</strong>. {task.releases}
      </summary>
      <form
        className="vj-stack vj-form-narrow"
        style={{ marginTop: "var(--vj-space-3)" }}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <ol className="vj-steps">
          <li>
            <a href={task.url} target="_blank" rel="noopener noreferrer">
              Abrir a página do cadastro
            </a>
          </li>
          {task.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {task.kind === "oauth" ? (
          <>
            <FormField id={`${task.id}-redirect`} label="Endereço de retorno (copie)">
              <Input
                id={`${task.id}-redirect`}
                readOnly
                value={redirect}
                onFocus={(e) => e.target.select()}
              />
            </FormField>
            <FormField id={`${task.id}-id`} label="Identificador (client ID)">
              <Input
                id={`${task.id}-id`}
                required
                autoComplete="off"
                value={values.id}
                onChange={(e) => setValues({ ...values, id: e.target.value })}
              />
            </FormField>
          </>
        ) : null}
        <FormField
          id={`${task.id}-secret`}
          label={task.kind === "oauth" ? "Segredo (client secret)" : "Chave"}
          hint="Guardada cifrada e nunca exibida."
        >
          <Input
            id={`${task.id}-secret`}
            type="password"
            required
            autoComplete="off"
            value={values.secret}
            onChange={(e) => setValues({ ...values, secret: e.target.value })}
          />
        </FormField>
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-form-actions">
          <Button type="submit" loading={busy} loadingLabel="Salvando e testando">
            {task.kind === "oauth" ? "Salvar" : "Salvar e testar"}
          </Button>
        </div>
      </form>
    </details>
  );
}
