# Time e divisão do trabalho

O trabalho é dividido **por feature (fatia vertical)**. Cada pessoa é dona de features completas: domínio, API, worker, telas e testes, incluindo o E2E da própria feature. Também roda os próprios agentes nas suas tarefas:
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
- schema **completo** do banco com migrations;
- `app.module.ts` e o registro de processors com stubs;
- **factories de teste** (`createEnrollment`, `completeAllLessons`, `createCompletedAssessment`…);
- `AiService` em modo mock;
- a base do web (layout, design system, `api()`, `pollUntil`).

Depois disso:
- **Testes de API e worker** montam o estado anterior com as factories. A prova (C) não precisa que as aulas (B) estejam prontas.
- **Testes de tela** usam `page.route` com respostas que seguem os DTOs.
- **IA:** C escreve os processors contra a interface do `AiService`. Quando B liga o modo live, nada muda para C.
- **Emissão:** a finalização (C) só enfileira `certificate.issue`; a emissão (A) consome o job. O formato do job é contrato.
- Só a **T23 (jornada completa)** precisa de tudo pronto, e ela fica para o D5.

## Mapa de donos por caminho

| Caminho | Dono |
|---|---|
| raiz (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig*`, `eslint*`, `docker-compose.yml`, `.env.example`, `.github/`) | A |
| `packages/db/**` (schema, **migrations**, seed, transições, `testing/factories.ts`) · `packages/catalog/**` | A |
| `packages/domain/src/{public-code,canonical-json,payload,content,queues,transitions}.ts`, `node/signing.ts`, `dto/{auth,verify}.ts` | A |
| `packages/domain/src/integrity.ts`, `ai-schemas/{comprehension,questions}.ts`, `dto/{enrollment,integrity}.ts` | B |
| `packages/domain/src/{score,exam-variant,repo}.ts`, `node/variant-seed.ts`, `ai-schemas/{practical,interview}.ts`, `dto/{assessment,result}.ts` | C |
| `packages/integrations/**` (GitHub) | C |
| `apps/api/src/{main.ts,app.module.ts,common/**,verify/**,certificates/**,admin/**}` | A |
| `apps/api/src/{auth,trails,enrollments,lessons,integrity}/**` | B |
| `apps/api/src/{assessments,finalize}/**` | C |
| `apps/worker/src/{main.ts,queues.ts,processors/index.ts,signing-key.ts,certificate/**,processors/certificate-issue.ts}` | A |
| `apps/worker/src/ai/{ai.service.ts,wrap.ts}`, `ai/prompts/{comprehension,question-gen}.v1.md`, `ai/fixtures/{comprehension,question-gen}.json`, `processors/comprehension.ts`, `scripts/**` | B (A cria o `ai.service.ts` mock na F0) |
| `apps/worker/src/ai/prompts/{practical-review,interview-*}.v1.md`, `ai/fixtures/{practical-review,interview-*}.json`, `processors/{practical-review,interview-advance}.ts` | C |
| `apps/web/{next.config.ts,playwright.config.ts,src/middleware.ts}`, `src/app/{layout.tsx,globals.css,page.tsx}`, `src/components/ui/**`, `src/lib/{api,poll}.ts` | A |
| `apps/web/src/app/verify/**`, `src/components/certificate/**`, `src/lib/verify-signature.ts`, `e2e/{verify,jornada-completa}.spec.ts` | A |
| `apps/web/src/app/{(auth),trilhas,painel,aulas}/**`, `src/components/lesson/**`, `src/lib/integrity/**`, `e2e/{auth,aulas,trilhas}.spec.ts` | B |
| `apps/web/src/app/{avaliacao,resultado}/**`, `src/components/assessment/**`, `e2e/{avaliacao,resultado}.spec.ts` | C |
| `content/data-engineer/**`, `challenges/data-engineer/**` | A |
| `content/ai-engineer/**`, `challenges/ai-engineer/**` | B |
| `content/full-stack-engineer/**`, `challenges/full-stack-engineer/**` | C |
| `docs/**` | quem muda a decisão (uma ADR nova não conflita) |

Os testes ficam ao lado do código e têm o mesmo dono. Os `apps/api/test/<feature>.e2e-spec.ts` são do dono da feature.

## Regras anti-conflito

1. **F0 primeiro.** Ninguém cria arquivo compartilhado: se algo parece compartilhado e não está no mapa, peça para A colocar na F0 ou em um PR de contrato.
2. **Sem barril.** Nada de `index.ts` que reexporta tudo. Importem por subpath: `@cp/domain/score`.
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
