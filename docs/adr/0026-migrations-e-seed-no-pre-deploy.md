# 0026 — Migrations e seed no pré-deploy da api

- **Status:** aceita · 2026-12-13

## Contexto
Ao subir a `dev` em homolog (Railway), nenhum passo do deploy aplicava as migrations: cadastro e login davam 500. O seed (`prisma/seed/index.ts`) usava `tsx`, que é devDependency, e ficava fora do `dist/`, então a imagem não conseguia rodá-lo e as trilhas ficavam vazias. A correção manual (`railway ssh -s api -- pnpm exec prisma migrate deploy`) funcionou na imagem, sem openssl.

## Decisão
- A lógica do seed mora em `apps/api/src/seed/run-seed.ts` e entra no build. O entrypoint `src/main-seed.ts` vira `dist/main-seed.js` (`pnpm seed:prod`). O `prisma/seed/index.ts` continua para o `pnpm db:seed` local e para os e2e.
- O `railway.json` (só a api) define `deploy.preDeployCommand: "pnpm release"`, e o script `release` faz `prisma migrate deploy && pnpm seed:prod`. O schema do Railway aceita no máximo 1 item em `preDeployCommand` como array, por isso o encadeamento fica num script.
- O seed é idempotente e arquiva o que saiu do `content/` (ADR 0023). Falha em qualquer etapa impede a troca de versão.
- O seed do pré-deploy não pode travar por causa de dado externo: conflito do e-mail do admin com um aluno vira só log (`adminConflict: 'warn'` no `main-seed.ts`; o `db:seed` local segue lançando). Já senha de admin inválida e trilha que perderia todas as questões revisadas (conteúdo sem questões) falham o seed, pois são erro de configuração ou de conteúdo.
- O Dockerfile confere que `dist/main-seed.js` existe.

## Alternativas consideradas
- **Migrate e seed no `startCommand`:** cada reinício (e cada réplica) rodaria os dois, com risco de corrida e de a api demorar a abrir a porta. Rejeitada.
- **Rodar à mão depois de cada deploy:** foi o que quebrou a homolog. Rejeitada.
- **Instalar `tsx` na imagem de produção:** aumenta a imagem e a superfície só para rodar um script que o build já pode compilar. Rejeitada.
- **Pré-deploy também no `jobs`:** dois serviços migrando ao mesmo tempo. Rejeitada.

## Consequências
- Todo deploy da api sincroniza o `content/` e aplica migrations, sem passo humano.
- Migration destrutiva ou incompatível com a versão anterior ainda exige cuidado (expand/contract), pois a versão antiga segue no ar durante o pré-deploy.
- O seed roda a cada deploy: precisa continuar rápido e idempotente (há um e2e que garante isso).
- O pré-deploy precisa de `DATABASE_URL` no ambiente da api (já existe) e, para criar o admin, de `SEED_ADMIN_*`.
