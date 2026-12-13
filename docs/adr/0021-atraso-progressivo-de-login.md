# 0021 — Atraso progressivo de login por conta

- **Status:** aceita · 2026-12-12 · resolve a issue #13 (M3 da ADR 0015)

## Contexto
O login só tinha o throttle por IP (10/min, ADR 0015). Um atacante com muitos IPs (ou um IP forjável) pode testar senhas contra uma conta sem limite por conta.

## Decisão
- `User.loginFailures` (Int, padrão 0) e `User.loginLockedUntil` (DateTime?).
- Senha errada: um `UPDATE` atômico incrementa `loginFailures` e, a partir da 5ª falha (`LOGIN_FREE_FAILURES = 5`), define `loginLockedUntil = now() + atraso`, com atraso de 1, 2, 4, 8 minutos... e teto de 15 (`LOGIN_MAX_DELAY_MINUTES`). Não é bloqueio fixo: passado o atraso o aluno tenta de novo, e cada nova falha dobra o atraso. O relógio é o do banco.
- Conta em atraso: a senha informada é verificada (mesmo custo de argon2) e o resultado é ignorado; a resposta é a mesma 401 `INVALID_CREDENTIALS`. A tentativa durante o atraso não incrementa o contador.
- Sucesso zera `loginFailures` e `loginLockedUntil`.
- Conta inexistente, senha errada e conta em atraso: mesma resposta e mesmo custo (argon2 contra hash fixo quando não há usuário).
- Concorrência: o contador é incrementado numa única instrução SQL; falhas paralelas não se perdem. Uma rajada que já passou da checagem de atraso antes do primeiro `UPDATE` ainda conta todas as falhas, e só o limite por IP restringe quantos palpites cabem nessa janela (no máximo uma rajada, depois a conta trava).
- Cálculo do atraso em `auth/login-backoff.ts` (puro e testado), espelhado no SQL.

## Alternativas consideradas
- **Bloqueio fixo após N falhas:** facilita negar acesso à vítima por tempo fixo e não escala com a insistência do atacante.
- **CAPTCHA:** dependência externa e impacto em a11y.
- **Contador em Redis:** mais uma dependência na rota crítica; o banco já guarda o estado da recuperação.
- **Contar também as tentativas durante o atraso:** estenderia o atraso sem parar e permitiria a um atacante manter a vítima fora indefinidamente.

## Consequências
- Um atacante que conhece o e-mail consegue atrasar o login da vítima em até 15 minutos por rodada de falhas (negação de serviço leve). Aceito: o atraso é curto, não bloqueia a recuperação por código (ADR 0015) e a vítima ainda entra quando o atraso termina.
- Falhas bem-sucedidas em sequência de outros dispositivos zeram o contador (comportamento esperado).
- Usuários existentes começam com 0 falhas (migration com padrão).
- Dois `UPDATE` extras apenas em falha ou no primeiro sucesso depois de falhas; login normal não escreve no banco.
