# ADR 241 — Central de integrações declarativa

## Status

Aceito.

## Contexto

O ADR 212 exige que integrações passem por providers. Um adapter em código por sistema não atende dezenas de fontes nem integrações pedidas por clientes.

## Decisão

- Conectores são dados validados (endereço, autenticação, operações), executados por um único motor.
- O catálogo em código só insere o que falta; a edição do Admin prevalece.
- Funcionamento é provado por operação, com teste real, e se perde quando a definição muda.
- Módulos com regra própria (DJEN, Datajud, INPI, Asaas, Resend, OpenAI) seguem com providers dedicados.

## Consequências

Ativar um fornecedor não exige deploy. Fluxos fora do motor, como upload multipart, ainda pedem código.
