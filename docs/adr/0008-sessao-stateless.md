# 0008 — Sessão stateless em cookie

- **Status:** aceita · 2026-12-07

## Contexto
Login simples, seguro e sem infraestrutura extra.

## Decisão
- JWT (`JWT_SECRET`, 7 dias) num cookie `cp_session` `httpOnly`, `SameSite=Lax`, `Secure` em produção.
- Senhas com argon2id.
- O Next faz proxy de `/api/*`: cookie first-party, sem CORS com credenciais.
- Throttle de 10 requisições/min em `/auth/*`.

## Alternativas consideradas
- **Tabela de sessões no banco:** permite revogar, mas dá mais trabalho.
- **Token em `localStorage`:** exposto a XSS.

## Consequências
- Não há tabela de sessões.
- O logout apaga o cookie, mas revogar uma sessão no servidor exigiria lista de bloqueio (backlog).
