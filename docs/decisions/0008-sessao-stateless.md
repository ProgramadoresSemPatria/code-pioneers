# 0008 — Sessão stateless em cookie

- **Status:** aceita · 2026-12-07
- **Decisão:** JWT (`JWT_SECRET`, 7 dias) num cookie `cp_session` `httpOnly`, `SameSite=Lax`, `Secure` em produção. Senhas com argon2id. O Next faz proxy de `/api/*` (cookie first-party, sem CORS com credenciais). Throttle de 10 requisições/min em `/auth/*`.
- **Consequências:** não há tabela de sessões. O logout apaga o cookie no navegador, mas revogar uma sessão no servidor exigiria uma lista de bloqueio, **que não foi implementada** (backlog).
