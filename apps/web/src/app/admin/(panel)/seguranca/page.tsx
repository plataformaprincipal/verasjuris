import { ButtonLink, PageHeader } from "@verasjuris/ui";

export default function AdminSecurityPage() {
  return (
    <div className="vj-stack">
      <PageHeader
        title="Segurança administrativa"
        description="A equipe administrativa confirma um código enviado por e-mail em todo login. Tentativas e envios ficam na auditoria."
      />
      <ButtonLink href="/app/configuracoes/seguranca">Configurações da conta / MFA</ButtonLink>
      <ButtonLink href="/admin/integracoes">Saúde das integrações</ButtonLink>
      <p className="vj-hint">
        Códigos técnicos permanecem nos logs. A interface exibe mensagens compreensíveis.
      </p>
    </div>
  );
}
