# Cópias de segurança

- Uma por dia, pela rotina `/cron/platform-check`. As últimas 14 ficam no armazenamento privado.
- O arquivo sai cifrado com `APP_ENCRYPTION_KEY`. Sem essa chave ninguém abre a cópia: guarde-a também fora da Vercel.
- Toda cópia é baixada de volta, aberta e contada antes de valer. Falha avisa a equipe por e-mail.
- Não entram: arquivos enviados pelos clientes e traduções automáticas, que se refazem.
- Baixar ou fazer agora: Admin, Segurança.

Para restaurar: crie um banco vazio, aplique as migrações e rode `apps/api/scripts/restore-backup.ts`.
O teste `operations.test.ts` faz esse caminho inteiro a cada mudança do código.
