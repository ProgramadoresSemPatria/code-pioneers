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

| Variável                                           | api | jobs | Quando    | Para que serve                                                                                                                                                                                                |
| -------------------------------------------------- | :-: | :--: | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                         |  ✓  |  ✓   | esqueleto | Já vem `production` na imagem. Não precisa definir.                                                                                                                                                           |
| `PORT`                                             |  ✓  |      | esqueleto | O Railway injeta sozinho. Não defina.                                                                                                                                                                         |
| `DATABASE_URL`                                     |  ✓  |  ✓   | esqueleto | Referência ao Postgres do projeto.                                                                                                                                                                            |
| `REDIS_URL`                                        |  ✓  |  ✓   | esqueleto | Referência ao Redis do projeto (fila BullMQ).                                                                                                                                                                 |
| `AI_MODE`                                          |     |  ✓   | esqueleto | **Obrigatória, e precisa ser `live`.** Sem ela o jobs não sobe, e `mock` é recusado em produção (não existe nota feita por fixture). No esqueleto ainda não há job de IA, então a chave ainda não é usada.    |
| `AI_MODEL`                                         |     |  ✓   | P24       | Modelo do Gemini usado nos jobs de IA (ex.: `gemini-3.8-flash`).                                                                                                                                              |
| `GEMINI_API_KEY`                                   |     |  ✓   | ADR 0027  | Chave do Google AI Studio. Só o jobs tem essa variável (ADR 0004, 0027).                                                                                                                                      |
| `JWT_SECRET`                                       |  ✓  |      | P08       | Sessão. Ver "API: sessão, cookie e IP do throttle".                                                                                                                                                           |
| `COOKIE_SECURE`                                    |  ✓  |      | P08       | `true` em produção.                                                                                                                                                                                           |
| `TRUST_PROXY`                                      |  ✓  |      | P08       | Número de proxies na frente da API.                                                                                                                                                                           |
| `PROXY_SHARED_SECRET`                              |  ✓  |  ✓*  | #12       | Header secreto `x-proxy-auth` do proxy do web (ADR 0020). Obrigatória em produção (mín. 32 caracteres; `openssl rand -hex 32`); a api não sobe sem ela, e valores com o prefixo `e2e-only-` (segredo de teste público) são recusados. *Na Vercel (web), mesmo valor, nunca `NEXT_PUBLIC_*`. |
| `PUBLIC_WEB_URL`                                   |  ✓  |      | #41      | Links do certificado (liberação e QR do PDF). Obrigatória em produção, em https (sem barra final); a api não sobe sem ela. Só a api lê; o jobs não. |
| `VARIANT_SECRET`                                   |  ✓  |      | P24       | HMAC da seed da variante da prova.                                                                                                                                                                            |
| `CERT_SIGNING_PRIVATE_KEY` · `CERT_SIGNING_KEY_ID` |  ✓  |      | P24       | Assinatura Ed25519 do certificado, feita no request da api (ADR 0010). Só a api tem a chave. Gere com `pnpm keys:generate`, na sua máquina.                                                                   |
| `IP_HASH_SALT`                                     |  ✓  |      | P24       | Hash do IP no log de verificação.                                                                                                                                                                             |
| `GITHUB_TOKEN` · `GITHUB_API_URL`                  |     |  ✓   | P24       | Leitura do repositório do desafio (o token é opcional).                                                                                                                                                       |
| `SEED_ADMIN_EMAIL` · `SEED_ADMIN_PASSWORD`         |  ✓  |      | P24       | Usadas só no seed.                                                                                                                                                                                            |

**No painel do Railway, os valores vão sem aspas.** O Railway guarda as aspas literalmente. O `pnpm keys:generate` imprime a chave entre aspas, no formato do `.env`: ao colar no Railway, tire as aspas. A API tolera um par de aspas em volta de `CERT_SIGNING_PRIVATE_KEY`, mas as outras variáveis não.

Não use no Railway: `DATABASE_URL_TEST` (só testes) nem `CONTENT_DIR` (a imagem já define `/app/content`).

### Migrations e seed

A cada deploy da `api`, o Railway roda o **pré-deploy** (`deploy.preDeployCommand` do `railway.json`, que chama `pnpm release`) antes de trocar a versão no ar:

1. `pnpm exec prisma migrate deploy` aplica as migrations pendentes;
2. `pnpm seed:prod` (`node dist/main-seed.js`, o seed compilado no build) sincroniza as trilhas de `content/` com o banco e cria o admin se `SEED_ADMIN_EMAIL` e `SEED_ADMIN_PASSWORD` existirem.

O seed é idempotente (só `upsert`): rodar de novo não duplica nada. O que saiu do `content/` é **arquivado**, nunca apagado (ADR 0023), então o progresso dos alunos fica. Se uma etapa falhar, o deploy falha e a versão anterior continua no ar. O `jobs` não tem pré-deploy, para não correr junto com a api. Decisão na ADR 0026.

Pontos de atenção:

- **Falha no pré-deploy não desfaz nada que já foi feito.** As migrations aplicadas ficam, e cada trilha é uma transação própria: as que já sincronizaram continuam sincronizadas. A versão no ar não muda, e o próximo deploy retoma.
- **Trava contra trilha sem questões:** se uma trilha tem questões revisadas no banco e o `content/` não traz nenhuma (ex.: `questoes.json` sumiu), o seed falha para aquela trilha, sem rebaixar nada.
- **Admin:** o seed só cria o admin se ele não existir. Não troca a senha de um admin existente nem remove admin antigo. Depois do primeiro deploy que criar o admin, **remova `SEED_ADMIN_PASSWORD` do Railway**. A senha precisa ter de 8 a 128 caracteres (mesma regra do cadastro); senha inválida faz o seed falhar.
- **Conflito de e-mail:** se `SEED_ADMIN_EMAIL` já pertence a um aluno, o seed no pré-deploy só registra o erro no log e segue (não promove ninguém e não trava o deploy). Já o `pnpm db:seed` local falha nesse caso.

Em emergência, rode à mão, dentro do Railway:

```bash
railway ssh -s api -- pnpm exec prisma migrate deploy
railway ssh -s api -- pnpm seed:prod
```

### Aposentar uma chave de assinatura

Use na rotação de rotina ou se a chave privada vazar (ADR 0028). Os certificados emitidos **antes** de `retiredAt` continuam válidos no `/verify`; os emitidos depois dele, com essa chave, aparecem como inválidos.

1. Gere um novo par com `pnpm keys:generate` (na sua máquina) e escolha um `CERT_SIGNING_KEY_ID` novo (a chave aposentada nunca é reativada: `ensureSigningKey` recusa).
2. Aposente a chave antiga no banco, de dentro do Railway (use o `keyId` antigo):

   ```sql
   UPDATE "SigningKey" SET active = false, "retiredAt" = (now() AT TIME ZONE 'UTC') WHERE "keyId" = '<keyId antigo>';
   ```

   A coluna é `TIMESTAMP(3)` sem fuso e o Prisma lê o valor como UTC. Por isso o `AT TIME ZONE 'UTC'` é obrigatório: um `now()` cru gravaria a hora local da sessão do Postgres e deslocaria o `retiredAt`.
3. No Railway, troque `CERT_SIGNING_PRIVATE_KEY` e `CERT_SIGNING_KEY_ID` na `api` (sem aspas) e faça redeploy. No boot, a nova chave é registrada como ativa.
4. Confira: `curl -s "$API_URL/.well-known/cert-keys.json"` deve mostrar a antiga com `"active": false` e `"retiredAt"` preenchido, e a nova com `"active": true` e `"retiredAt": null`. Compare o `retiredAt` com o horário UTC real (`date -u +%Y-%m-%dT%H:%M:%SZ`): a diferença deve ser de segundos. Se estiver deslocada em horas, o fuso da sessão entrou na gravação; corrija o valor antes de seguir.

   Sempre preencha `retiredAt` ao desativar uma chave. Uma chave com `active = false` e `retiredAt = null` é tratada como aposentada sem data (ADR 0028).

Se a chave **vazou**, revogue também os certificados que ela assinou e que sejam suspeitos (`status = 'REVOKED'`), porque o `issuedAt` vem do payload assinado e pode ter sido forjado por quem tem a chave.

### Conferir o deploy

```bash
curl -s "$API_URL/health"        # → {"ok":true}  (/health é liberado sem o header)
curl -s -o /dev/null -w '%{http_code}' "$API_URL/auth/me"   # → 403 (acesso direto, sem x-proxy-auth)
```

Para o jobs, enfileire um `system.ping` **de dentro do Railway**, pela rede privada. Assim o Redis não precisa ficar exposto na internet:

```bash
railway link                                  # escolha o projeto
railway ssh -s jobs -- node dist/ping-remote.js
```

No log do serviço `jobs` deve aparecer `job system.ping #<id> concluído: pong`. O script nunca imprime a URL do Redis. Em dev, o mesmo script roda com `pnpm --filter api ping:remote`.

### Avisos

- **OpenSSL na imagem:** o `prisma generate` do build avisa que não achou o `libssl`. Não afeta nada: as queries usam o `@prisma/adapter-pg` e o `prisma migrate deploy` rodou na imagem, em homolog, em 13/12/2026 (`railway ssh -s api -- pnpm exec prisma migrate deploy`), sem instalar o openssl.
- **API exposta:** com `PROXY_SHARED_SECRET` definida (obrigatória em produção), a API recusa com 403 `PROXY_REQUIRED` toda requisição sem o header `x-proxy-auth` correto, exceto `GET /health`. O web na Vercel injeta o header no proxy (`proxy.ts`). Sem isso, com `TRUST_PROXY=1`, o `X-Forwarded-For` seria forjável por quem acessasse a API direto. Ver ADR 0020.
- A imagem roda como o usuário `node`, com os arquivos só para leitura. O `.dockerignore` tira `.env*`, `*.pem`, `*.key` e `.npmrc` do contexto do build em qualquer pasta (`**/`). Mesmo assim, não deixe segredo dentro do repositório.

## Web (Vercel)

- **Root do projeto:** `apps/web` (monorepo pnpm; o build roda a partir desse diretório).
- **`API_URL`:** configurada pelo humano no painel da Vercel, com a URL do serviço `api`. Não vai para o repositório.
- **`PUBLIC_WEB_URL`:** URL de produção do web, em https. Obrigatória: vai na **api** (Railway), não no web, e a api não sobe sem ela (issue #41). Preencher quando o domínio estiver definido; sem isso o deploy da api falha de propósito.
- **`NEXT_PUBLIC_SITE_URL`:** defina na Vercel com o domínio público (https://…); sem ela o `og:image` sai com URL de localhost. Redeploy depois de definir.
- **Encaminhamento:** `apps/web/src/proxy.ts` cuida de `/api/*` e `/.well-known/*`, reescrevendo para `API_URL` com o header `x-proxy-auth` (valor de `PROXY_SHARED_SECRET`, só no servidor; um `x-proxy-auth` vindo do navegador é descartado). O `next.config.ts` só valida a `API_URL`. O navegador só conversa com o domínio do web.
- **Deploys fora de ordem:** web (Vercel) e API (Railway) sobem separados, e o web valida as respostas com `strictObject`. Campo novo numa resposta só com opt-in do cliente (ex.: `GET /lessons/:id?include=video`, ADR 0030) ou em dois deploys: primeiro o web passa a aceitar o campo, depois a API passa a enviá-lo. Senão, na janela entre os dois deploys, a tela quebra.
- **`PROXY_SHARED_SECRET` (web):** defina no painel da Vercel (Production e Preview), com o mesmo valor da api e sem prefixo `NEXT_PUBLIC_`. Sem ele o web encaminha sem o header e a API em produção responde 403 `PROXY_REQUIRED`. Redeploy depois de definir.

## API: sessão, cookie e IP do throttle

- **`JWT_SECRET`:** obrigatório, com pelo menos 32 caracteres aleatórios. Sem isso a API não sobe. Configurado pelo humano no serviço da API.
- **`COOKIE_SECURE=true`** em produção (HTTPS).
- **`TRUST_PROXY`:** número de proxies confiáveis entre o navegador e a API. O Express usa esse valor para ler o IP real em `X-Forwarded-For`, e o throttle (`/auth/*`, 10/min por IP; recuperação 5/min) conta por esse IP.
  - **Dev:** vazio (desligado). O IP é o do socket.
  - **Produção, API atrás do proxy do Next/Vercel (rewrite `/api/*`):** o navegador fala com a Vercel, que encaminha para a API, e a API só enxerga a Vercel. Com `TRUST_PROXY=1` ela confia no último salto e usa o IP que a Vercel registrou em `X-Forwarded-For`. Se houver mais um proxy na frente da API (ex.: o balanceador do provedor), some um salto (`2`).
  - **Valor errado é perigoso:** `0` ou vazio com proxy faz todos os usuários dividirem o IP da Vercel (um bloqueia todos); número maior que o real deixa o cliente forjar o IP com um `X-Forwarded-For` próprio e escapar do limite. Valores como `true` são recusados na subida.
  - **A API não pode ficar acessível diretamente pela internet.** Quem chega nela sem passar pelo proxy envia o próprio `X-Forwarded-For` e escolhe o IP que o throttle enxerga (escapa do limite ou bloqueia a vítima). Só o proxy do Next/Vercel deve alcançá-la (rede privada, allowlist de origem ou header secreto do proxy; ver follow-up M2 na ADR 0015).
  - **IP do cliente para o throttle (`x-client-ip`, ADR 0020):** na Vercel, o `req.ip` da API tende a ser o IP de saída da Vercel (compartilhado por todos os usuários: um atacante geraria 429 para todos). Por isso o web descarta `x-forwarded-for`, `forwarded`, `x-real-ip` e `x-client-ip` vindos do navegador e envia `x-client-ip: <IP do cliente>` (tirado do header que a Vercel define). Com `PROXY_SHARED_SECRET` configurada, a API usa esse header para o throttle, o atraso de login e o hash de IP; se estiver ausente ou não for um único IPv4/IPv6 válido, cai para `req.ip`. Sem o segredo (dev/test) o header é ignorado. Como só o proxy com o segredo chega à API, o cliente não consegue forjá-lo.
  - Confira depois do deploy (staging): 11 logins errados seguidos de uma máquina devolvem 429, e de outra máquina (outro IP) continuam 401. Se a outra máquina também receber 429, o web não está enviando `x-client-ip` e todos dividem o IP da Vercel.
- O throttle usa memória do processo: com mais de uma instância da API, o limite vale por instância (ver ADR 0015).
