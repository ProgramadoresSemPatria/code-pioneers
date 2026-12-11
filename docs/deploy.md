# Deploy

## Web (Vercel)

- **Root do projeto:** `apps/web` (monorepo pnpm; o build roda a partir desse diretório).
- **`API_URL`:** configurada pelo humano no painel da Vercel, com a URL do serviço `api`. Não vai para o repositório.
- **`PUBLIC_WEB_URL`:** URL de produção do web. Preencher quando o domínio estiver definido.
- **Rewrites:** `apps/web/next.config.ts` cuida de `/api/*` e `/.well-known/*`, encaminhando para `API_URL`. O navegador só conversa com o domínio do web.

## API: sessão, cookie e IP do throttle

- **`JWT_SECRET`:** obrigatório, com pelo menos 32 caracteres aleatórios. Sem isso a API não sobe. Configurado pelo humano no serviço da API.
- **`COOKIE_SECURE=true`** em produção (HTTPS).
- **`TRUST_PROXY`:** número de proxies confiáveis entre o navegador e a API. O Express usa esse valor para ler o IP real em `X-Forwarded-For`, e o throttle (`/auth/*`, 10/min por IP; recuperação 5/min) conta por esse IP.
  - **Dev:** vazio (desligado). O IP é o do socket.
  - **Produção, API atrás do proxy do Next/Vercel (rewrite `/api/*`):** o navegador fala com a Vercel, que encaminha para a API, e a API só enxerga a Vercel. Com `TRUST_PROXY=1` ela confia no último salto e usa o IP que a Vercel registrou em `X-Forwarded-For`. Se houver mais um proxy na frente da API (ex.: o balanceador do provedor), some um salto (`2`).
  - **Valor errado é perigoso:** `0` ou vazio com proxy faz todos os usuários dividirem o IP da Vercel (um bloqueia todos); número maior que o real deixa o cliente forjar o IP com um `X-Forwarded-For` próprio e escapar do limite. Valores como `true` são recusados na subida.
  - **A API não pode ficar acessível diretamente pela internet.** Quem chega nela sem passar pelo proxy envia o próprio `X-Forwarded-For` e escolhe o IP que o throttle enxerga (escapa do limite ou bloqueia a vítima). Só o proxy do Next/Vercel deve alcançá-la (rede privada, allowlist de origem ou header secreto do proxy; ver follow-up M2 na ADR 0015).
  - Confira depois do deploy: 11 logins errados seguidos de uma mesma máquina devolvem 429, e de outra máquina continuam 401.
- O throttle usa memória do processo: com mais de uma instância da API, o limite vale por instância (ver ADR 0015).
