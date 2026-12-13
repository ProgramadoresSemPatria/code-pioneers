# 0020 — API só pelo proxy do web (header secreto)

- **Status:** aceita · 2026-12-12 · resolve a issue #12 (M2 da ADR 0015)

## Contexto
O throttle por IP (ADR 0015) lê `X-Forwarded-For` com `TRUST_PROXY=1`. Se a API tiver domínio público e puder ser acessada direto, qualquer cliente envia o próprio `X-Forwarded-For` e escolhe o IP que quiser: o limite de 10/min por IP vira inócuo.

## Decisão
- Header secreto: o web na Vercel injeta `x-proxy-auth: <PROXY_SHARED_SECRET>` em toda requisição encaminhada para a API (no `proxy.ts`; implementado por outro agente em outro commit).
- A API tem um middleware Express registrado antes de todos os outros (`requireProxySecret`, em `common/configure-app.ts`). Com `PROXY_SHARED_SECRET` definida, toda requisição exceto `GET /health` precisa do header igual ao segredo; senão responde 403 `{ error: { code: 'PROXY_REQUIRED', message: 'Acesso permitido só pelo site.' } }`.
- Comparação em tempo constante: `timingSafeEqual` sobre os SHA-256 dos dois valores, para não vazar o tamanho nem o conteúdo.
- Em produção (`NODE_ENV=production`) a API não sobe sem `PROXY_SHARED_SECRET` de pelo menos 32 caracteres (a mensagem de erro não imprime o valor). Em dev e teste, ausente = desligado.
- `GET /health` fica liberado para o health check do provedor (que não conhece o segredo).
- O header nunca é logado; `redactSensitiveText` também mascara `x-proxy-auth`.

## IP do cliente (`x-client-ip`)
- Problema: no fluxo Vercel → Railway com `TRUST_PROXY=1`, `req.ip` tende a ser o IP de saída da Vercel; o throttle por IP (10/min) agruparia todos os usuários e um atacante geraria 429 para todos.
- O web remove `x-forwarded-for`, `forwarded`, `x-real-ip` e `x-client-ip` do navegador e envia `x-client-ip` com o IP do cliente (header definido pela Vercel).
- A API usa `clientIp(req)` (`common/client-ip.ts`): com `PROXY_SHARED_SECRET` configurada (o middleware já validou o segredo), usa `x-client-ip` se for um único IPv4/IPv6 válido (`net.isIP`); senão, `req.ip`. Sem segredo (dev/test) o header é ignorado.
- Usos: tracker do `ThrottlerModule` (`getTracker`, IPv6 agrupado por /64 como o padrão do Nest), atraso de login por conta+IP (ADR 0021) e hash de IP (`hashIp`, HMAC com `IP_HASH_SALT`).
- Quem vazar o segredo também forja `x-client-ip` (mesmo risco já descrito abaixo).

## Alternativas consideradas
- **(a) Rede privada do Railway, sem domínio público:** o mais forte, mas o preview/dev e a conferência por `curl` ficam mais difíceis, e depende de a Vercel alcançar a rede privada (não alcança sem plano/rede dedicada).
- **Allowlist de IPs da Vercel:** a Vercel não garante IPs fixos de saída.
- **mTLS:** operação pesada para o tamanho do projeto.

## Consequências
- O segredo precisa existir igual na API e no web; rotacionar exige trocar os dois (janela curta de 403).
- Quem vazar o segredo volta a poder forjar `X-Forwarded-For`; ele deve ficar só em variáveis de ambiente do provedor.
- Qualquer outro cliente legítimo da API (ex.: scripts) precisa enviar o header em produção. `/health` não precisa.
- Conferência: `curl -s -o /dev/null -w '%{http_code}' "$API_URL/auth/me"` deve dar 403 (ver `docs/deploy.md`).
