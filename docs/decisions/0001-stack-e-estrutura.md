# 0001 — Stack e estrutura em camadas

- **Status:** aceita · 2026-12-07
- **Contexto:** hackathon de 6 dias, 3 pessoas. A IA é lenta e às vezes falha. As regras de nota e de assinatura precisam ser idênticas no front, na API e no worker.
- **Decisão:** monorepo pnpm com `apps/web` (Next.js App Router + Tailwind), `apps/api` (NestJS), `apps/worker` (fila pg-boss no Postgres), `packages/domain` (puro, sem IO), `packages/db` (Prisma/PostgreSQL, único ponto que fala com o banco) e `packages/integrations` (GitHub). Infra local com docker-compose (Postgres e Mailpit). Deploy só em planos gratuitos (ADR 0010): web na Vercel; api + worker num processo no Koyeb; Postgres no Neon.
- **Alternativas:** um app Next.js único (menos infra, mas a IA fica dentro do request); Next + Fastify (dois deploys sem ganho de separação para o worker); MongoDB (a regra "uma trilha por aluno" é mais natural com índice parcial e transações no Postgres).
- **Consequências:** mais infra no dia 1 (mitigada pelo deploy do esqueleto na Tarefa 2). Uma regra de lint garante que `packages/domain` não importe IO. O web não calcula nota.
