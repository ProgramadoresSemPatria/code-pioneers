# 0019 — Acompanhamento congelado depois da finalização

- **Status:** aceita · 2026-12-12

## Contexto
A nota final não é gravada: a finalização (P16) e a emissão do certificado (P17) recalculam a nota de acompanhamento a partir de `LessonProgress` e das checagens `DONE`. Até aqui, matrícula `APPROVED` ou `CERTIFIED` continuava aceitando progresso e checagens novas. Com isso, uma segunda chamada a `POST /enrollments/:id/finalize` podia devolver um resultado diferente do primeiro, e a P17 podia assinar uma nota diferente da que o aluno viu.

## Decisão
- **Leitura** (`GET /lessons/:id`, `GET /comprehension/:checkId`): continua liberada em `IN_PROGRESS`, `ASSESSING`, `APPROVED` e `CERTIFIED` (`ACTIVE_STATUSES`), para o aluno poder rever as aulas.
- **Escrita** (`POST /lessons/:id/progress`, `POST /lessons/:id/comprehension`): só em `IN_PROGRESS` e `ASSESSING` (`WRITABLE_STATUSES`, em `apps/api/src/enrollments/module-states.ts`). Em `APPROVED`/`CERTIFIED` → 409 `ENROLLMENT_FINALIZED`. `FAILED`/`REVOKED` continuam respondendo 404, como antes.
- Os `updateMany` de progresso que mudam a nota repetem o filtro de status da matrícula, o que cobre uma finalização entre a checagem de acesso e a escrita.
- **Checagem processada depois da finalização:** o processor `comprehension.evaluate` confere o status da matrícula. Se ela já não aceita escrita, marca o check como `FAILED_AI` sem chamar a IA. O `DONE` só é gravado com o filtro de status no mesmo UPDATE; se a matrícula foi finalizada durante a chamada à IA, o check também vira `FAILED_AI`.

## Alternativas consideradas
- **404 nas escritas:** esconde o estado, mas o aluno já sabe que foi aprovado e a leitura da mesma aula responde 200. Rejeitada por ser incoerente e não ajudar o front.
- **Processor só ignora o check:** ele ficaria `PENDING` para sempre e a tela mostraria "avaliando". Rejeitada.
- **P16/P17 contam só checagens criadas antes de `finishedAt`:** exige mudar a #31, gasta uma chamada de IA à toa e não cobre o progresso de aula. Rejeitada.
- **Gravar a nota final na finalização:** resolveria na raiz, mas exige migration (só a Fundação cria) e muda o desenho da P16/P17. Fica como possível evolução.

## Consequências
- O `FAILED_AI` passa a significar também "não avaliado porque a matrícula já foi finalizada". Não conta para a nota, como qualquer `FAILED_AI`.
- O front (P20) precisa tratar o 409 `ENROLLMENT_FINALIZED` nas telas de aula: esconder o envio da explicação e não insistir no envio de progresso.
- Qualquer rota nova que mude dado usado na nota de acompanhamento deve usar `WRITABLE_STATUSES`.
- **Depende da P16 para fechar a corrida.** O filtro de status nos `updateMany` não trava a linha da matrícula. Se a finalização lê o acompanhamento e só depois grava o novo status, um `DONE` ou um `completedAt` pode entrar entre as duas coisas. A finalização precisa mudar o status primeiro (UPDATE condicional `WHERE status = 'ASSESSING'`, ou `SELECT ... FOR UPDATE` na matrícula) e ler o acompanhamento na mesma transação, depois disso.
- Uma finalização entre a checagem de acesso e o insert do progresso ainda pode criar uma linha zerada (0 s, sem `completedAt`). Ela não muda a nota, que só olha `completedAt` e checks `DONE`. Se a nota passar a usar `watchedSeconds` ou a contar linhas, esse insert precisa ganhar a mesma trava.
