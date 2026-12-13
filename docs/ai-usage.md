# Uso de IA

Requisito do hackathon: IA **dentro do produto** e **no desenvolvimento**.

## 1. IA dentro do produto

Todas as chamadas rodam no processo `jobs` (ADR 0004), com saída estruturada validada por Zod. O provedor vem de `AI_PROVIDER` (ADR 0027): `gemini` (padrão, free tier, `AI_MODEL=gemini-flash-latest`, effort vira `thinkingLevel`) ou `anthropic` (`AI_MODEL=claude-opus-5-5`, adaptive thinking). Cada avaliação grava `aiModel` e `rubricVersion`.

| Tarefa | Prompt | Effort | Saída (schema em `packages/shared/src/ai-schemas/`) | Onde aparece |
|---|---|---|---|---|
| Checagem de entendimento | `comprehension.v1` | low | `{ level 1–5, feedback }` | aula |
| Code review do desafio | `practical-review.v1` | high | `{ rubric (5 × 0–5), comments, skills, decisionPoints }` | resultado do prático, `/verify` (habilidades) |
| Pergunta da entrevista | `interview-question.v1` | medium | `{ question, refersTo }` | entrevista |
| Avaliação da resposta | `interview-score.v1` | medium | `{ rubric (3 × 0–5), consistencyFlag, note }` | nota da entrevista, sinal `inconsistency` |
| Geração das questões da prova | `question-gen.v1` | high | `{ questions[20] }` | seed (revisado por humano) |

**Salvaguardas:** o conteúdo do aluno vai em `<student_submission>` como dado; uma saída fora do schema não vira nota; recusa ou falha → até 3 tentativas → `FAILED_AI` com retry; `AI_MODE=mock` para testes e plano B.

## 2. IA no desenvolvimento

> A atualizar durante o projeto com o que de fato aconteceu (P24).

| Etapa | Como usamos | Evidência |
|---|---|---|
| Ideia e design | brainstorming estruturado com Claude Code; um agente revisor leu o design como quem vai implementar e levantou lacunas | `superpowers/specs/` |
| Plano | plano TDD com interfaces e testes por tarefa | `superpowers/plans/` |
| Implementação | agentes por área: `backend-engineer` (api, worker, packages) e `frontend-engineer` (web) | commits com `Co-Authored-By` |
| Testes | testes gerados a partir das regras do spec e revisados por humanos | `*.test.ts`, `*.e2e-spec.ts`, `e2e/` |
| Revisão | `security-auditor` + `/security-review` em cada PR; `reviewer` de integração | PRs |
| Conteúdo | questões da prova geradas por IA e revisadas por humano | `content/<trilha>/questoes.json` (`reviewed: true`) |
