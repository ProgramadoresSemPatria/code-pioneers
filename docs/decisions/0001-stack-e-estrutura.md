# 0001 — Stack e estrutura em camadas

- **Status:** aceita · 2026-12-07
- **Contexto:** hackathon de 6 dias, 3 pessoas. A IA é lenta e às vezes falha. As regras de nota e de assinatura precisam ser idênticas no front e na API (incluindo os jobs).
- **Decisão:** monorepo pnpm com **2 apps e 1 pacote**:
  - `apps/web`: Next.js App Router + Tailwind.
  - `apps/api`: NestJS + Prisma/PostgreSQL. Concentra HTTP, banco, conteúdo e **jobs** BullMQ (`src/jobs`). É uma imagem só, com 2 processos: `api` e `jobs`.
  - `packages/shared`: regras puras e contratos Zod.
  
  O conteúdo fica em `content/<trilha>/`. Infra local com docker-compose (Postgres, Redis, Mailpit). Na revisão de 2026-12-07, o worker como app separado, `packages/db`, `packages/catalog`, `packages/integrations` e S3/MinIO foram removidos para reduzir complexidade. Deploy: web na Vercel; serviços `api` e `jobs` (mesma imagem), Postgres e Redis no Railway ou Fly.
- **Alternativas:** um app Next.js único (menos infra, mas a IA fica dentro do request); Next + Fastify (dois deploys sem ganho de separação para o worker); MongoDB (a regra "uma trilha por aluno" é mais natural com índice parcial e transações no Postgres).
- **Consequências:** mais infra no dia 1 (mitigada pelo deploy do esqueleto na Tarefa 2). `packages/shared` não usa `node:*`, banco nem rede (roda no navegador). O web não calcula nota.
