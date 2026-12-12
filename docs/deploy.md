# Deploy

## URLs públicas

| Nome             | URL                                             |
| ---------------- | ----------------------------------------------- |
| `API_URL`        | https://code-pioneers-production.up.railway.app |
| `PUBLIC_WEB_URL` | _preencher quando o web estiver na Vercel_      |

Aqui só entram URLs. Nenhum segredo vai para este arquivo.

## API e jobs (Railway)

**Uma imagem, dois serviços.** As duas saem do `apps/api/Dockerfile`, que inclui o `content/`:

| Serviço | Config path (Settings → Config-as-code) | Comando           | Healthcheck                   |
| ------- | --------------------------------------- | ----------------- | ----------------------------- |
| `api`   | `railway.json`                          | `pnpm start`      | `GET /health` → `{"ok":true}` |
| `jobs`  | `railway.jobs.json`                     | `pnpm start:jobs` | não tem (não abre porta)      |

Para conferir o build no seu computador: `docker build -f apps/api/Dockerfile .` (a partir da raiz).

### Criar no Railway (humano)

1. Crie um projeto e adicione **PostgreSQL** e **Redis** pelo "+ New → Database". Em Settings → Networking, **desligue o acesso público** dos dois: api e jobs falam com eles pela rede privada. Se algum dia precisar abrir, faça isso só por um tempo e troque a senha depois, porque o proxy público do Railway não usa TLS.
2. Adicione o serviço `api` com "+ New → GitHub Repo" apontando para este repositório e, em Settings → Config-as-code, o caminho `railway.json`. Em Networking, gere um domínio público.
3. Adicione o serviço `jobs` do mesmo jeito, com o caminho `railway.jobs.json`. **Não gere domínio** para ele.
4. Preencha as variáveis da tabela abaixo em cada serviço (Variables). Para o banco e o Redis, use as referências do Railway, por exemplo `${{Postgres.DATABASE_URL}}` e `${{Redis.REDIS_URL}}`, que usam a rede privada.
5. Cole a URL pública da `api` em `API_URL`, no topo deste arquivo.

### Variáveis (só os nomes; os valores ficam no painel)

"Esqueleto" quer dizer que a variável é necessária agora para subir. "P24" quer dizer que ela entra no deploy final, junto com a feature que a usa.

| Variável                                           | api | jobs | Quando    | Para que serve                                                                                                                                                                                             |
| -------------------------------------------------- | :-: | :--: | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                         |  ✓  |  ✓   | esqueleto | Já vem `production` na imagem. Não precisa definir.                                                                                                                                                        |
| `PORT`                                             |  ✓  |      | esqueleto | O Railway injeta sozinho. Não defina.                                                                                                                                                                      |
| `DATABASE_URL`                                     |  ✓  |  ✓   | esqueleto | Referência ao Postgres do projeto.                                                                                                                                                                         |
| `REDIS_URL`                                        |  ✓  |  ✓   | esqueleto | Referência ao Redis do projeto (fila BullMQ).                                                                                                                                                              |
| `AI_MODE`                                          |     |  ✓   | esqueleto | **Obrigatória, e precisa ser `live`.** Sem ela o jobs não sobe, e `mock` é recusado em produção (não existe nota feita por fixture). No esqueleto ainda não há job de IA, então a chave ainda não é usada. |
| `AI_MODEL`                                         |     |  ✓   | P24       | Modelo usado nos jobs de IA.                                                                                                                                                                               |
| `ANTHROPIC_API_KEY`                                |     |  ✓   | P24       | Chave da IA. Só o jobs tem essa variável (ADR 0004).                                                                                                                                                       |
| `JWT_SECRET`                                       |  ✓  |      | P08       | Sessão. Ver "API: sessão, cookie e IP do throttle".                                                                                                                                                        |
| `COOKIE_SECURE`                                    |  ✓  |      | P08       | `true` em produção.                                                                                                                                                                                        |
| `TRUST_PROXY`                                      |  ✓  |      | P08       | Número de proxies na frente da API.                                                                                                                                                                        |
| `PUBLIC_WEB_URL`                                   |  ✓  |  ✓   | P24       | Links do certificado e QR code.                                                                                                                                                                            |
| `VARIANT_SECRET`                                   |  ✓  |      | P24       | HMAC da seed da variante da prova.                                                                                                                                                                         |
| `CERT_SIGNING_PRIVATE_KEY` · `CERT_SIGNING_KEY_ID` |  ✓  |      | P24       | Assinatura Ed25519 do certificado, feita no request da api (ADR 0010). Só a api tem a chave. Gere com `pnpm keys:generate`, na sua máquina.                                                                |
| `IP_HASH_SALT`                                     |  ✓  |      | P24       | Hash do IP no log de verificação.                                                                                                                                                                          |
| `GITHUB_TOKEN` · `GITHUB_API_URL`                  |     |  ✓   | P24       | Leitura do repositório do desafio (o token é opcional).                                                                                                                                                    |
| `SEED_ADMIN_EMAIL` · `SEED_ADMIN_PASSWORD`         |  ✓  |      | P24       | Usadas só no seed.                                                                                                                                                                                         |

Não use no Railway: `DATABASE_URL_TEST` (só testes) nem `CONTENT_DIR` (a imagem já define `/app/content`).

### Conferir o deploy

```bash
curl -s "$API_URL/health"        # → {"ok":true}
```

Para o jobs, enfileire um `system.ping` **de dentro do Railway**, pela rede privada. Assim o Redis não precisa ficar exposto na internet:

```bash
railway link                                  # escolha o projeto
railway ssh -s jobs -- node dist/ping-remote.js
```

No log do serviço `jobs` deve aparecer `job system.ping #<id> concluído: pong`. O script nunca imprime a URL do Redis. Em dev, o mesmo script roda com `pnpm --filter api ping:remote`.

### Avisos

- **Migrations e seed ainda não rodam no deploy:** isso entra na P24. O esqueleto não depende do banco para responder `/health`.
- **OpenSSL na imagem (P24):** o `prisma generate` do build avisa que não achou o `libssl`. Hoje não afeta nada, porque as queries usam o `@prisma/adapter-pg`. Antes de rodar `prisma migrate deploy` dentro do container, instale o `openssl` na imagem.
- **API exposta:** no esqueleto a `api` tem domínio público, e isso basta para `/health` e os stubs. **Antes de o auth (P08) chegar ao ambiente público**, resolva a issue #12 (M2): a API só deve ser alcançada pelo proxy do web (rede privada do Railway sem domínio público, ou header secreto do proxy).
- A imagem roda como o usuário `node`, com os arquivos só para leitura. O `.dockerignore` tira `.env*`, `*.pem`, `*.key` e `.npmrc` do contexto do build em qualquer pasta (`**/`). Mesmo assim, não deixe segredo dentro do repositório.

## Web (Vercel)

- **Root do projeto:** `apps/web` (monorepo pnpm; o build roda a partir desse diretório).
- **`API_URL`:** configurada pelo humano no painel da Vercel, com a URL do serviço `api`. Não vai para o repositório.
- **`PUBLIC_WEB_URL`:** URL de produção do web. Preencher quando o domínio estiver definido.
- **Rewrites:** `apps/web/next.config.ts` cuida de `/api/*` e `/.well-known/*`, encaminhando para `API_URL`. O navegador só conversa com o domínio do web.
