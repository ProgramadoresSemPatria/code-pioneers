# 0024 — `details` opcional no corpo de erro da API

- **Status:** aceita · 2026-12-13 · T22b (liberação do certificado)

## Contexto
O 422 `INVALID_RELEASE_CODE` não dizia quantas tentativas restam antes do bloqueio (5 no total). A tela de liberação precisa mostrar "Código incorreto. Restam N tentativas." O formato de erro era só `{ error: { code, message } }` (CLAUDE.md).

## Decisão
- `AppError` ganha o 4º parâmetro opcional `details?: Record<string, string | number | boolean>`. O filtro de exceção o envia como `{ error: { code, message, details } }`, e só quando existe; os demais erros mantêm o corpo idêntico (sem a chave).
- `details` é preenchido só pelo servidor, com valores escalares seguros (contadores, limites). Nunca ecoa entrada do usuário nem segredo.
- `apiErrorSchema` (`@cp/shared/dto/auth`) aceita `details` opcional dentro do `error`, que segue strict.
- Primeiro uso: `INVALID_RELEASE_CODE` envia `details: { remainingAttempts }`. A tentativa que bloqueia continua 410 `RELEASE_LOCKED`, sem `details`.

## Alternativas consideradas
- **Colocar o número na `message`:** obriga o front a ler texto; frágil e difícil de traduzir. Rejeitada.
- **Header `X-Remaining-Attempts`:** foge do contrato Zod do corpo e passa pelo proxy do web. Rejeitada.
- **Endpoint de consulta das tentativas:** uma chamada a mais e revela o estado sem tentar. Rejeitada.

## Consequências
- O contador mostra ao aluno quantas tentativas faltam; não ajuda um atacante além do que o 410 já revelaria, e a liberação é do próprio aluno logado.
- Novos erros podem usar `details`, mantendo-os escalares e sem dados do usuário.
