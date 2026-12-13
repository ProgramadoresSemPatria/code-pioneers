# 0022 — Reenvio do prático após falha

- **Status:** aceita · 2026-12-12 · resolve a decisão de produto da issue #34

## Contexto
`Assessment` tem `@@unique(enrollmentId, type)`, então cada matrícula tem um só prático. Se o repositório virar privado ou for apagado depois do envio, o job `practical.review` falha em todas as tentativas, o prático fica em `FAILED_AI` e o retry (`POST /assessments/:id/retry`) falha de novo: o aluno não tem como enviar outro repositório e a matrícula trava.

## Decisão
- Quando o prático do aluno está em `FAILED_AI`, `POST /assessments/practical` aceita uma nova `repoUrl`, com a mesma validação do primeiro envio (formato da URL, repositório público e commit no GitHub).
- O **mesmo** `Assessment` é reaproveitado: `PracticalSubmission` recebe a nova `repoUrl` e o novo `commitSha`, `testResults` volta a `{ status: 'skipped' }` e `aiReview` é limpo. O status passa de `FAILED_AI` para `AWAITING_AI` (com `assertTransition`) e o job `practical.review` é enfileirado de novo.
- A mudança de status é um `updateMany` condicional a `FAILED_AI`, dentro da mesma transação que atualiza a submissão: de dois reenvios simultâneos só um passa; o outro recebe 409 `PRACTICAL_ALREADY_SUBMITTED`.
- Em qualquer outro status (`AWAITING_AI`, `IN_PROGRESS`, `COMPLETED`...) a resposta continua 409 `PRACTICAL_ALREADY_SUBMITTED`. A matrícula precisa estar ativa (`IN_PROGRESS` ou `ASSESSING`), como no retry.
- Se a fila estiver fora do ar, o prático volta a `FAILED_AI` e o aluno pode reenviar (mesmo comportamento do primeiro envio).
- O reenvio cai no throttle próprio de 5/min do envio do prático.
- **Teto diário:** no máximo `PRACTICAL_DAILY_LIMIT` (5) envios por usuário a cada 24 h, somando primeiro envio, reenvios e `retry` do prático; o 6º recebe 429 `DAILY_LIMIT`. A contagem é no banco (tabela `PracticalAttempt`: `id`, `userId`, `assessmentId`, `createdAt`, índice `(userId, createdAt)`), uma linha por envio, gravada na mesma transação da mudança de status. A checagem acontece antes de consultar o GitHub e de enfileirar.

## Alternativas consideradas
- **Trocar a URL no retry:** mistura duas operações (repetir a mesma correção e mudar a entrada), exige um corpo novo em `POST /assessments/:id/retry` e uma segunda validação no GitHub; o retry deixaria de ser idempotente.
- **Novo `Assessment` por envio:** exigiria remover ou afrouxar `@@unique(enrollmentId, type)` (migration e revisão de tudo que assume um prático por matrícula: finalização, nota, certificado) para ganhar só o histórico, que hoje ninguém consome.

## Consequências
- O repositório anterior e o review que falhou não ficam guardados: só a submissão atual. Falhas de correção não geram nota, então não há nada a preservar.
- Os reenvios são limitados pelo teto diário (acima), pelo throttle de 5/min e pelo fato de o aluno só reenviar quando a correção falhou; um aluno não consegue trocar o repositório de um prático que já está em correção ou concluído.
- Migration `20261212180000_practical_attempt` (tabela nova, reversível com `DROP TABLE`).
- Um envio que falha ao enfileirar (503) já gravou a tentativa e conta no teto; a corrida entre duas requisições do mesmo aluno é contida pela condição de status, então o teto não estoura em paralelo.
- Linhas de `PracticalAttempt` são só contadores; não guardam URL nem resultado.
- **Custo real do teto:** o teto conta **envios**, não chamadas à IA. Cada envio vira um job `practical.review` com até `JOB_OPTS.attempts` tentativas (hoje 3), e cada tentativa pode ser uma chamada paga. No pior caso, são até 5 × 3 = **15 chamadas por aluno por dia** (erros de configuração e recusa da IA não repetem: `UnrecoverableError`). Se o custo apertar, o ajuste é baixar `PRACTICAL_DAILY_LIMIT` ou `JOB_OPTS.attempts`, não contar tentativas.
- **503 de fila conta no teto:** o envio que falha ao enfileirar já gravou a `PracticalAttempt`, então também consome uma das 5 vagas, embora nenhuma chamada paga tenha ocorrido. É o lado seguro (nunca deixa passar mais do que o teto); o custo é o aluno perder uma vaga numa indisponibilidade do Redis.
