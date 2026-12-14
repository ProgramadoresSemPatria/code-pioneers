# 0018 — CSP do web com nonce (P20b)

- **Status:** aceita · 2026-12-12

## Contexto
O web renderiza conteúdo de aula (markdown) e embute o player do YouTube (ADR 0017, que já previa `frame-src https://www.youtube-nocookie.com`). Sem Content-Security-Policy, qualquer XSS que escape das defesas (sem `dangerouslySetInnerHTML`, sem `rehype-raw`) executaria sem freio. O Next injeta scripts inline (bootstrap, dados RSC), então uma CSP estrita precisa autorizá-los sem `'unsafe-inline'`.

## Decisão
1. **CSP por request no `apps/web/src/proxy.ts`**, com nonce gerado por Web Crypto (`crypto.getRandomValues`, 16 bytes em base64). O proxy passa `x-nonce` e `Content-Security-Policy` no request (o Next lê o nonce da CSP e o aplica aos scripts do framework) e põe a CSP no response, inclusive no redirect de rota privada. O matcher usa exclusões explícitas (`api/`, `_next/`, `.well-known/`, `favicon.ico`), em vez de pular qualquer caminho com ponto: `/aulas/x.y`, `/nao-existe.php` ou `/apiqualquer` também recebem CSP e a decisão de redirect (`routeDecision` aceita caminhos com ponto). O app não tem `public/` nem arquivos de metadata (icon, sitemap, manifest); se algum for criado, entra na exclusão do matcher. Em produção, `dev` só vale quando `NODE_ENV === 'development'` (falha fechado).
2. **Política** (função pura `buildCsp` em `apps/web/src/lib/csp.ts`):
   `default-src 'self'; script-src 'self' 'nonce-<n>' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`.
3. **`style-src 'unsafe-inline'`:** o React emite atributos `style={}`, e atributos não aceitam nonce. O risco é menor que o de script (não executa código) e fica registrado aqui.
4. **`'unsafe-eval'` só em dev** (`NODE_ENV === 'development'`, a mesma regra do proxy), exigido pelo React/Next em desenvolvimento. Produção e test não usam.
5. **Renderização por request:** o nonce muda a cada resposta, então nenhuma página pode ser pré-renderizada. O layout raiz tem `export const dynamic = 'force-dynamic'`.
6. **zod sem JIT no navegador:** o zod 4 testa `Function("")` ao construir schemas de objeto; sem `'unsafe-eval'` isso gera `securitypolicyviolation` (o try/catch engole o erro, mas a violação é reportada). Em vez de liberar `unsafe-eval`, o cliente roda `z.config({ jitless: true })` (`lib/zod-config.ts`). Como o teste acontece na construção dos schemas, a config precisa rodar antes dos DTOs: ela é importada por `apps/web/src/instrumentation-client.ts`, que o Next 16 executa no cliente antes do código da aplicação. O `zod` do web e o de `@cp/shared` resolvem para o mesmo pacote (`zod@4.6.7`), logo a config vale para os dois. Só desliga uma otimização (a validação é a mesma); o servidor não é afetado.
7. **`sandbox` no iframe do player:** `allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox`. O player e o `postMessage` (origem `https://www.youtube-nocookie.com`) seguem funcionando. Ficam bloqueados: navegação do topo (`allow-top-navigation`), formulários, modais (`alert`), download e pointer lock.

## Alternativas consideradas
- **CSP fixa no `next.config` (`headers()`):** mantém páginas estáticas, mas exige `script-src 'unsafe-inline'` para os scripts inline do Next, o que anula a proteção contra XSS.
- **CSP só com hashes:** os scripts inline do Next mudam a cada build e a cada página; inviável de manter.
- **`style-src` com nonce:** não cobre atributos `style={}`; exigiria remover todo estilo inline do React.
- **Manter a sondagem do zod e liberar `'unsafe-eval'`:** enfraquece `script-src` à toa.

## Consequências
- Toda página é renderizada por request (custo de CPU maior, sem cache estático de HTML). Aceitável: as telas são privadas e dependem de sessão.
- Qualquer script, estilo remoto, imagem externa, fonte ou `fetch` para outra origem passa a ser bloqueado até a CSP ser ampliada por nova decisão. `next/font` é servido da própria origem (autohospedado no build), então segue permitido.
- Um `<Script>` novo recebe o nonce automaticamente; leitura manual via `headers()` só se for preciso.
- O HTML sai com `Cache-Control` `no-store`/`private` (coberto no E2E), então nenhum cache intermediário reaproveita um nonce.
- **Consequência conhecida, `/_global-error`:** é a única rota pré-renderizada no build (HTML estático da tela de erro global do Next), logo seus `<script>` não têm nonce e, com `'strict-dynamic'`, o navegador os bloqueia: a tela mostra o texto do erro, mas não hidrata (o botão de tentar de novo não funciona; recarregar a página resolve). Não criamos `global-error.tsx` próprio nem arquitetura nova para isso; reavaliar se a tela de erro global passar a importar.
- Verificado com `next dev`: o websocket do HMR (`ws://localhost/_next/hmr`) conecta sob `connect-src 'self'` (CSP3 cobre ws/wss da mesma origem), sem violações; não foi preciso acrescentar `ws:`.
- E2E (`apps/web/e2e/csp.spec.ts`) falha se houver violação de CSP nas telas principais, se o header faltar ou se o `sandbox` mudar.
- **Fora de escopo (vão para a P20c):** HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- **`Permissions-Policy` (P20c):** tem `microphone=()`. Quando entrar o modo áudio da checagem (o schema já prevê `audioUrl`), trocar para `microphone=(self)`.
- **Camada única por header:** o `headers()` do web também se aplica a `/api/*` reescrito para a API. Se a API ganhar helmet, escolher uma camada só por header, para não duplicar nem divergir.

## Adendo (P24, 2026-12-13)
- **Relatório de violação:** a política ganhou `report-uri /api/csp-report; report-to csp` e o header `Reporting-Endpoints` (ADR 0030).
- **`/_global-error`:** a consequência acima foi **aceita** para o MVP (recarregar resolve).
- **Player do YouTube não verificado em produção:** as 18 aulas do MVP são `TEXT`, sem `contentUrl`. `frame-src https://www.youtube-nocookie.com`, o `sandbox` e o progresso por `postMessage` só foram cobertos no E2E. Validar em produção quando entrar a primeira aula `VIDEO` (follow-up no `backlog.md`).
- **Conferido em produção (`curl -I`, 13/12):** nonce diferente a cada request, `Cache-Control: private, no-cache, no-store`, `X-Vercel-Cache: MISS`; HSTS segue sem `preload` (o domínio é `*.vercel.app`, não é nosso).
