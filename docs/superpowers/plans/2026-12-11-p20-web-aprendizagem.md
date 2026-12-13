# P20 · Web: trilhas, painel, aulas e integridade: plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa por tarefa. Os passos usam checkbox (`- [ ]`).

**Objetivo:** as telas da aprendizagem (`/trilhas`, `/painel`, `/aulas/[lessonId]` com a checagem de entendimento) e a captura dos sinais de integridade no navegador (`useIntegrityCapture`, usado também pela P21).

**Arquitetura:** páginas do App Router com um `page.tsx` server (só `metadata`) e uma `*View.tsx` client, no padrão de `src/app/conta/`. Toda chamada passa por `api()` (`src/lib/api.ts`) com o schema Zod de `@cp/shared/dto/*`. O polling usa o `pollUntil` de `src/lib/poll.ts` (não reimplementar). A lógica com regra fica em módulos puros testados no Vitest (ambiente `node`, sem DOM). Os hooks e as telas são cobertos pelo Playwright com a API mockada (`page.route`).

**Tecnologias:** Next 16 (App Router; ler `node_modules/next/dist/docs/` antes, ver `apps/web/AGENTS.md`), React 19, Tailwind 4, Zod 4, Vitest, Playwright + `@axe-core/playwright`, `react-markdown` (dependência nova, PR próprio: Tarefa 2).

**Spec:** a tarefa P20 colada pelo Danilo (igual à "Tarefa 20" de `docs/superpowers/plans/2026-12-07-certificacao-mvp.md`) e as decisões de 2026-12-11 abaixo.

## Decisões do Danilo (2026-12-11)

1. **Conteúdo da aula vem de `GET /lessons/:id`** (contrato novo, `lessonViewSchema`). A P20 consome com mock; o backend implementa na P11.
2. **Markdown com `react-markdown`**, sem HTML cru. A dependência entra num PR só dela. A P21 reaproveita o componente.
3. **YouTube por `postMessage`, sem script de terceiro:** iframe `youtube-nocookie.com` com `enablejsapi=1`; aceita só mensagens da origem do YouTube vindas do `contentWindow` do iframe.
4. **`useIntegrityCapture` também liga no campo "Explique com suas palavras"** (sem `assessmentId`).

## Restrições globais

- Textos da interface em pt-BR, com estas frases exatas: "Você só pode cursar uma trilha. Confirmar?", "Você já tem uma trilha ativa", "Iniciar prova", "Marcar como lida", "Explique com suas palavras", "Nível {n}", "Avaliação pendente", "Tentar de novo".
- Importar por subpath (`@cp/shared/dto/enrollment`), nunca por barril. `packages/shared` continua puro.
- Erro da API chega como `ApiErrorWeb { code, status }`; a UI decide pelo `code`. 401 → `router.replace('/login?next=' + encodeURIComponent(caminho))`, como em `ContaView`.
- Visual "Borderless" existente: tokens de `globals.css` (`--color-*`, `cp-btn`), componentes de `components/ui/` (`Button` com `loading`, `Alert`, `Field`, `Reveal`), sem cards dentro de cards, animações só em CSS e respeitando `prefers-reduced-motion`. Antes de desenhar, rodar as skills `frontend-design` e `emil-design-eng`.
- Nada de JS de terceiro na nossa origem. Não desabilitar lint, testes nem checagens.
- Branch `feat/P20-web-aprendizagem` (a partir da `dev`). Commits em Conventional Commits pt-BR. O título do PR e a mensagem do squash: `feat(web): trilhas, painel, aulas e checagem de entendimento`.
- Pronto = `pnpm lint && pnpm typecheck && pnpm test` e `pnpm --filter web e2e` verdes nos 3 viewports (1440/768/390), axe sem `serious`/`critical`.

## Foco de revisão

1. **Duplo clique** em "Confirmar" (matrícula), "Marcar como lida" e "Enviar explicação" → exatamente 1 requisição.
2. **Recarregar a aula com o check `PENDING`** → retoma o polling pelo `checkId` e mostra o nível quando chega `DONE`.
3. **Polling estoura os 90 s** → não trava nem fica girando: mostra "A avaliação está demorando." e o botão "Verificar de novo".
4. **Pular o vídeo até o fim** não conta como assistido: o rastreador só soma avanços de 0 a 2 s entre leituras.
5. **Mais de 50 eventos de integridade no lote** → o envio é dividido em lotes de até 50 (o servidor recusa 51); falha no `sendBeacon` não lança erro nem quebra a tela.

Cada item tem um teste na tarefa dona (marcado com **[FR n]**).

## Mapa de arquivos

| Arquivo | Responsabilidade | Tarefa |
|---|---|---|
| `packages/shared/src/dto/enrollment.ts` (mod.) | `lessonViewSchema`, `LessonView` | 1 |
| `packages/shared/test/dto/enrollment.test.ts` (mod.) | testes do schema | 1 |
| `docs/adr/0017-conteudo-da-aula-e-player.md` | decisões 1–3 | 1 |
| `docs/superpowers/plans/2026-12-07-certificacao-mvp.md` (mod.) | T11 ganha `GET /lessons/:id`; T20 aponta para este plano | 1 |
| `apps/web/package.json`, `pnpm-lock.yaml` | `react-markdown` | 2 (PR próprio) |
| `apps/web/src/lib/integrity/detect.ts` (+ `.test.ts`) | `isFastTyping`, `FastTypingWindow` | 3 |
| `apps/web/src/lib/integrity/queue.ts` (+ `.test.ts`) | fila de eventos, lotes de 50, envio | 3 |
| `apps/web/src/lib/integrity/capture.ts` | hook `useIntegrityCapture` | 3 |
| `apps/web/src/app/trilhas/{page.tsx,TrilhasView.tsx}` | escolha da trilha | 4 |
| `apps/web/src/app/painel/{page.tsx,PainelView.tsx}` | módulos, progresso, "Iniciar prova" | 5 |
| `apps/web/src/lib/youtube.ts` (+ `.test.ts`) | `youtubeId`, `createWatchTracker`, `parsePlayerMessage` | 6 |
| `apps/web/src/components/Markdown.tsx` | render seguro de markdown | 7 |
| `apps/web/src/components/lesson/VideoPlayer.tsx` | iframe + envio a cada 15 s | 7 |
| `apps/web/src/components/lesson/ComprehensionPanel.tsx` | explicação → polling → nível | 8 |
| `apps/web/src/app/aulas/[lessonId]/{page.tsx,AulaView.tsx}` | tela da aula | 7, 8 |
| `apps/web/e2e/fixtures/aprendizagem.ts` | mocks (`comSessao`, `mockOverview`, `mockLesson`…) | 4 (criado), 5, 7, 8 (ampliado) |
| `apps/web/e2e/aulas.spec.ts` | E2E + axe das 3 telas | 4, 5, 7, 8 |

**Donos e paralelismo:** Tarefa 1 → `backend-engineer`; Tarefas 2–8 → `frontend-engineer`. As Tarefas 3 e 6 não dependem de nada e podem rodar em paralelo com a 4. As Tarefas 4, 5, 7 e 8 editam `e2e/aulas.spec.ts` e `e2e/fixtures/aprendizagem.ts`: **em sequência**. A Tarefa 7 precisa da 2 mergeada (ou da branch dela como base).

---

### Task 1 (Tarefa 1): contrato `GET /lessons/:id` e ADR 0017 [backend-engineer]

**Arquivos:**
- Modificar: `packages/shared/src/dto/enrollment.ts`
- Testar: `packages/shared/test/dto/enrollment.test.ts`
- Criar: `docs/adr/0017-conteudo-da-aula-e-player.md` (0016 já está na `feat/P09-matricula`)
- Modificar: `docs/superpowers/plans/2026-12-07-certificacao-mvp.md` (Tarefas 11 e 20)

**Interfaces (produz):**
```ts
export const lessonViewSchema: z.ZodType<LessonView>;
export type LessonView = {
  id: string;
  title: string;
  type: 'VIDEO' | 'TEXT';
  durationSec: number;
  contentUrl: string | null;        // só VIDEO; URL https do YouTube
  markdown: string;                 // aula sem as seções "Explique com suas palavras" e "Resumo para a IA"
  explainPrompt: string;            // texto da seção "Explique com suas palavras"
  module: { id: string; title: string };
  progress: { watchedSeconds: number; completed: boolean };
  comprehension: (ComprehensionView & { checkId: string }) | null;  // tentativa atual
};
```
Contrato HTTP (documentado no plano mestre, na T11): `GET /lessons/:id` → 200 `LessonView`; aula de módulo travado → 403 `MODULE_LOCKED`; aula de trilha sem matrícula do aluno ou inexistente → 404 `NOT_FOUND`.

- [ ] **Passo 1: testes que falham** em `enrollment.test.ts`, `describe('lessonViewSchema')`: aceita uma aula TEXT (`contentUrl: null`, `comprehension: null`); aceita VIDEO com `comprehension: { checkId: 'c1', status: 'PENDING', aiLevel: null, aiFeedback: null }`; recusa chave extra (`gabarito: 'x'`); recusa `contentUrl: 'http://youtube.com/…'` (não https, usar `httpsUrl` de `safe-schemas.ts`); recusa `aiLevel: 6`.
- [ ] **Passo 2:** `pnpm --filter @cp/shared test -- enrollment` → FAIL (`lessonViewSchema` não existe).
- [ ] **Passo 3:** implementar `lessonViewSchema` com `z.strictObject`, reaproveitando `comprehensionViewSchema.extend({ checkId: z.string() })`.
- [ ] **Passo 4:** mesmo comando → PASS; `pnpm typecheck` verde.
- [ ] **Passo 5:** ADR 0017 (Contexto → Decisão → Alternativas → Consequências) com as decisões 1–3. Consequências: a P11 implementa a rota; a CSP futura precisa de `frame-src https://www.youtube-nocookie.com`; `react-markdown` sem `rehype-raw`. Atualizar a T11 do plano mestre (nova rota e erros) e pôr na T20 um link para este plano.
- [ ] **Passo 6: commit** `feat(shared): contrato da aula (GET /lessons/:id) e ADR 0017`

### Task 2 (Tarefa 2): dependência `react-markdown` (PR próprio) [frontend-engineer]

**Arquivos:** `apps/web/package.json`, `pnpm-lock.yaml`. Nada mais.

- [ ] **Passo 1:** branch `feat/P20a-dep-react-markdown` a partir da `dev`; `pnpm --filter web add react-markdown@<última estável> --save-exact` (o projeto fixa versões sem `^`).
- [ ] **Passo 2:** `pnpm install --frozen-lockfile && pnpm --filter web build && pnpm --filter web typecheck` verdes.
- [ ] **Passo 3:** PR para a `dev` com a justificativa preenchida na hora, com os dados reais do npm (não inventar): nome, mantenedor (org `remarkjs`/unifiedjs), downloads semanais, licença, tamanho, e as alternativas descartadas (renderizador próprio: mais código para manter; HTML sanitizado na API: exige sanitizador e `dangerouslySetInnerHTML`). Commit `chore(web): adiciona react-markdown`.
- [ ] **Passo 4:** depois do merge, `git rebase origin/dev` na `feat/P20-web-aprendizagem` (ou basear a Tarefa 7 nessa branch enquanto o PR não sai).

### Task 3 (Tarefa 3): detecção e captura de integridade [frontend-engineer]

**Arquivos:**
- Criar: `apps/web/src/lib/integrity/detect.ts`, `detect.test.ts`, `queue.ts`, `queue.test.ts`, `capture.ts`

**Interfaces (produz):**
```ts
// detect.ts
export function isFastTyping(i: { insertedChars: number; elapsedMs: number; viaPaste: boolean }): boolean; // ≥ 200 em < 1000 ms, sem paste
export class FastTypingWindow { // janela deslizante de 1000 ms
  constructor(now?: () => number);
  /** Registra uma inserção; devolve { chars, ms } na primeira vez que a janela passa do limite (e zera a janela), senão null. */
  push(insertedChars: number, viaPaste: boolean): { chars: number; ms: number } | null;
}
// queue.ts
export type ClientEvent = IntegrityEventsInput['events'][number]; // de @cp/shared/dto/integrity
export function createIntegrityQueue(o: { send: (body: string) => boolean | Promise<unknown> }): {
  push(e: ClientEvent): void;
  flush(): void;   // envia tudo em lotes de até 50; esvazia a fila; nunca lança
  size(): number;
};
export function beaconSend(body: string): boolean; // navigator.sendBeacon('/api/integrity-events', Blob json); sem sendBeacon → fetch keepalive
// capture.ts
export function useIntegrityCapture(o: { assessmentId?: string; enabled: boolean }): {
  bind: { onPaste: (e: React.ClipboardEvent<HTMLElement>) => void; onInput: (e: React.FormEvent<HTMLElement>) => void };
};
```

- [ ] **Passo 1: testes que falham** em `detect.test.ts`:
```ts
expect(isFastTyping({ insertedChars: 200, elapsedMs: 999, viaPaste: false })).toBe(true);
expect(isFastTyping({ insertedChars: 200, elapsedMs: 999, viaPaste: true })).toBe(false);
expect(isFastTyping({ insertedChars: 199, elapsedMs: 500, viaPaste: false })).toBe(false);
expect(isFastTyping({ insertedChars: 300, elapsedMs: 1000, viaPaste: false })).toBe(false);
// FastTypingWindow com relógio falso: 4 × 50 chars em 0/200/400/600 ms → { chars: 200, ms: 600 } no 4º push e null antes;
// os mesmos 200 chars espalhados em 1200 ms → sempre null; um push de paste não conta na janela.
```
  E em `queue.test.ts` (**[FR 5]**): 120 eventos + `flush()` → `send` chamado 3 vezes com 50, 50 e 20 eventos (`JSON.parse(body).events.length`), e cada corpo passa em `integrityEventsSchema`; `flush()` com fila vazia não chama `send`; `send` que lança → `flush()` não lança e a fila fica vazia.
- [ ] **Passo 2:** `pnpm --filter web test -- integrity` → FAIL.
- [ ] **Passo 3:** implementar `detect.ts` e `queue.ts`. Em `capture.ts`, o hook (`'use client'`), quando `enabled`:
  - `onPaste`: `push({ type: 'paste', payload: { length: texto colado.length }, … })`.
  - `onInput`: `viaPaste` = `inputType` é `insertFromPaste` ou `insertFromDrop`; os caracteres inseridos vêm da diferença de tamanho do `value` (só se positiva); se `FastTypingWindow.push` devolver algo → `fast_typing` com `payload: { chars, ms }`.
  - `visibilitychange`: ao ficar `hidden` guarda o início; ao voltar → `tab_blur` com `payload: { durationMs }`.
  - `setInterval(flush, 10_000)`; no unmount e em `pagehide`: fecha o `tab_blur` aberto e chama `flush()`. Todo evento leva `occurredAt: new Date().toISOString()` e o `assessmentId`, se houver. Nunca manda `severity`.
  - `enabled: false` → handlers viram no-op e nenhum listener nem timer é criado.
- [ ] **Passo 4:** `pnpm --filter web test -- integrity` → PASS; `pnpm --filter web typecheck` verde.
- [ ] **Passo 5: commit** `feat(web): detecção de digitação rápida e captura de integridade`

### Task 4 (Tarefa 4): `/trilhas` [frontend-engineer]

**Arquivos:**
- Criar: `apps/web/src/app/trilhas/page.tsx`, `TrilhasView.tsx`, `apps/web/e2e/fixtures/aprendizagem.ts`
- Testar: `apps/web/e2e/aulas.spec.ts`

**Interfaces:**
- Consome: `GET /trails` (`z.array(trailSummarySchema)`), `POST /enrollments` (`createEnrollmentSchema` → `enrollmentCreatedSchema`).
- Produz (fixtures): `comSessao(page)` (cookie `cp_session` + `GET /api/auth/me`, como em `conta.spec.ts`), `TRILHAS` (3 `TrailSummary`), `mockTrilhas(page)`, `expectSemViolacoes(page)` (axe sem `serious`/`critical`).

- [ ] **Passo 1: testes que falham** em `aulas.spec.ts`, `test.describe('/trilhas')`:
  - mostra 3 cartões (`getByRole('article')` ou `listitem` com o nome de cada trilha);
  - "Escolher" abre um `dialog` com "Você só pode cursar uma trilha. Confirmar?"; "Cancelar" fecha sem requisição;
  - confirmar → `POST /api/enrollments` com `{ trailSlug }` → 201 → URL `/painel`;
  - **409 `ACTIVE_ENROLLMENT`** → mostra "Você já tem uma trilha ativa" e o link "Ir para o painel" (`href="/painel"`);
  - **[FR 1]** duplo clique em "Confirmar" → 1 `POST` (contar no `page.route`; responder com atraso de 300 ms);
  - axe sem violações com o diálogo aberto.
- [ ] **Passo 2:** `pnpm --filter web e2e -- aulas.spec.ts -g trilhas` → FAIL.
- [ ] **Passo 3:** implementar. Diálogo com `<dialog>` nativo + `showModal()` (foco preso e Esc de graça; foco volta ao botão que abriu). Cartões com `Reveal`. Outros erros → `Alert` genérico "Não foi possível matricular. Tente de novo.". 401 → login.
- [ ] **Passo 4:** mesmo comando → PASS nos 3 projetos.
- [ ] **Passo 5: commit** `feat(web): tela de escolha da trilha`

### Task 5 (Tarefa 5): `/painel` [frontend-engineer]

**Arquivos:** criar `apps/web/src/app/painel/page.tsx`, `PainelView.tsx`; ampliar a fixture e `aulas.spec.ts`.

**Interfaces:**
- Consome: `GET /enrollments/me` (`enrollmentOverviewSchema`).
- Produz (fixtures): `overview(opts?: { nivel1Unlocked?: boolean; canStartExam?: boolean }): EnrollmentOverview` (Fundamentos liberado com 3 aulas, Nível 1 travado por padrão) e `mockOverview(page, o)`.

- [ ] **Passo 1: testes que falham**, `test.describe('/painel')`:
  - **o Nível 1 aparece travado:** o módulo tem o texto "Travado" (ícone de cadeado com `aria-hidden` + texto visível ou `sr-only`), e as aulas dele não são links (`getByRole('link', { name: <aula do N1> })` → count 0);
  - as aulas do módulo liberado são links para `/aulas/<id>`;
  - progresso: "1 de 6 aulas concluídas" (com 1 aula concluída) e, numa aula com `comprehension.aiLevel: 4`, o texto "Nível 4";
  - "Iniciar prova" desabilitado com `canStartExam: false` e habilitado (link para `/avaliacao/prova`) com `true`;
  - `enrollment: null` → texto "Você ainda não escolheu uma trilha" e link para `/trilhas`;
  - axe sem violações.
- [ ] **Passo 2:** `pnpm --filter web e2e -- aulas.spec.ts -g painel` → FAIL.
- [ ] **Passo 3:** implementar. Módulos ordenados por `position`. Progresso em texto (e uma barra com `role="progressbar"` + `aria-valuenow`/`aria-valuemax`). "Iniciar prova" desabilitado = `<button disabled>` com o motivo em `aria-describedby` ("Conclua todas as aulas para liberar a prova."). 401 → login.
- [ ] **Passo 4:** mesmo comando → PASS nos 3 projetos.
- [ ] **Passo 5: commit** `feat(web): painel da trilha com módulos e progresso`

### Task 6 (Tarefa 6): utilitários do YouTube [frontend-engineer]

**Arquivos:** criar `apps/web/src/lib/youtube.ts`, `youtube.test.ts`.

**Interfaces (produz):**
```ts
export const YT_ORIGINS: readonly string[]; // ['https://www.youtube-nocookie.com', 'https://www.youtube.com']
export function youtubeId(url: string): string | null;   // watch?v=, youtu.be/, /embed/; id /^[\w-]{11}$/; host fora do YouTube → null
export function embedUrl(id: string, origin: string): string; // https://www.youtube-nocookie.com/embed/{id}?enablejsapi=1&origin=…&rel=0
export function parsePlayerMessage(origin: string, data: unknown): { currentTime: number; playing: boolean } | null;
  // só YT_ORIGINS; data em string JSON; event 'infoDelivery' com info.currentTime (número) e/ou info.playerState (1 = tocando)
export function createWatchTracker(initialSeconds: number, durationSec: number): {
  update(currentTime: number, playing: boolean): void; // soma só avanços 0 < Δ ≤ 2 s enquanto playing
  seconds(): number;                                   // inteiro, limitado a durationSec
};
```

- [ ] **Passo 1: testes que falham:** `youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')`, `('https://youtu.be/dQw4w9WgXcQ?t=3')` e `/embed/` → `'dQw4w9WgXcQ'`; `('https://evil.com/watch?v=dQw4w9WgXcQ')` → null; `parsePlayerMessage('https://evil.com', …)` → null; JSON inválido → null. **[FR 4]** tracker: updates 0, 1, 2, 3 tocando → 3; depois 3 → 300 (pulo) → continua 3; pausado não soma; nunca passa de `durationSec`; começa em `initialSeconds`.
- [ ] **Passo 2:** `pnpm --filter web test -- youtube` → FAIL.
- [ ] **Passo 3:** implementar (funções puras, sem DOM).
- [ ] **Passo 4:** mesmo comando → PASS.
- [ ] **Passo 5: commit** `feat(web): utilitários do player do YouTube`

### Task 7 (Tarefa 7): `/aulas/[lessonId]`: conteúdo, vídeo e "Marcar como lida" [frontend-engineer]

**Arquivos:** criar `apps/web/src/app/aulas/[lessonId]/page.tsx`, `AulaView.tsx`, `apps/web/src/components/Markdown.tsx`, `apps/web/src/components/lesson/VideoPlayer.tsx`; ampliar a fixture e `aulas.spec.ts`.

**Interfaces:**
- Consome: `GET /lessons/:id` (`lessonViewSchema`, Tarefa 1); `POST /lessons/:id/progress` (`lessonProgressSchema` → `lessonProgressResultSchema`); `youtube.ts` (Tarefa 6); `react-markdown` (Tarefa 2).
- Produz: `<Markdown source={string} />`, para a P21 usar no desafio; `<VideoPlayer lessonId durationSec contentUrl initialSeconds onCompleted={() => void} />`. Fixture: `lessonText(o?)`, `lessonVideo(o?)`, `mockLesson(page, lesson)`; bloquear `**/youtube-nocookie.com/**` com uma resposta vazia em todos os testes.

- [ ] **Passo 1: testes que falham**, `test.describe('/aulas')`:
  - aula TEXT mostra o título, o markdown renderizado (um `heading` da aula) e "Marcar como lida"; clicar → `POST /api/lessons/l1/progress` com `{ completed: true }` → aparece o campo "Explique com suas palavras"; **[FR 1]** duplo clique → 1 POST;
  - markdown com `<script>` e `[x](javascript:alert(1))` não executa nada nem gera `href="javascript:…"`;
  - aula VIDEO mostra um iframe com `title` igual ao da aula e `src` começando com `https://www.youtube-nocookie.com/embed/`;
  - aula já concluída abre direto com o campo de explicação;
  - 403 `MODULE_LOCKED` → "Este módulo ainda está travado." + link para `/painel`; 404 → "Aula não encontrada.";
  - axe sem violações (TEXT e VIDEO).
- [ ] **Passo 2:** `pnpm --filter web e2e -- aulas.spec.ts -g aulas` → FAIL.
- [ ] **Passo 3:** implementar.
  - `Markdown`: `react-markdown` sem `rehype-raw` (HTML cru é ignorado com `skipHtml`); links externos com `target="_blank" rel="noopener noreferrer"`; estilos tipográficos nos tokens existentes.
  - `VideoPlayer`: iframe com `embedUrl(id, location.origin)`; no `load`, manda `{"event":"listening"}` para o `contentWindow` com `targetOrigin` = a origem do embed; escuta `message` só quando `e.source === iframe.contentWindow` e `parsePlayerMessage` aceita; a cada 15 s, se `seconds()` mudou, faz `POST progress { watchedSeconds }`; também no unmount (`fetch` com `keepalive`); `completed: true` na resposta → `onCompleted()`. Mostra "Assistido: m:ss de m:ss" e, abaixo, "Assista a pelo menos 80% para continuar.". `contentUrl` sem id válido → `Alert` "Vídeo indisponível." (sem iframe).
- [ ] **Passo 4:** mesmo comando → PASS nos 3 projetos.
- [ ] **Passo 5: commit** `feat(web): tela da aula com vídeo e texto`

### Task 8 (Tarefa 8): checagem de entendimento [frontend-engineer]

**Arquivos:** criar `apps/web/src/components/lesson/ComprehensionPanel.tsx`; usar em `AulaView.tsx`; ampliar a fixture e `aulas.spec.ts`.

**Interfaces:**
- Consome: `POST /lessons/:id/comprehension` (`comprehensionSubmitSchema` → 202 `comprehensionAcceptedSchema`), `GET /comprehension/:checkId` (`comprehensionViewSchema`), `pollUntil` (com `signal` de um `AbortController` abortado no unmount), `useIntegrityCapture({ enabled: true })` (Tarefa 3).
- Produz: `<ComprehensionPanel lessonId prompt={explainPrompt} initial={LessonView['comprehension']} />`.

- [ ] **Passo 1: testes que falham**, `test.describe('checagem de entendimento')`:
  - **enviar a explicação mostra "Nível 4" depois do polling:** `POST` → 202 `{ checkId: 'c1' }`; `GET /api/comprehension/c1` responde `PENDING` na 1ª chamada e `DONE`/`aiLevel: 4`/`aiFeedback` na 2ª → aparecem "Nível 4" e o feedback; enquanto `PENDING`, o status "Avaliando sua explicação…" fica numa região `aria-live="polite"`;
  - `FAILED_AI` → "Avaliação pendente" e "Tentar de novo"; clicar reenvia o **mesmo** texto (2º `POST` com o mesmo `responseText`) e segue o polling;
  - texto com menos de 30 caracteres → botão desabilitado e o contador "12/3000" visível; nenhum POST;
  - **[FR 1]** duplo clique em "Enviar explicação" → 1 POST;
  - **[FR 2]** `lesson.comprehension = { checkId: 'c9', status: 'PENDING', … }` ao abrir → faz polling em `/api/comprehension/c9` sem novo POST e mostra o nível;
  - **[FR 3]** com `page.clock` (`install` + `runFor(91_000)`) e `GET` sempre `PENDING` → "A avaliação está demorando." e "Verificar de novo", que volta a consultar o mesmo `checkId`;
  - colar no campo → um `POST /api/integrity-events` com `type: 'paste'` chega no máximo depois de 10 s (`page.clock.runFor(10_000)`) e não tem `severity`;
  - axe sem violações com o resultado na tela.
- [ ] **Passo 2:** `pnpm --filter web e2e -- aulas.spec.ts -g entendimento` → FAIL.
- [ ] **Passo 3:** implementar. Textarea com `label` "Explique com suas palavras", `explainPrompt` como descrição (`aria-describedby`), `maxLength={3000}`, contador, `{...bind}` do hook. Estados: `idle | sending | polling | done | failed | timeout`. 409 `LESSON_NOT_COMPLETED` → "Conclua a aula antes de enviar.". Resultado "Nível {n}" (de 1 a 5) + feedback em texto puro (nunca HTML) + "Enviar nova explicação" (uma nova tentativa substitui a anterior).
- [ ] **Passo 4:** mesmo comando → PASS nos 3 projetos.
- [ ] **Passo 5: commit** `feat(web): checagem de entendimento com polling`

### Task 9 (Tarefa 9): fechamento [reviewer + security-auditor]

- [ ] **Passo 1:** `pnpm lint && pnpm typecheck && pnpm test && pnpm --filter web e2e` → tudo verde, com `detect.test.ts` e `e2e/aulas.spec.ts` passando em `desktop-1440`, `tablet-768` e `mobile-390`.
- [ ] **Passo 2:** `security-auditor` no diff (foco: `postMessage`/origem, markdown/XSS, `sendBeacon` e conteúdo do aluno, nada de gabarito ou segredo no cliente) e `/security-review`. Achados voltam para o `frontend-engineer`.
- [ ] **Passo 3:** agente `reviewer` (só quebras de integração).
- [ ] **Passo 4:** `docs/backlog.md`: P20 → "feito (web; `GET /lessons/:id` pendente na P11)". Revisar a memória (`revisar-memoria-ao-fim-da-task`).
- [ ] **Passo 5:** PR `feat/P20-web-aprendizagem` → `dev`, título `feat(web): trilhas, painel, aulas e checagem de entendimento`, citando a ADR 0017 e o PR da Tarefa 2. Nada de push na `main`.

## Fora do escopo (registrado)

- Implementar `GET /lessons/:id` na API → P11 (`feat/P11-aulas`).
- CSP com `frame-src` para o YouTube → task de CSP/headers (follow-up da P19).
- Tela da prova que usa `useIntegrityCapture` com `assessmentId` → P21.
