# P19 — Web: base visual e autenticação (design)

Data: 2026-12-09 · Tarefa 19 do plano (`docs/superpowers/plans/2026-12-07-certificacao-mvp.md`) · Branch única: `feat/P19-web-base` (T19a + T19b, a partir da `dev`)

## Intenção

Subir o `apps/web` com a base que P20, P21 e P22 vão reaproveitar: tokens, tipografia, componentes de `ui/`, o cliente da API, o polling e a proteção de rotas. Depois, entregar o login e o cadastro. A P19 bloqueia toda a parte web, então a base precisa estar pronta para ser reusada, sem ser só tela de login.

**Sensação (decisão do Danilo):** a mesma sensação geral da plataforma Borderless, usada como referência: escura, calma, premium, com um título grande dando o tom. Usamos a **linguagem visual**, nunca a marca: nada de logo, nome, layout ou textos da Borderless. O produto é o Code Pioneers.

**Interface que reage a quem está usando (decisão do Danilo):** animações de destaque nas telas mais usadas. Não é presença de outros usuários: isso exigiria tempo real na API e fica fora do escopo.

## Metas, não-metas e anti-metas

- **Metas:** cumprir os critérios de aceite da Tarefa 19 e entregar primitivas de UI e de animação reaproveitáveis.
- **Não-metas:** presença em tempo real, tema claro, i18n, as telas de P20 a P22 e o **backend** da recuperação de senha.

## Esqueci minha senha (só o front, decisão do Danilo em 2026-12-09)

O projeto não envia e-mail (ADR 0010, regra 13 do CONTEXT). Caminho escolhido: um **código de recuperação** mostrado uma única vez no cadastro, no mesmo padrão da liberação do certificado.
- **Nesta P19:**
  - o link "Esqueci a senha" no login leva a `/recuperar-senha`;
  - a tela tem os campos e-mail, código de recuperação (`XXXX-XXXX-XXXX`, aceita minúsculas e sem hífens) e nova senha;
  - ela chama `POST /auth/password/recover` `{ email, recoveryCode, newPassword }` → 204 → `/login?recuperada=1` ("Senha alterada. Entre com a nova senha.");
  - 422 `INVALID_RECOVERY` → "E-mail ou código de recuperação incorretos.";
  - 429 e erros de rede usam as mensagens comuns.
  - O schema fica **local no web** (`src/lib/recover.ts`) até o backend existir.
- **Fica para uma task futura (P08b, depois da P08), registrada no comentário do PR:**
  - o endpoint, com hash do código, tentativas e throttle;
  - os campos no `User` e a migration;
  - o código devolvido no cadastro e o passo "Guarde este código" na tela de cadastro;
  - a ADR;
  - mover o schema para `@cp/shared/dto/auth`.
- Enquanto a P08b não sai, a tela existe mas a API responde 404. Nesse caso o front mostra "Recuperação de senha ainda não está disponível.".
- **Anti-metas:** animação que distrai na prova (P21 usa o modo quieto), card dentro de card, um segundo acento decorativo, dependência nova, e motion que quebra `prefers-reduced-motion`.

## Abordagens consideradas (animação)

| | Abordagem | Troca |
|---|---|---|
| **A (escolhida)** | CSS (`transition`/`@keyframes` em `transform`/`opacity`) + hooks pequenos (`usePointerGlow` grava `--x/--y`) | Zero dependência, roda no compositor, `reduced-motion` numa regra só. Saídas e molas dão mais trabalho. |
| B | Biblioteca `motion` | Molas e `AnimatePresence` prontos, mas é dependência nova (PR próprio e justificativa) e uns 30 KB a mais. |
| C | WAAPI com hooks próprios | Mais código sem ganho real sobre A no escopo da P19. |

Escolhida: **A**. A `motion` só volta à mesa se a P21 precisar de saídas complexas, e nesse caso num PR separado.

## Direção visual (layout B, escolhido no mockup `auth-v1`)

- **Layout de auth B, centrado:** marca no topo; título serifado grande ("**Prove** o que você sabe.", com "Prove" no acento); o subtítulo abaixo; e o formulário embaixo, numa coluna de até 400 px, **solto no fundo, sem card**. As linhas de luz (SVG com `stroke-dasharray` em drift lento) ficam ao fundo com opacidade baixa.
- **Tokens (`globals.css`, `@theme` do Tailwind 4):**
  - fundo `#0a0a0c`, superfície `#121217`, linhas `rgba(255,255,255,.08)` e `.16`;
  - texto `#f3f2f7`, texto secundário `#9c9aa8`;
  - **acento único `#8b7cf6`** (roxo), com tinta escura `#0c0a17` sobre ele;
  - semânticas: `ok #5fd3a0` (só para aprovado, válido e concluído) e `danger #f58a8a`;
  - curva `--ease-out: cubic-bezier(.23,1,.32,1)`.
- **Tipografia (`next/font/google`, já vem no Next):** Fraunces 600/700 para títulos de destaque e Plus Jakarta Sans 400–700 para o resto.
- **Contraste:** todas as combinações de texto precisam passar AA. Isso é checado pelo axe e, se precisar, os tons de cinza são ajustados.

## Componentes e motion (`src/components/ui/`)

| Peça | O que faz |
|---|---|
| `Button` | `primary` (acento) e `ghost`. Hover com brilho e seta que desliza (só com `hover:hover`), `:active` com `scale(.97)` e `loading` com spinner, `aria-busy` e desabilitado (evita o duplo envio que a P21 exige). |
| `Field` | label + input + dica + erro. No foco, a linha de baixo "acende" da esquerda para a direita e a label clareia. O erro fica ligado por `aria-describedby`. |
| `Alert` | barra lateral `danger`/`ok`, `role="alert"` e um tremor leve (`nudge`, 400 ms) quando aparece. |
| `Tabs` (link) | "Entrar / Criar conta" com indicador deslizante. São **links** para `/login` e `/cadastro`, não abas de estado, para que cada tela tenha sua própria URL. |
| `Reveal` | entrada escalonada (`--i` × 70 ms, translateY de 10 px + fade). |
| `PointerGlow` + `usePointerGlow` | brilho radial que segue o cursor (só `pointerType === 'mouse'`, com `requestAnimationFrame`). |
| `Streaks` | linhas de luz em SVG, decorativas (`aria-hidden`). |
| `Brand` | marca do Code Pioneers. |

`prefers-reduced-motion: reduce` desliga todas as animações e o brilho, e o conteúdo aparece direto. Haverá um atributo de "modo quieto" (`data-motion="quiet"` no contêiner), que só deixa feedback de foco e de toque. A P21 usa isso na prova.

## T19a — base (escopo técnico)

- `next.config.ts`: rewrites `/api/:path*` → `${API_URL}/:path*` e `/.well-known/:path*` → `${API_URL}/.well-known/:path*`. Sem `API_URL`, usa `http://localhost:4000` (dev e E2E). Nos E2E, o `page.route` intercepta antes, no navegador.
- `src/app/layout.tsx` (`lang="pt-BR"`, fontes, tokens) e `src/app/globals.css`.
- `src/lib/api.ts`: `api<T>(path, init?: RequestInit & { schema?: ZodType<T> })` faz `fetch('/api' + path, { credentials: 'include' })`. Num erro, lê o corpo com `apiErrorSchema` de `@cp/shared/dto/auth` e lança **`ApiErrorWeb { code, status }`**. Se o corpo vier fora do formato, o `code` é `HTTP_<status>`. Em 2xx, valida com `schema` quando ele é passado, e um 204 devolve `undefined`.
  - **Renomeado (decisão do Danilo):** o plano chama a classe de `ApiError`; aqui ela se chama `ApiErrorWeb`, para não colidir com o tipo `ApiError` do `@cp/shared`. Atualizar a interface na Tarefa 19 do plano.
- `src/lib/poll.ts`: `pollUntil(fn, done, { intervalMs = 1500, timeoutMs = 90000 })`, que lança erro ao estourar o timeout.
- Proteção de rotas: rotas privadas (`/painel`, `/trilhas`, `/aulas`, `/avaliacao`, `/resultado`, `/certificado`) sem o cookie `cp_session` vão para `/login?next=<caminho>`. É só a checagem de existência do cookie (UX); quem valida é a API. `/verify`, `/login` e `/cadastro` ficam públicos.
  - **Minha decisão:** o Next 16 trocou `middleware.ts` por `proxy.ts`. Uso a convenção nova (`src/proxy.ts`) e atualizo o nome no plano.
- Testes: Vitest (`apps/web/vitest.config.mts`, ambiente node, `fetch` mockado) para `api.test.ts` e `poll.test.ts`, e configuração do Playwright com os projetos 1440/768/390 e `webServer` com `next dev`. Scripts `test`, `e2e`, `dev`, `build` e `typecheck` no `package.json` do web.
- `docs/deploy.md`: seção do web na Vercel (`API_URL` é configurada pelo humano no painel; `PUBLIC_WEB_URL`).

## T19b — autenticação

- `src/app/(auth)/layout.tsx` com o layout B e `login/page.tsx` e `cadastro/page.tsx`, que validam no cliente com `loginSchema`/`registerSchema` de `@cp/shared/dto/auth` e mostram as mensagens em pt-BR.
- Fluxos:
  - cadastro com `POST /auth/register` → 201 → `/trilhas`;
  - login com `POST /auth/login` → 200 → `next` (se for seguro) ou `/painel`.
- `next` só é aceito se for um caminho relativo interno (começa com `/`, sem `//` nem `\`). Isso evita open redirect.
- Mensagens:

| Situação | Mensagem |
|---|---|
| 409 `EMAIL_TAKEN` | "Este e-mail já tem conta." + link "Entrar" |
| 401 `INVALID_CREDENTIALS` | "E-mail ou senha incorretos." |
| 429 | "Muitas tentativas. Espere um minuto e tente de novo." |
| Rede ou 5xx | "Não foi possível conectar. Tente de novo." |
| Senha curta | "A senha precisa de pelo menos 8 caracteres." |

- `e2e/auth.spec.ts` (API mockada com `page.route`):
  - o cadastro redireciona para `/trilhas`;
  - o 409 mostra "Este e-mail já tem conta";
  - `/painel` sem sessão vai para `/login`;
  - axe sem `serious`/`critical` nos 3 viewports.

## Restrições

- Nenhuma dependência nova: Next, Tailwind 4, Zod, Playwright e axe já estão no `package.json`, e o Vitest vem da raiz.
- Imports de `@cp/shared` por subpath. Textos em pt-BR. Nada de segredos.
- Proteção de rotas e redirecionamento revisados pelo security-auditor antes do PR.

## O que fica com quem constrói

Nomes internos, a divisão fina dos componentes, a geometria exata das linhas de luz, as durações finas dentro de 150–400 ms para UI (a entrada pode chegar a 700 ms) e os ajustes de cinza para passar AA.
