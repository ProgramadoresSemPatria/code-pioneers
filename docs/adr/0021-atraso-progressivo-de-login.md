# 0021 — Atraso progressivo de login por conta e IP

- **Status:** aceita · 2026-12-12 · resolve a issue #13 (M3 da ADR 0015); revisada após a auditoria de segurança

## Contexto
O login só tinha o throttle por IP (10/min, ADR 0015). Um atacante com muitos IPs pode testar senhas contra uma conta sem limite por conta. A primeira versão desta ADR (atraso só por conta, contado depois do argon2) tinha três falhas:
1. **Negação de serviço:** qualquer pessoa que soubesse o e-mail errava 5 vezes e depois 1 vez a cada ~15 minutos, mantendo a vítima trancada para sempre (até a senha certa dava 401); a recuperação de senha não zerava o atraso.
2. **TOCTOU:** o `SELECT` do estado e o `UPDATE` do contador eram comandos separados; uma rajada paralela passava inteira pela checagem antes do primeiro `UPDATE`.
3. **Enumeração por tempo:** o `UPDATE` só ocorria em conta existente.

## Decisão
- **Reserva atômica antes do argon2.** Um único comando SQL (CTE) por tentativa: acha a conta pelo e-mail, incrementa o contador do par (conta, IP) e, só se esse par não estiver em atraso, incrementa o contador da conta; devolve a conta apenas se nem o par nem a conta estiverem em atraso. O padrão é o do `recover()`: o banco serializa as rajadas (`INSERT ... ON CONFLICT DO UPDATE ... WHERE` e `UPDATE ... WHERE` rechecam a condição depois de esperar o lock da linha). Uma rajada paralela passa no máximo `LOGIN_FREE_FAILURES` (5) tentativas por IP até o argon2.
- **Sem linha** (conta inexistente OU em atraso): argon2 contra um hash fixo e a mesma 401 `INVALID_CREDENTIALS`. Como a reserva é um comando só e vem antes do argon2, conta existente e inexistente fazem o mesmo número de idas ao banco antes do argon2.
- **Senha errada:** nada mais a fazer, a tentativa já foi contada. **Senha certa:** zera o contador da conta e o do par (conta, IP) num comando só; os contadores de outros IPs ficam (um atacante em atraso continua em atraso).
- **Atraso por conta + IP.** Tabela `LoginThrottle(userId, ipHash, failures, lockedUntil)`, PK composta, `ON DELETE CASCADE`. A partir da 5ª tentativa do mesmo IP na mesma conta (`LOGIN_FREE_FAILURES`), `lockedUntil = now() + atraso` de 1, 2, 4, 8 minutos, teto de 15 (`LOGIN_MAX_DELAY_MINUTES`). Passado o atraso, cada nova falha dobra de novo. O relógio é o do banco. Um IP atacante só atrasa a si mesmo: a vítima que entra de outro IP não é afetada.
- **Teto global por conta.** `User.loginFailures` soma as tentativas de todos os IPs. A partir de `LOGIN_ACCOUNT_FREE_FAILURES` (50), `User.loginLockedUntil` trava a conta inteira, com o mesmo backoff (1, 2, 4, 8, 15 min). É a defesa contra botnet (muitos IPs, poucas tentativas cada).
- **IP nunca cru.** O IP vem de `clientIp(req)` (ADR 0020, o mesmo do throttle HTTP) e é gravado como HMAC-SHA256 com `IP_HASH_SALT` (`hashIp`). Em produção a API não loga nem grava o IP cru; sem `IP_HASH_SALT` em produção o login falha (erro 500, nada vaza).
- **Recuperação por código** com sucesso zera `loginFailures`, `loginLockedUntil` e apaga todas as linhas de `LoginThrottle` da conta, na mesma transação da troca de senha.
- Cálculo do atraso em `auth/login-backoff.ts` (puro e testado), espelhado no SQL.

## Alternativas consideradas
- **Bloqueio fixo após N falhas:** facilita negar acesso à vítima por tempo fixo e não escala com a insistência do atacante.
- **Atraso só por conta (versão anterior):** permite DoS por qualquer IP (item 1 do contexto).
- **Só por IP:** uma botnet testaria senhas sem limite por conta; por isso o teto global.
- **CAPTCHA:** dependência externa e impacto em a11y.
- **Contador em Redis:** mais uma dependência na rota crítica; o banco já guarda o estado da recuperação.
- **`SELECT ... FOR UPDATE` numa transação:** correto, mas segura a conexão durante o argon2; o comando único libera o lock antes.

## Consequências
- Um atacante de um IP só atrasa a si mesmo. Uma botnet com 50 tentativas acumuladas ainda consegue travar a conta inteira por 1 a 15 minutos; depois do atraso, uma única tentativa nova reabre o atraso (ele não zera sozinho). O aluno destrava com sucesso de login, ou na hora com a recuperação por código (ADR 0015), que zera tudo. Risco residual aceito: exige 50 falhas coordenadas e não impede a recuperação.
- Tentativas durante o atraso não contam: não há como estender o atraso por insistência.
- Cada login escreve no banco (reserva + zeragem no sucesso): um comando a mais que antes no login bem-sucedido, e a mesma quantidade em falha.
- `LoginThrottle` ganha uma linha por (conta, IP) com falha; as linhas somem no sucesso daquele IP, na recuperação ou ao apagar a conta. Linhas de IPs que nunca mais voltam são apagadas pela faxina periódica do processo `jobs` (job `system.housekeeping`, a cada 5 min): atraso já expirado e sem atividade há mais de 24 h (coluna `updatedAt`, renovada no UPDATE atômico do login; migration `20261212190000_login_throttle_updated_at`). Linhas ainda em atraso nunca são apagadas.
- Usuários existentes começam com 0 falhas (migration com padrão); a migration só cria a tabela e é reversível (`DROP TABLE "LoginThrottle"`).
