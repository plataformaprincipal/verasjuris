# Ambiente dedicado

Instalação separada para um cliente: outro banco, outros arquivos, outras chaves. O VerasJuris
principal só confere se ela está no ar e nunca lê os dados de lá.

A hospedagem é contratada por uma pessoa, com a conta e o cartão certos. Nada aqui contrata sozinho.

1. Combine região e capacidade e registre no serviço, em Admin, Serviços.
2. Crie um projeto novo no Supabase, na região combinada. Copie as URLs do banco e crie o bucket
   privado de documentos.
3. Gere as variáveis: `node scripts/dedicated-environment.mjs novo SITE API > cliente.env`.
   Complete o que está vazio. O arquivo tem segredos: não vai para o repositório.
4. Crie dois projetos na Vercel a partir deste repositório: `apps/api` e `apps/web`. Cole as
   variáveis. O deploy de produção da API cria as tabelas sozinho.
5. Ligue o domínio do cliente ao projeto do site.
6. Confira: `node scripts/dedicated-environment.mjs conferir SITE`. Tudo precisa dar `ok`.
7. Entre, crie a conta do dono e teste cadastro, documento e e-mail.
8. Em Admin, Grandes clientes, registre o endereço. A conferência passa a rodar a cada 5 minutos,
   com aviso por e-mail se cair.
9. Combine por escrito o prazo de retenção e quem guarda as chaves. Cada atualização do
   repositório chega à instalação pelo deploy da Vercel dela.
