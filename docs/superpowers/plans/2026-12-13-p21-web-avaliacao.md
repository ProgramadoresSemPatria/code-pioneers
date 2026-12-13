# P21 · Web: prova, desafio prático e entrevista: plano de implementação

> **Para agentes:** use superpowers:executing-plans. Os passos usam checkbox (`- [ ]`).

**Objetivo:** as três telas de avaliação em `apps/web` (`/avaliacao/prova`, `/avaliacao/pratico`, `/avaliacao/entrevista`), cada uma com o estado inicial vindo de `GET /enrollments/me`.

**Arquitetura:** o mesmo padrão da P20: `page.tsx` server (só `metadata`) + `*View.tsx` cliente. Toda chamada passa por `api()` com schema Zod de `@cp/shared/dto/*`; o polling usa `pollUntil` (`src/lib/poll.ts`). A lógica com regra vive em módulos puros testados no Vitest (`src/lib/assessment/`); as telas são cobertas pelo Playwright com a API mockada, e as respostas mockadas são validadas pelos schemas da API na fixture.

**Spec:** "Tarefa 21" de `2026-12-07-certificacao-mvp.md` e o contrato da entrevista da PR #39 (na `dev` as rotas respondem 501; a P21 usa mocks).

## Decisões

1. **Prova com início explícito.** `POST /assessments/exam/start` cria a prova e começa a valer o tempo: por isso há o botão "Começar a prova" (ou "Continuar a prova", que é idempotente). Prova `COMPLETED` no painel → `GET /assessments/:id` e mostra a nota, sem chamar o `start`.
2. **`timeSpentMs` por questão** com `createQuestionTimer` (relógio injetado): só corre com a questão na tela, acumula ao voltar, não conta a revisão.
3. **Duplo clique:** `useRef` síncrono em `send()` + `loading` no botão. Só se envia com todas as questões respondidas (a revisão lista as pendentes).
4. **"Você acertou X de Y"** vem do `POST submit`. Se a prova já estava concluída, o painel só tem a nota: acertos = `score / maxScore × 10` (a prova tem sempre 10 questões), com a nota em pontos ao lado.
5. **Prático:** a URL passa por `parseGithubUrl` (`@cp/shared/repo`) antes de qualquer chamada. Erros: 422 "Repositório não encontrado ou privado"; 409 `PRACTICAL_ALREADY_SUBMITTED` retoma (relê o painel e faz polling); 409 `EXAM_PENDING` pede a prova; 429 `DAILY_LIMIT`, 502 e 503 com mensagens próprias. `FAILED_AI` → "Tentar de novo" (`POST :id/retry`).
6. **Amostras** viram `<a download href="/api/trails/…">` (proxy do web); só caminhos `/trails/…` são aceitos.
7. **Entrevista:** `deriveInterview` (puro) decide `preparing | reading | ready | completed | failed` pelo status e pelo último turno. Campo `disabled` em `preparing`/`reading`; histórico em `role="log"` com `aria-live="polite"`; contador "Pergunta n de 5" = turnos da IA. `COMPLETED` → "Ver resultado" (`/resultado`, T22a). `useIntegrityCapture` com o `assessmentId` no campo de resposta e na prova.
8. Sem animação nova (só o `Reveal` existente); sem estilo ou script inline novo (CSP intacta).

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/lib/assessment/question-timer.ts` (+ test) | tempo por questão |
| `src/lib/assessment/interview-state.ts` (+ test) | estado da entrevista |
| `src/lib/assessment/practical.ts` (+ test) | URL, mensagens de erro, rubrica, acertos |
| `src/components/assessment/{AssessmentShell,useAuthRedirect}` | casca, etapas, 401 → login |
| `src/components/assessment/ExamRunner.tsx` | questão a questão, revisão, confirmação |
| `src/components/assessment/{PracticalFlow,PracticalForm,PracticalReview}.tsx` | enunciado, envio, polling, resultado |
| `src/components/assessment/InterviewChat.tsx` | chat e polling |
| `src/app/avaliacao/{prova,pratico,entrevista}/` | páginas e views |
| `e2e/fixtures/avaliacao.ts`, `e2e/avaliacao.spec.ts` | mocks validados por Zod e E2E + axe |

## Passos

- [x] **1. Testes primeiro:** Vitest dos módulos puros; `e2e/avaliacao.spec.ts` (7 cenários da prova, 12 do prático, 7 da entrevista + 401) falhando antes da implementação.
- [x] **2. Implementar** módulos, componentes e páginas até passar.
- [x] **3. Verificar:** `pnpm lint && pnpm typecheck && pnpm test`; `E2E_PORT=3107 pnpm e2e` nos 3 viewports, axe sem `serious`/`critical`; screenshots em 1440 e 390.
- [x] **4. Commit** `feat(web): telas da prova, do desafio prático e da entrevista`.

## Pendências

- Trocar os mocks da entrevista pela API real quando a PR #39 chegar à `dev` (contrato: `start`, `turn`, `GET /assessments/:id` com `turns`).
- `/resultado` (T22a) ainda não existe: "Ver resultado" aponta para ela.
