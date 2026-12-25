# SCIM 2.0

Base: `https://www.verasjuris.com/api/v1/scim/v2`. Autenticação por chave criada em Login corporativo.

- Usuários: listar, filtrar por `userName` ou `externalId`, criar, alterar, suspender e remover.
- `active: false` suspende o acesso à organização e encerra as sessões. Nada que a pessoa fez some.
- O dono da organização não pode ser removido por aqui.
- Grupos não mudam papéis: a lista vem vazia. Papéis são dados em Equipe.
