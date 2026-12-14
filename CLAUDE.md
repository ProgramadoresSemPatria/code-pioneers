# CLAUDE.md — instruções para o agente neste repositório

Leia antes de qualquer tarefa: este arquivo, `CONTEXT.md` (domínio e regras) e o trecho da sua tarefa no plano (`docs/superpowers/plans/2026-12-07-certificacao-mvp.md`). O dono de cada arquivo está em `docs/team.md`.

## Comandos

| Comando | O que faz |
|---|---|
| `pnpm install` | instala dependências (não adicione nenhuma sem justificar; ver "Não mexer") |
| `docker compose up -d` | Postgres e Redis locais |
| `pnpm db:migrate` · `pnpm db:seed` | aplica as migrations · carrega as 3 trilhas de `content/` |
| `pnpm dev` | web :3000, api :4000 e processo de jobs, em modo watch |
| `pnpm test` | testes unitários (Vitest) |
| `pnpm test:e2e` | testes da API (Supertest + Postgres de teste) |
| `pnpm e2e` | Playwright em 1440/768/390 + axe, com API falsa (sem banco) |
| `pnpm e2e:stack` | jornada completa e smoke das trilhas na stack real, nos 3 tamanhos (precisa do `docker compose up -d`) |
| `pnpm lint` · `pnpm typecheck` | qualidade |
| `pnpm content:check [--trail <slug>] [--require-complete]` | valida aulas, questões e desafio |
| `pnpm --filter api gen:questions --trail <slug>` | gera questões com IA (exige revisão humana) |
| `pnpm keys:generate` | **imprime** um par Ed25519; quem cola no `.env` é o humano |

**Pronto =** `pnpm lint && pnpm typecheck && pnpm test` verdes (e `pnpm test:e2e` / `pnpm e2e` / `pnpm e2e:stack` quando a tarefa mexe em API ou tela).

## Estrutura

```
apps/web/          Next.js: telas e /verify. Não calcula nota.
apps/api/          NestJS + Prisma. Uma imagem, 2 processos:
  src/main.ts        processo api (HTTP)
  src/main-jobs.ts   processo jobs (BullMQ: IA e emissão)
  src/<feature>/     auth, trails, enrollments, lessons, assessments, finalize, integrity, certificates, verify, admin
  src/jobs/          processors/, ai/ (prompts versionados + fixtures), certificate/
  src/content/       ContentService (lê content/)
  prisma/            schema, migrations, seed
  scripts/           gen-questions, keys-generate, content-check
  test/              *.e2e-spec.ts, factories.ts
packages/shared/   regras puras e contratos Zod (nota, código, payload, variante, integridade, transições, DTOs)
content/<trilha>/  trail.json, aulas/*.md, questoes.json, desafio.md, rubrica.md, amostras/
docs/              adr/, architecture, team, backlog, product, ai-usage, superpowers/ (design + plano)
```

## Convenções
- TypeScript strict. Toda entrada validada com Zod; os schemas ficam em `@cp/shared/dto/*`.
- **Sem barril:** importe por subpath (`@cp/shared/score`), nunca um `index.ts` que reexporta tudo.
- `packages/shared` é puro: sem `node:*`, banco nem rede (roda no navegador).
- A API **nunca chama a IA** dentro do request: grava o estado, enfileira o job e devolve 202; o front faz polling.
- Toda saída da IA passa por um schema Zod. O conteúdo do aluno vai em `<student_submission>`, como dado.
- Mudou um prompt? Crie `<tarefa>.v2.md`; não edite o `v1`.
- Status só muda depois de `assertTransition(...)`.
- Erros da API: `{ "error": { "code": "CODIGO", "message": "…" } }`, com `details` opcional (só escalares preenchidos no servidor, ex.: `remainingAttempts`; ADR 0024). Recurso de outro aluno → **404**.
- Testes primeiro (TDD), ao lado do código (**exceção:** `packages/shared` guarda os testes em `packages/shared/test/`, espelhando `src/`, ADR 0011); testes de API e jobs montam o estado com `apps/api/test/factories.ts`.
- Textos da interface em pt-BR. UI: Playwright nos 3 tamanhos + axe sem violações `serious`/`critical`.
- Commits em Conventional Commits, em pt-BR.
- Branch `<a|b|c>/<Pnn>-<slug>`, PR pequeno, squash merge. **Nunca** commit em `main`.
- Decisão nova ou regra que muda → nova ADR em `docs/adr/` (Contexto → Decisão → Alternativas → Consequências).

## Não mexer
- **`.env` e qualquer segredo:** não leia nem escreva. Só `.env.example`, sem valores reais.
- **Arquivos de outra pessoa** (ver `docs/team.md`): só por PR pequeno, revisado pelo dono.
- **`apps/api/prisma/migrations/`:** só o dono da Fundação (A) cria migrations.
- **`pnpm-lock.yaml` e dependências:** nada novo sem justificar no PR (nome, mantenedor, downloads, alternativa), num PR só disso.
- **`content/*/questoes.json`:** questões com `reviewed: true` só mudam com revisão humana.
- **Prompts `*.v1.md` já usados:** crie uma nova versão em vez de editar.
- **Testes existentes:** nunca altere um teste para "fazer passar" sem avisar e justificar.
- **Checagens de segurança, CSP, lint e testes:** nunca desabilite.
- **Gabarito, seed da variante e chave privada:** nunca envie ao navegador nem registre em log.
- **Token e código de liberação do certificado:** só aparecem uma vez ao aluno; no banco, só o hash; nunca em log.
- **Código do candidato:** só leia; nunca execute.
