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

## Alternativas consideradas
- **Trocar a URL no retry:** mistura duas operações (repetir a mesma correção e mudar a entrada), exige um corpo novo em `POST /assessments/:id/retry` e uma segunda validação no GitHub; o retry deixaria de ser idempotente.
- **Novo `Assessment` por envio:** exigiria remover ou afrouxar `@@unique(enrollmentId, type)` (migration e revisão de tudo que assume um prático por matrícula: finalização, nota, certificado) para ganhar só o histórico, que hoje ninguém consome.

## Consequências
- O repositório anterior e o review que falhou não ficam guardados: só a submissão atual. Falhas de correção não geram nota, então não há nada a preservar.
- Não há limite de reenvios além do throttle de 5/min e do fato de o aluno só reenviar quando a correção falhou; um aluno não consegue trocar o repositório de um prático que já está em correção ou concluído.
- Nenhuma migration.
