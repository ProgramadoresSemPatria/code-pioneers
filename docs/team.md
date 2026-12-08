# Time e divisão do trabalho

Três pessoas, três áreas. **Cada pasta tem um dono.** Quem não é dono só mexe nela por um PR pequeno, revisado pelo dono. Quem é quem pode ser trocado: basta atualizar esta tabela e o `backlog.md`.

## Pessoas e áreas

| | Pessoa | Área | Trilha de conteúdo | Agentes que usa |
|---|---|---|---|---|
| **A** | Danilo | Plataforma e certificado: monorepo, contratos, banco, auth, emissão, `/verify`, deploy | Data Engineer | backend-engineer |
| **B** | Matheus | Avaliação e IA: nota, variante, matrícula, aulas, prova, prático, entrevista, integridade, finalização | AI Engineer | backend-engineer |
| **C** | Nycolas | Web: todas as telas, `/verify` visual, E2E | Full Stack Engineer | frontend-engineer |

Todos: security-auditor no próprio PR e reviewer ao fechar o dia.

## Mapa de donos por caminho

| Caminho | Dono |
|---|---|
| raiz (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig*`, `eslint*`, `docker-compose.yml`, `.env.example`, `.github/`) | A |
| `packages/db/**` (schema, **migrations**, seed, transições) | A |
| `packages/catalog/**` | A |
| `packages/domain/src/{public-code,canonical-json,payload,content,queues,transitions}.ts`, `node/signing.ts`, `dto/{auth,verify}.ts` | A |
| `packages/domain/src/{score,exam-variant,integrity,repo,ai-schemas}.ts`, `node/variant-seed.ts`, `dto/{enrollment,assessment,integrity}.ts` | B |
| `packages/integrations/**` | B |
| `apps/api/src/{main.ts,app.module.ts,common/**,auth/**,verify/**,admin/**}` | A |
| `apps/api/src/{trails,enrollments,lessons,assessments,integrity}/**` | B |
| `apps/worker/src/{main.ts,queues.ts,processors/index.ts,signing-key.ts,certificate/**,processors/certificate-issue.ts}` | A |
| `apps/worker/src/{ai/**,processors/comprehension.ts,processors/practical-review.ts,processors/interview-advance.ts}`, `apps/worker/scripts/**` | B |
| `apps/web/**` | C |
| `content/data-engineer/**`, `challenges/data-engineer/**` | A |
| `content/ai-engineer/**`, `challenges/ai-engineer/**` | B |
| `content/full-stack-engineer/**`, `challenges/full-stack-engineer/**` | C |
| `docs/**` | quem muda a decisão (uma ADR nova não conflita) |

Os testes ficam ao lado do código e têm o mesmo dono. Os `apps/api/test/<feature>.e2e-spec.ts` são do dono da feature.

## Como evitar conflitos

1. **Contratos primeiro.** A entrega a T1 e a T1B no D1 até o meio-dia, com todas as dependências, os schemas de DTO, o `app.module.ts` com todos os módulos e o registro dos processors. A partir daí, cada um só **cria** arquivos ou edita os **seus**.
2. **Sem barril.** Nada de `index.ts` que reexporta tudo. Importem por subpath: `@cp/domain/score`.
3. **Migrations só pela A.** Precisa de um campo novo? Abra uma issue ou mande uma mensagem; A cria a migration num PR próprio, que entra antes.
4. **Dependência nova:** um PR só com ela (e o lockfile), com a justificativa (nome, mantenedor, downloads, alternativa). Os outros fazem rebase logo depois.
5. **Mudar um contrato de outra pessoa:** um PR mínimo só do contrato, revisado pelo dono, com merge rápido.
6. **PRs pequenos:** um item do backlog (`Pnn`) por PR, com merge no mesmo dia.

## Git

- Branch: `<a|b|c>/<Pnn>-<slug-curto>`, por exemplo `b/p12-prova-variante`. **Nunca** commit direto em `main`.
- Antes de abrir o PR: `git fetch && git rebase origin/main`, depois `pnpm lint && pnpm typecheck && pnpm test`.
- Merge: **squash**, com CI verde e 1 aprovação de outra pessoa. Quem abriu faz o merge.
- Commits em Conventional Commits, em pt-BR, com a linha `Co-Authored-By` quando um agente participou.
- Conflito no lockfile: não resolva à mão. Aceite o de `main` e rode `pnpm install`.

## Ritmo

- **09:00**, 10 minutos: o que mergeei, o que entra hoje e o que me bloqueia.
- **18:00:** cada um mergeia o que estiver verde e A roda o deploy de `main`.
- **D6:** revisão cruzada de conteúdo (B revisa Data Eng., C revisa AI Eng., A revisa Full Stack) e ensaio da demo.

A agenda por dia está no plano (`superpowers/plans/2026-12-07-certificacao-mvp.md` §Agenda).
