# Time e divisão do trabalho

O trabalho é dividido **por feature (fatia vertical)**. Cada pessoa é dona de features completas: domínio, API, jobs, telas e testes, incluindo o E2E da própria feature. Também roda os próprios agentes nas suas tarefas:
- `backend-engineer` nos arquivos de servidor;
- `frontend-engineer` nos arquivos de tela;
- em sequência, nunca os dois no mesmo arquivo.

**Cada arquivo tem um dono.** Quem não é dono só mexe nele por um PR pequeno, revisado pelo dono. Quem é quem pode ser trocado: basta atualizar esta página e o `backlog.md`.

## Pessoas e features

| | Pessoa | Features | Trilha de conteúdo |
|---|---|---|---|
| **A** | Danilo | **F0 Fundação** (D1–D2) · **F6 Certificado e Verificação** · F8 Entrega (lidera) | Data Engineer |
| **B** | Matheus | **F1 Conta** · **F2 Aprendizagem** (trilhas, matrícula, aulas, checagem, integridade) · **F3 IA live + questões** | AI Engineer |
| **C** | Nycolas | **F4 Avaliação** (nota, prova, prático, entrevista) · **F5 Resultado** | Full Stack Engineer |

O que cada feature entrega, as tarefas e a agenda estão no plano: `superpowers/plans/2026-12-07-certificacao-mvp.md` §Features e donos.

## Por que as tarefas são independentes

A **F0** (A, até o D2 às 12 h) entrega tudo o que mais de uma feature usaria:
- contratos (DTOs, filas, schemas de IA, transições);
- schema **completo** do banco com migrations (`apps/api/prisma`);
- `app.module.ts` e o registro de processors com stubs;
- **factories de teste** (`createEnrollment`, `completeAllLessons`, `createCompletedAssessment`…);
- `AiService` em modo mock;
- a base do web (layout, design system, `api()`, `pollUntil`).

Depois disso:
- **Testes de API e jobs** montam o estado anterior com as factories. A prova (C) não precisa que as aulas (B) estejam prontas.
- **Testes de tela** usam `page.route` com respostas que seguem os DTOs.
- **IA:** C escreve os processors de jobs contra a interface do `AiService`. Quando B liga o modo live, nada muda para C.
- **Liberação:** a finalização (C) chama `createRelease(tx, enrollmentId)`; a liberação e a emissão (A) ficam em `apps/api/src/certificates/`. A assinatura da função é contrato (stub na F0).
- Só a **T23 (jornada completa)** precisa de tudo pronto, e ela fica para o D5.

## Mapa de donos por caminho

| Caminho | Dono |
|---|---|
| raiz (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig*`, `eslint*`, `docker-compose.yml`, `.env.example`, `.github/`, `README.md`, `CONTEXT.md`, `CLAUDE.md`) | A (regra nova no `CONTEXT.md` → ADR nova junto) |
| `apps/api/{prisma/**,Dockerfile,scripts/keys-generate.ts,scripts/content-check.ts,test/factories.ts,test/setup.ts}` | A |
| `apps/api/src/{main.ts,main-jobs.ts,app.module.ts,jobs.module.ts,common/**,content/**,certificates/**,verify/**,admin/**}` (inclui `certificates/release.service.ts`) | A |
| `apps/api/src/jobs/{queues.ts,processors/index.ts}` | A |
| `apps/api/src/{auth,trails,enrollments,lessons,integrity}/**` | B |
| `apps/api/src/jobs/ai/{ai.service.ts,wrap.ts}`, `jobs/ai/prompts/{comprehension,question-gen}.v1.md`, `jobs/ai/fixtures/{comprehension,question-gen}.json`, `jobs/processors/comprehension.ts`, `scripts/gen-questions.ts` | B (A cria o `ai.service.ts` mock na F0) |
| `apps/api/src/{assessments,finalize}/**` (inclui `variant-seed.ts` e `github.client.ts`) | C |
| `apps/api/src/jobs/ai/prompts/{practical-review,interview-*}.v1.md`, `jobs/ai/fixtures/{practical-review,interview-*}.json`, `jobs/processors/{practical-review,interview-advance}.ts` | C |
| `packages/shared/src/{public-code,canonical-json,payload,content,queues,transitions}.ts`, `dto/{auth,verify}.ts` | A |
| `packages/shared/src/integrity.ts`, `ai-schemas/{comprehension,questions}.ts`, `dto/{enrollment,integrity}.ts` | B |
| `packages/shared/src/{score,exam-variant,repo}.ts`, `ai-schemas/{practical,interview}.ts`, `dto/{assessment,result}.ts` | C |
| `apps/web/{next.config.ts,playwright.config.ts,src/middleware.ts}`, `src/app/{layout.tsx,globals.css,page.tsx}`, `src/components/ui/**`, `src/lib/{api,poll}.ts` | A |
| `apps/web/src/app/verify/**`, `src/app/certificado/liberar/**`, `src/components/certificate/**`, `src/lib/verify-signature.ts`, `e2e/{verify,jornada-completa}.spec.ts` | A |
| `apps/web/src/app/{(auth),trilhas,painel,aulas}/**`, `src/components/lesson/**`, `src/lib/integrity/**`, `e2e/{auth,aulas,trilhas}.spec.ts` | B |
| `apps/web/src/app/{avaliacao,resultado}/**`, `src/components/assessment/**`, `e2e/{avaliacao,resultado}.spec.ts` | C |
| `content/data-engineer/**` | A |
| `content/ai-engineer/**` | B |
| `content/full-stack-engineer/**` | C |
| `docs/**` | quem muda a decisão (uma ADR nova não conflita) |

Os testes ficam ao lado do código e têm o mesmo dono. **Exceção:** os testes de `packages/shared` ficam em `packages/shared/test/`, espelhando `src/` (ADR 0011); o dono do arquivo testado é o dono do teste. Os `apps/api/test/<feature>.e2e-spec.ts` são do dono da feature.

## Regras anti-conflito

1. **F0 primeiro.** Ninguém cria arquivo compartilhado: se algo parece compartilhado e não está no mapa, peça para A colocar na F0 ou em um PR de contrato.
2. **Sem barril.** Nada de `index.ts` que reexporta tudo. Importem por subpath: `@cp/shared/score`.
3. **Migrations só pela A.** Precisa de um campo novo? Peça para A, que cria a migration num PR próprio, que entra antes.
4. **Dependência nova:** um PR só com ela (e o lockfile), com a justificativa (nome, mantenedor, downloads, alternativa). Os outros fazem rebase logo depois.
5. **Mudar um contrato de outra pessoa:** um PR mínimo só do contrato, revisado pelo dono, com merge rápido.
6. **PRs pequenos:** um item do backlog (`Pnn`) por PR, com merge no mesmo dia.
7. **Agentes:** cada pessoa roda os seus só nos arquivos de que é dona. Antes de pedir uma tarefa ao agente, passe o trecho da tarefa no plano, `CONTEXT.md` e esta página.

## Git

- Branch: `<a|b|c>/<Pnn>-<slug-curto>`, por exemplo `c/p12-prova-variante`. **Nunca** commit direto em `main`.
- Antes do PR: `git fetch && git rebase origin/main`, depois `pnpm lint && pnpm typecheck && pnpm test`.
- Merge: **squash**, com CI verde e 1 aprovação de outra pessoa. Quem abriu faz o merge.
- Commits em Conventional Commits, em pt-BR, com a linha `Co-Authored-By` quando um agente participou.
- Conflito no lockfile: não resolva à mão. Aceite o de `main` e rode `pnpm install`.

## Ritmo

- **09:00**, 10 minutos: o que mergeei, o que entra hoje e o que me bloqueia.
- **18:00:** cada um mergeia o que estiver verde e A roda o deploy de `main`.
- **D6:** revisão cruzada de conteúdo (B revisa Data Eng., C revisa AI Eng., A revisa Full Stack) e ensaio da demo.
