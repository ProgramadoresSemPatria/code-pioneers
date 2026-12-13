# 0023 — Arquivamento de aula e módulo removidos do trail.json

- **Status:** aceita · 2026-12-12 · fecha a issue #10

## Contexto
O seed apagava (`deleteMany`) as aulas e os módulos que saíam do `trail.json`. `LessonProgress` e `ComprehensionCheck` têm `onDelete: Cascade` para `Lesson`, então rodar `pnpm db:seed` com alunos ativos apagava o progresso e as checagens deles. A nota de acompanhamento e o certificado dependem desses dados.

## Decisão
- `Lesson.archivedAt` e `Module.archivedAt` (`DateTime?`, migration `20261212160000_lesson_module_archived_at`). Nulo = ativo.
- **Seed:** o que saiu do `trail.json` recebe `archivedAt = now()`, só se ainda estiver nulo (a data do primeiro arquivamento fica). O que volta ao `trail.json` (mesma `key`) é desarquivado no upsert (`archivedAt: null`). O seed nunca apaga aula, módulo, progresso nem checagem.
- **Leituras da trilha atual ignoram arquivados**, com os filtros de `apps/api/src/common/active-content.ts` (`ACTIVE_MODULE`, `ACTIVE_LESSON`, `ACTIVE_LESSON_IN_MODULE`): visão geral e estado dos módulos, acesso à aula, `allLessonsDone` da prova, nota de acompanhamento da finalização e do certificado. Uma aula só é ativa se ela e o módulo dela não estão arquivados.
- **Acesso:** aula arquivada responde 404 `NOT_FOUND` (leitura, progresso e checagem), igual a uma aula inexistente.
- **Certificado (P17):** `totalLessons`, aulas concluídas e média de IA passam a contar só aulas ativas (antes, o progresso era contado sem filtro e limitado por `Math.min`).
- **Checagem pendente de aula arquivada:** o processor `comprehension.evaluate` marca `FAILED_AI` sem chamar a IA nem ler o conteúdo (mesmo caminho da matrícula finalizada, ADR 0019). A aula não conta para a nota e o arquivo pode já ter saído de `content/`.
- **Pré-requisito de módulo:** o seed recalcula `unlockRequiresModuleId` a cada execução a partir dos módulos que continuam no `trail.json`, então um módulo ativo nunca aponta para um arquivado. Se o primeiro módulo sai, o seguinte fica sem pré-requisito.
- **Questões:** `Question.moduleId` de módulo arquivado vira `null` no seed (a chave do módulo some do mapa) e o pool da prova filtra por trilha e `reviewed`, não por módulo. Nada muda.
- Sem índice novo: as tabelas têm dezenas de linhas e os filtros já passam por `trailId`/`moduleId`.

## Alternativas consideradas
- **Opção B, recusar a exclusão** quando houver progresso ou checagem: o seed falharia e o conteúdo precisaria de intervenção manual no banco para sair do ar. Não cobre o caso de remover de propósito. Rejeitada.
- **Flag booleana `active`:** perde a data e o histórico de quando saiu. Rejeitada.
- **Trocar `onDelete: Cascade` por `Restrict`:** impede o estrago, mas o seed passaria a falhar na exclusão (igual à opção B).

## Consequências
- Todo código novo que lê aulas ou módulos "da trilha" precisa usar `active-content.ts`; consultas pelo id do histórico do aluno (ex.: `GET /comprehension/:checkId`) continuam livres.
- O banco acumula aulas arquivadas. Se algum dia for preciso limpar, será uma tarefa explícita, fora do seed.
- Aluno que concluiu uma aula que depois foi arquivada deixa de ter essa aula na nota; se ela voltar ao `trail.json`, volta a contar.
- A nota de acompanhamento pode mudar para matrículas ainda não finalizadas quando o conteúdo muda; matrículas já certificadas têm a nota assinada e não são recalculadas.
