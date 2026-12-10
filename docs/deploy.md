# Deploy

## Web (Vercel)

- **Root do projeto:** `apps/web` (monorepo pnpm; o build roda a partir desse diretório).
- **`API_URL`:** configurada pelo humano no painel da Vercel, com a URL do serviço `api`. Não vai para o repositório.
- **`PUBLIC_WEB_URL`:** URL de produção do web. Preencher quando o domínio estiver definido.
- **Rewrites:** `apps/web/next.config.ts` cuida de `/api/*` e `/.well-known/*`, encaminhando para `API_URL`. O navegador só conversa com o domínio do web.
