# Central Universal de Integrações

Conectores declarativos, guardados no banco. Um sistema novo entra pelo Admin, sem mudar código, desde que caiba no motor descrito aqui.

- Usuário: `/app/integracoes` (catálogo, solicitações personalizadas, histórico)
- Admin: `/admin/integracoes` (Central, Solicitações, Consumo, Saúde)
- Código: `packages/ai/src/integration-hub` (catálogo, motor, transporte) e `apps/api/src/modules/integration-hub`

## Situações

| Situação | Significado | Como avança |
| --- | --- | --- |
| Estruturada | Cadastrada, sem prova de funcionamento | Completar a configuração ou aprovar um teste |
| Configurada | Endereço, operações e credenciais prontos | Teste real aprovado e parecer do Admin |
| Homologada | Aprovada, ainda fechada aos usuários | Ativação pelo Admin |
| Operacional | Liberada | — |
| Indisponível | Desligada pelo Admin, com motivo | Reabilitar |

Só operações com teste aprovado são liberadas. Mudar endereço, autenticação, protocolo ou operações apaga os testes e volta a situação. Mudar endereço ou autenticação também apaga as credenciais.

## Execução

- Uma chamada por pedido. Sem repetição automática, agendamento ou segundo plano. Webhooks recebidos são apenas registrados.
- `FEATURE_EXTERNAL_INTEGRATIONS=1` libera chamadas externas. Desligada, nada sai, nem testes.
- Crédito, preço ou efeito externo exigem confirmação com o valor exato (`confirm`).
- Falha certa devolve os créditos. Resultado incerto (queda após o envio) não é dado como sucesso nem falha.
- Atos externos exigem chave de idempotência e um envio igual em 24 horas é bloqueado.
- Limites mensais por usuário, organização e plano. Cache cifrado, separado por organização.
- O preço em reais é só registrado. Não há cobrança automática.

## Segurança

- Credenciais, cache, comprovantes e eventos cifrados com `APP_ENCRYPTION_KEY` (AES-256-GCM) ou KMS. Sem chave, nada é salvo.
- Com `APP_ENCRYPTION_KEY_SOURCE=env+vault`, a chave efetiva combina `APP_ENCRYPTION_KEY` com o segredo `verasjuris_app_encryption_key` do Supabase Vault. Uma parte sem a outra não decifra nada. Se o cofre falhar, a API registra o erro e não grava credenciais.
- **Trocar ou perder qualquer parte da chave torna ilegível tudo o que foi cifrado.**
- Só HTTPS para endereços públicos, validado na resolução usada pela conexão; sem redirecionamentos.
- O Admin vê metadados de uso, nunca parâmetros ou respostas.
- Conector personalizado só existe para a organização que pediu.

## Peticionamento (MNI)

`pje`, `eproc` e `esaj` são modelos do MNI 2.2.2. Para cada tribunal:

1. Obter o credenciamento e o endereço do serviço no tribunal.
2. Duplicar o modelo com o endereço do ambiente de **homologação** do tribunal.
3. Testar `consultar_processo` e `peticionar` com a credencial do credenciado.
4. Trocar para o endereço de produção, repetir o teste de `consultar_processo` e homologar, atestando `peticionar`.

O atesto só é aceito se `peticionar` já foi aprovado em teste e se há consulta aprovada no endereço atual. O protocolo só é confirmado quando o tribunal devolve o número. O PDF precisa chegar assinado. Petição inicial não é coberta.

### Tela Peticionar (`/app/peticionar`)

1. O rascunho (inicial ou intercorrente) guarda dados e referências aos PDFs. Nada é enviado.
2. Só quem tem OAB no perfil profissional autoriza. O nome e a OAB ficam registrados.
3. O certificado A1 ICP-Brasil assina petição e anexos na hora e não é armazenado. Sem certificado, todos os PDFs precisam já vir assinados (A3).
4. Resposta perdida vira "uncertain": não há reenvio automático, porque o tribunal pode ter recebido.
5. Recibo e andamento são consultados por clique.

O endereço MNI e as credenciais são por tribunal: duplique o conector-base e homologue cada um.

## Importação documental

Vale para os sistemas sem API liberada. O usuário envia o arquivo e a leitura é local, sem IA nem chamada externa: tipo do documento, CPF, CNPJ, número CNJ (com dígito verificador), datas, valores e vínculos do CNIS. PDF digitalizado sem texto retorna `needs_ocr`.

## Homologação das públicas

Em `/admin/integracoes`, "Testar e ativar todas" faz uma consulta real por operação das APIs públicas gratuitas e só ativa as que devolverem o dado esperado. As demais ficam como estão, com o motivo.

## Limites do motor

REST, GraphQL, SOAP e formulário. Autenticação por cabeçalho, query, Basic, OAuth2 (client credentials e refresh token) e certificado A1. Aceita corpo multipart e binário (Drive, OneDrive, Autentique). Não cobre o botão "Conectar com Google/Microsoft" (o refresh token é informado manualmente) nem certificado A3.

## Solicitações personalizadas

Prazo de 48 horas para a análise, exibido ao usuário e destacado ao Admin quando vence. Nada é aprovado automaticamente. Aprovar exige as análises técnica e de segurança e cria um conector privado, que ainda passa pelo ciclo acima.
