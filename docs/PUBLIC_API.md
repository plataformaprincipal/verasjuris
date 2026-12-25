# API pública

`/api/v1/public`, só leitura. Guia para quem usa: `/developers`. Manual gerado do código:
`/api/v1/public/openapi.json`.

- Chave criada em `/app/api`, mostrada uma vez, guardada como resumo SHA-256 de 256 bits.
- Exige plano de API (`api.calls_monthly`). Sem plano ou sem cota: 402. Por minuto: 429.
- Os campos de cada recurso estão em `modules/public-api/resources.ts`. Processo em segredo de
  justiça e documento sigiloso não saem.
- Avisos automáticos (`api.webhooks`) nascem da auditoria, a cada 5 minutos, em `/cron/pulse`.
  Assinatura HMAC-SHA256 em `x-verasjuris-signature`. Seis tentativas; 30 falhas seguidas pausam.
