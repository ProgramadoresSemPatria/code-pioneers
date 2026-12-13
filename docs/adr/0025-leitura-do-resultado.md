# 0025 — Leitura do resultado por GET /enrollments/me/result

- **Status:** aceita · 2026-12-13 · revisão da PR #42

## Contexto
A tela de resultado precisa mostrar nota, nível, etapas reprovadas e o código do certificado. Até aqui só o `POST /enrollments/:id/finalize` devolvia esses números. Chamá-lo ao abrir a tela seria usar uma escrita para ler: ele muda o status, grava `finishedAt` e cria a liberação do certificado. Num aluno ainda em avaliação, abrir a página finalizaria a matrícula sem o aluno ter pedido. A nota final também não é gravada: só `Certificate` guarda uma cópia, e só depois da emissão.

## Decisão
- **`GET /enrollments/me/result`**, só leitura, sem efeito colateral (sem transição, sem liberação, sem escrita). `JwtGuard`, throttle de 60/min como as outras rotas de `/enrollments`, `Cache-Control: no-store` (o `noStore` já cobre `/enrollments/*`).
- **Seleção da matrícula:**
  1. Com matrícula ativa (`ACTIVE_STATUSES`): `APPROVED`/`CERTIFIED` → ela; `IN_PROGRESS`/`ASSESSING` → 404 `NO_RESULT`. Uma reprovação antiga nunca aparece como resultado atual de quem recomeçou.
  2. Sem ativa: a `FAILED` mais recente (`finishedAt desc`, depois `startedAt desc` e `id desc`).
  3. Sem nenhuma: 404 `NO_RESULT`.
- **A nota é recalculada, não lida.** `computeResult` (`apps/api/src/finalize/compute-result.ts`) foi extraída do finalize e é a mesma função nos dois caminhos, então os números não divergem.
- **Resposta** (`resultViewSchema`, `@cp/shared/dto/result`, `strictObject`): `enrollmentId`, `status` (`APPROVED|CERTIFIED|FAILED`), `trail {slug,name}`, `result`, `total`, `level`, `breakdown`, `failedStages` e `certificate: { code, status: 'VALID' | 'REVOKED' } | null`. O certificado vem com o código público e o status; `null` só quando não existe certificado. O código de um revogado já é público (o `/verify` mostra a revogação). Nunca inclui release, token, código de liberação nem hashes: esses aparecem uma vez, na resposta do finalize.
- Limiares exportados de `@cp/shared/score` (`PASS_SCORE`, `DISTINCTION_SCORE`, `MAX_TOTAL`) para o front não repetir os números.

## Alternativas consideradas
- **Chamar o `POST /finalize` ao abrir a tela:** escrita em leitura, finaliza sem pedido e não serve para quem já finalizou (a liberação só vem uma vez). Rejeitada.
- **Estender `GET /enrollments/me`:** a revisão da #42 sugeriu uma consulta dedicada. O overview é chamado a cada tela e hoje devolve `enrollment: null` quando não há matrícula ativa; carregar a nota ali o encareceria e mudaria um contrato com testes. Rejeitada.
- **Gravar a nota na matrícula:** exigiria migration e deixaria duas fontes da verdade. A nota de acompanhamento já é congelada após a finalização (ADR 0019), então recalcular é estável. Rejeitada por ora.

## Consequências
- O front lê o resultado quantas vezes quiser, sem risco de mudar o estado.
- O recálculo sai do banco: se o conteúdo mudar (aula arquivada, ADR 0023) depois da finalização, o `total` mostrado pode diferir do que o finalize devolveu na época. Para matrícula `CERTIFIED` com certificado (válido ou revogado) isso não acontece: `total`, `level` e `breakdown` vêm dos valores gravados no certificado assinado (`failedStages` vazio), não do recálculo. `APPROVED` e `FAILED` continuam recalculados. Se isso incomodar, gravar a nota na finalização vira uma ADR nova.
- Cada leitura faz até 3 consultas (matrícula ativa, `FAILED` mais recente e a matrícula com aulas, progresso e checagens), todas por `userId` e já indexadas por `[userId, status]`.
