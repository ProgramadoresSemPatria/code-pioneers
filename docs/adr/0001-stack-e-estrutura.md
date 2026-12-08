# 0001 — Stack e estrutura (2 apps + 1 pacote)

- **Status:** aceita · 2026-12-07

## Contexto
Hackathon de 6 dias e 3 pessoas. A IA é lenta e às vezes falha, então não pode rodar dentro do request. As regras de nota e de assinatura precisam ser idênticas no front e na API. O brief do time pede Next.js, NestJS, Prisma/PostgreSQL e Redis/BullMQ.

## Decisão
Monorepo pnpm com **2 apps e 1 pacote**:

| Peça | Papel |
|---|---|
| `apps/web` | Next.js (App Router) + Tailwind: telas e `/verify` |
| `apps/api` | NestJS + Prisma: HTTP, banco, conteúdo e **jobs** BullMQ. Uma imagem, 2 processos: `api` (`pnpm start`) e `jobs` (`pnpm start:jobs`) |
| `packages/shared` | regras puras e contratos Zod; roda no navegador e no Node |

O conteúdo das trilhas fica em `content/<trilha>/`. Infra local: docker-compose com Postgres, Redis e Mailpit. Deploy: web na Vercel; serviços `api` e `jobs`, Postgres e Redis no Railway ou Fly.

## Alternativas consideradas
- **Um app Next.js único:** menos infra, mas a IA ficaria dentro do request e o brief pede NestJS.
- **Next + Fastify:** dois deploys sem ganho real.
- **Worker como app separado, com `packages/db`, `catalog` e `integrations`:** era a versão anterior; foi descartada na revisão de 2026-12-07 por ter fronteiras demais para 6 dias.
- **MongoDB:** a regra "uma trilha por aluno" é mais simples com índice parcial e transações no Postgres.

## Consequências
- Uma imagem só e menos pacotes para configurar.
- `api` e `jobs` escalam e caem de forma independente.
- `packages/shared` não pode usar `node:*`, banco nem rede.
- O web não calcula nota: só exibe.
