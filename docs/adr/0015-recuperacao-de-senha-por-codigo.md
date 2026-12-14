# 0015 — Recuperação de senha por código, sem e-mail

- **Status:** aceita · 2026-12-10

## Contexto
Não há e-mail na plataforma (ADR 0010), então o fluxo clássico "enviar link de redefinição" não existe. A tela `/recuperar-senha` precisa de outro jeito de provar que quem pede é o dono da conta. A sessão é um JWT stateless (ADR 0008), que por si só não pode ser revogado: trocar a senha deixaria sessões antigas valendo.

## Decisão
**Código de recuperação**
- No cadastro a API gera 12 caracteres Crockford (`XXXX-XXXX-XXXX`, 60 bits) com `crypto.randomInt` (sem viés de módulo) e devolve o código **uma única vez** (`POST /auth/register` → 201 com `recoveryCode`).
- No banco fica só o **argon2id** do código normalizado (`User.recoveryCodeHash`). Nunca em claro, nunca em log. A normalização é a mesma no navegador e na API (`@cp/shared/dto/auth`): maiúsculas, sem espaços e hífens, `O→0`, `I/L→1`; `U` e símbolos são recusados.
- `POST /auth/password/recover { email, recoveryCode, newPassword }` → 200 `{ recoveryCode }` **novo**. O código **gira a cada uso**: o usado deixa de valer.

**Força bruta**
- Cada tentativa é **reservada antes** de verificar, por um `UPDATE` atômico no banco. 5 tentativas seguidas sem sucesso bloqueiam o usuário por **15 minutos** (`recoveryLockedUntil`; o contador volta a 0 ao bloquear). Assim, uma rajada paralela não passa de 5 palpites por janela.
- O sucesso é um compare-and-swap no hash do código: duas requisições simultâneas com o mesmo código resultam em uma só vitória.
- Falha de qualquer tipo (e-mail inexistente, sem código, bloqueado, código errado) → **422 `INVALID_RECOVERY`**, mesma mensagem e mesmo custo de argon2 (`argon2.verify` contra um hash fixo quando não há código), para não revelar se o e-mail existe.
- **Throttle** (`@nestjs/throttler`, memória do processo) por IP: 10 req/min em `/auth/*` (register, login, recovery-code) e 5/min em `/auth/password/recover`; contadores separados. `me` e `logout` não contam. 429 sai no formato de erro comum.
- O IP vem de `X-Forwarded-For` só se **`TRUST_PROXY`** (número de proxies confiáveis) estiver definida; vazia = desligada. Valores como `true` são recusados na subida. Em produção, atrás do proxy do Next/Vercel, o valor é `1` (ver `docs/deploy.md`).

**Sessões (complementa a ADR 0008)**
- `User.sessionVersion` entra no JWT (`{ sub, role, sv }`). O `JwtGuard` compara `sv` com o banco a cada requisição (uma consulta pela chave primária); diferente ou usuário inexistente → 401.
- `recover` incrementa `sessionVersion`: trocar a senha **derruba as sessões antigas**. Regenerar o código (a senha não muda) e a geração pelo admin **não** incrementam.
- A ADR 0008 segue valendo no resto (cookie `cp_session`, 7 dias, `httpOnly`, `SameSite=Lax`); o JWT continua sem tabela de sessões, e a única consulta extra é a do guard.

**Perdeu o código**
- Logado: `POST /auth/recovery-code { password }` gera um novo (o antigo para de valer); senha errada → 401 `INVALID_CREDENTIALS`.
- Sem acesso à conta: um admin chama `POST /admin/users/recovery-code { email }` (só para alvo `STUDENT`; senão 404) e entrega o código por um canal confiável. O admin **não define nem conhece a senha**: o aluno troca a senha na tela de recuperação. O pedido zera tentativas e bloqueio e gera log de auditoria (`adminId`, `userId`; nunca o código).

## Alternativas consideradas
- **Link por e-mail:** contraria a ADR 0010 (domínio, SMTP, entregabilidade).
- **Admin redefine a senha:** o admin passaria a conhecer a senha do aluno.
- **Código reutilizável (não girar):** um código vazado ou fotografado valeria para sempre.
- **Perguntas secretas:** respostas fracas e muitas vezes públicas.
- **Tabela de sessões para revogar:** mais infraestrutura; o `sessionVersion` resolve o caso de uso com uma coluna.
- **Redis para o throttle:** limite global entre instâncias, mas mais uma dependência na rota crítica; o bloqueio da recuperação já vive no banco.

## Consequências
- Perdeu o código e a senha, e não há admin disponível: sem recuperação. A tela de cadastro e `/conta` reforçam "guarde o código".
- O admin do seed e usuários anteriores à migration não têm código (`recoveryCodeHash` nulo): a recuperação falha para eles do mesmo jeito; um admin gera o código (ou eles geram logados).
- Um atacante que conhece o e-mail pode bloquear a recuperação do aluno por 15 minutos com 5 palpites. Aceito: o bloqueio não afeta o login nem a regeneração logada.
- O throttle em memória vale por instância. Com várias instâncias da API o limite efetivo é multiplicado; o bloqueio por usuário (banco) continua exato.
- `TRUST_PROXY` errado quebra o throttle (todos dividem um IP, ou o IP é forjável). A configuração e a verificação estão em `docs/deploy.md`.
- Toda requisição autenticada faz uma consulta a `User` pela chave primária.
- O cadastro responde 409 `EMAIL_TAKEN`, então revela se um e-mail já tem conta. É uma escolha de UX (sem e-mail para confirmar, o aluno precisa saber), mitigada pelo throttle de 10/min por IP. Login e recuperação não revelam.
- Endurecimentos da auditoria: a API aceita só JSON (415 `UNSUPPORTED_MEDIA_TYPE` nos demais tipos); respostas de `/auth/*` e da rota admin de código levam `Cache-Control: no-store`; o cookie é sempre `Secure` com `NODE_ENV=production`; `JWT_SECRET` precisa de variedade e o valor de exemplo é recusado em produção; o bloqueio usa o relógio do banco; os parâmetros do argon2id são fixos em `passwords.ts` (memória 65536, tempo 3, paralelismo 4).

## Follow-ups (backlog)
- **M2:** a API sem ingresso público, ou com header secreto do proxy (deploy). Hoje `TRUST_PROXY` depende de a API só ser alcançada pelo proxy.
- **M3:** backoff progressivo de login por conta (precisa de migration).
- **B2:** logout derrubar todas as sessões (`sessionVersion`).
- **B4:** lista de senhas comuns no cadastro e na troca.
- **B5:** auditoria persistente das ações de admin, aviso ao aluno e MFA para admin.
- **B6:** `JwtGuard` global via `APP_GUARD` com `@Public()` (negar por padrão).
