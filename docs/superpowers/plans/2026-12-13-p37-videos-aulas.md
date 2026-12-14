# P37: Vídeo de apoio nas aulas: plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development ou superpowers:executing-plans para executar este plano tarefa por tarefa. Os passos usam checkbox (`- [ ]`).

**Objetivo:** cada uma das 18 aulas ganha um vídeo de apoio do YouTube, de terceiros e em pt-BR, exibido acima do texto, com créditos e um "guia do vídeo" escrito por nós, sem mudar a regra de conclusão.

**Arquitetura:** a aula continua `TEXT` (Opção A). O vídeo fica no `trail.json` como objeto `video` opcional da aula, e o guia em `content/<trilha>/videos/<aula>.md`. A API lê os dois do `ContentService` a cada pedido, como já faz com o markdown. Por isso nada muda no banco nem no seed, e não há migration. O web mostra um player sem rastreio (sem `enablejsapi`) e o guia num `<details>`.

**Stack:** Zod (`@cp/shared`), NestJS + `ContentService`, Next.js + Playwright + axe.

**Spec:** a descrição da task P37 (colada na conversa e registrada no `docs/backlog.md` pela Tarefa 1) e as decisões aprovadas pelo Danilo em 2026-12-13: Opção A, vídeos prontos de terceiros e um guia do vídeo no lugar da transcrição literal.

## Restrições globais

- A aula continua `TEXT` e só conclui com "Marcar como lida". `watchedSeconds` nunca conclui uma aula `TEXT`.
- O embed é sempre `https://www.youtube-nocookie.com/embed/<id>`. O `trail.json` só aceita URL `https` de `www.youtube.com`, `youtube.com`, `m.youtube.com`, `youtu.be` ou `www.youtube-nocookie.com`, com id de 11 caracteres `[\w-]`.
- `video.durationSec`: inteiro, maior que 0 e no máximo 14 400.
- Créditos sempre visíveis: título do vídeo, nome do canal e link "Assistir no YouTube" (`target="_blank" rel="noopener noreferrer"`).
- O guia é escrito por nós, não é transcrição literal. Ele não contradiz o texto da aula nem ensina nada que esteja fora do "Resumo para a IA".
- `video.reviewed: false` até a revisão cruzada humana. O `content:check --require-complete` reprova enquanto houver vídeo sem revisão (mesmo modelo das questões).
- A CSP não muda (`frame-src https://www.youtube-nocookie.com` já existe).
- Sem dependência nova, sem migration, sem `.env`. Textos da interface em pt-BR. Commits em Conventional Commits, em pt-BR.
- `packages/shared` é puro e os testes dele ficam em `packages/shared/test/` (ADR 0011). Importe por subpath, sem barril.

## Foco da revisão

1. **Vídeo removido ou privado no YouTube:** a página continua com o texto, a conclusão e a checagem funcionando. Só o iframe mostra o erro do próprio YouTube (teste da Tarefa 4: com o player falhando, "Marcar como lida" continua lá).
2. **URL "quase" do YouTube** (`/shorts/`, `youtube.com.evil.com`, `http:`, playlist sem `v=`, id com 10 ou 12 caracteres): o `trail.json` reprova (Tarefa 2).
3. **Caminho do guia fugindo da pasta** (`videos/../desafio.md`, symlink): a regex e o `safe()` recusam (Tarefas 2 e 3).
4. **Aula TEXT com vídeo recebendo `watchedSeconds` igual à duração:** não conclui (Tarefa 3).
5. **Tela de 390 px:** o vídeo cabe sem rolagem horizontal e o `<details>` do guia abre pelo teclado (Tarefa 4).

---

### Tarefa 1: ADR 0030 e backlog

**Arquivos:**
- Criar: `docs/adr/0030-video-de-apoio-nas-aulas.md`
- Modificar: `docs/backlog.md` (linha da P37 na tabela "Depois do MVP")

- [ ] **Passo 1:** escrever a ADR (Contexto → Decisão → Alternativas → Consequências). Decisão: Opção A; vídeos de terceiros embutidos com créditos; guia do vídeo no lugar da transcrição literal (direitos autorais); acessibilidade pela regra da WCAG de "mídia como alternativa a texto, identificada como tal" (1.2.1/1.2.2/1.2.3), com o texto completo da aula na mesma página e legenda pt ligada por padrão no player (`cc_load_policy=1&cc_lang_pref=pt`). Alternativas: Opção B (descartada porque não controlamos o vídeo e a conclusão ficaria presa a um terceiro), gravar vídeos próprios (adiado) e transcrição literal (descartada). Consequências: sem migration; revisão cruzada obrigatória via `reviewed`; vídeo que sair do ar não bloqueia o aluno.
- [ ] **Passo 2:** acrescentar ao backlog `| P37 | Vídeo de apoio em cada aula (terceiros, com guia) | ADR 0030 |`.
- [ ] **Passo 3:** commit `docs: ADR 0030 do vídeo de apoio nas aulas (P37)`.

### Tarefa 2: contrato do vídeo em `@cp/shared` (dono: backend-engineer)

**Arquivos:**
- Criar: `packages/shared/src/youtube.ts`, `packages/shared/test/youtube.test.ts`
- Modificar: `packages/shared/src/content.ts`, `packages/shared/test/content.test.ts`
- Modificar: `packages/shared/src/dto/enrollment.ts`, `packages/shared/test/dto/enrollment.test.ts`
- Modificar: `apps/web/src/lib/youtube.ts` (passa a importar `youtubeId` do shared e a reexportá-lo; o `youtube.test.ts` do web não muda)
- Modificar: `packages/shared/package.json` (subpath `./youtube`, se os exports forem explícitos)

**Interfaces:**
- Produz: `youtubeId(url: string): string | null` em `@cp/shared/youtube`, movido do web sem mudar o comportamento.
- Produz: `VIDEO_GUIDE_SECTIONS = ['Sobre o vídeo', 'Relação com a aula', 'Pontos de atenção'] as const` em `@cp/shared/content`.
- Produz: o campo `video` opcional na aula do manifesto:
  `{ url: string; title: string (1..160); channel: string (1..80); durationSec: int 1..14400; guide: string (/^videos\/[a-z0-9-]+\.md$/); reviewed: boolean }`, como `strictObject`. `url` passa por `httpsUrl` e por `youtubeId(url) !== null`. Refine na aula: `type === 'VIDEO'` não pode ter `video` (o VIDEO usa `contentUrl`).
- Produz: `lessonViewSchema.video: { youtubeId: string (/^[\w-]{11}$/); title: string; channel: string; durationSec: int > 0; guide: string } | null` (`guide` é o markdown do guia).

- [ ] **Passo 1: testes que falham.** Em `youtube.test.ts`, os casos que hoje estão no `apps/web/src/lib/youtube.test.ts` para `youtubeId`, mais: `youtubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ') === null`, `youtubeId('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ') === null`. Em `content.test.ts`: aula TEXT com `video` válido passa; reprova com URL `/shorts/`, com host `vimeo.com`, com `durationSec: 0`, com `guide: 'videos/../desafio.md'`, com campo extra em `video` e com `type: 'VIDEO'` + `video`. Em `enrollment.test.ts`: `video: null` passa; `youtubeId` com 12 caracteres reprova.
- [ ] **Passo 2:** `pnpm --filter @cp/shared test` falha nos testes novos.
- [ ] **Passo 3:** implementar os schemas acima e mover `youtubeId`/`HOSTS`/`ID_RE` para `packages/shared/src/youtube.ts`.
- [ ] **Passo 4:** `pnpm --filter @cp/shared test && pnpm --filter web test` passam. Antes disso, acrescentar `video: null` às fixtures de `LessonView` que o typecheck apontar e avisar no PR que essas fixtures mudaram só por causa do campo novo.
- [ ] **Passo 5:** commit `feat(shared): contrato do vídeo de apoio da aula (P37)`.

### Tarefa 3: API e `content:check` (dono: backend-engineer)

**Arquivos:**
- Modificar: `apps/api/src/content/content.service.ts`, `apps/api/src/content/content.service.test.ts`
- Modificar: `apps/api/src/lessons/lessons.service.ts`
- Modificar: `apps/api/test/lessons.e2e-spec.ts`

**Interfaces:**
- Consome: o manifesto com `video` e `VIDEO_GUIDE_SECTIONS` (Tarefa 2).
- Produz: `LoadedTrail.videoGuides: Record<string, string>` (chave da aula → markdown do guia, só quando o arquivo existe), lido por `this.safe(dir, lesson.video.guide)`.
- Produz: `GET /lessons/:id` com `video` preenchido quando a aula tem `video` no manifesto **e** o guia existe. Sem o guia, devolve `video: null`.

- [ ] **Passo 1: testes que falham** (`content.service.test.ts`, com raiz temporária como os testes atuais):
  - `checkContent` aponta `videos/fund-1.md: guia do vídeo ausente` quando `video.guide` não existe;
  - aponta `videos/fund-1.md: faltam as seções Pontos de atenção` quando falta uma seção;
  - com `requireComplete`, aponta `trail.json: fund-1 tem vídeo sem revisão humana (reviewed: false)`; sem `requireComplete`, não aponta;
  - `loadTrail` recusa `video.guide` que aponta, por symlink, para fora da trilha.
- [ ] **Passo 2: testes que falham** (`lessons.e2e-spec.ts`, `LessonsService` com `new ContentService(<raiz fixture>)`):
  - `getLesson` de uma aula TEXT com `video` devolve `video.youtubeId === 'dQw4w9WgXcQ'`, `channel`, `durationSec` e `guide` contendo `## Sobre o vídeo`;
  - aula sem `video` devolve `video: null`;
  - `saveProgress` com `watchedSeconds = durationSec` numa aula TEXT com vídeo devolve `{ completed: false }`, e `{ completed: true }` vem só depois de `completed: true`.
- [ ] **Passo 3:** `pnpm --filter api test` e `pnpm test:e2e` falham nos testes novos (o e2e roda com os valores do `.env.example` na linha de comando, ver memória "E2E sem .env").
- [ ] **Passo 4:** implementar as checagens do guia em `checkTrailIn` (logo depois do laço das aulas), `videoGuides` em `loadTrail` e `video` em `getLesson`, com `youtubeId(video.url)` do shared. `markdownOf` passa a devolver também o guia, sem ler a trilha duas vezes.
- [ ] **Passo 5:** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` verdes.
- [ ] **Passo 6:** commit `feat(api): vídeo de apoio e guia na aula, com checagem no content:check (P37)`.

### Tarefa 4: tela da aula (dono: frontend-engineer; começa só depois da Tarefa 3)

**Arquivos:**
- Criar: `apps/web/src/components/lesson/SupportVideo.tsx`
- Modificar: `apps/web/src/lib/youtube.ts` (+ `youtube.test.ts`: só casos novos), `apps/web/src/app/aulas/[lessonId]/AulaView.tsx`
- Modificar: `apps/web/e2e/aulas.spec.ts` (só testes novos) e a fixture `lessonText` do arquivo, se precisar do campo `video`

**Interfaces:**
- Consome: `LessonView.video` (Tarefa 2).
- Produz: `supportEmbedUrl(id: string): string` → `https://www.youtube-nocookie.com/embed/<id>?rel=0&cc_load_policy=1&cc_lang_pref=pt&hl=pt-BR` (sem `enablejsapi`, porque não rastreamos).
- Produz: `<SupportVideo video={NonNullable<LessonView['video']>} />`.

- [ ] **Passo 1: teste unitário que falha:** `supportEmbedUrl('dQw4w9WgXcQ')` é igual à URL acima.
- [ ] **Passo 2: E2E que falham** (`aulas.spec.ts`, com `lessonText({ video: {...} })`):
  - mostra o iframe com `src` começando em `https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ` e `title` = título do vídeo;
  - mostra o texto "Vídeo de apoio (opcional). O texto da aula traz todo o conteúdo." e o crédito "Vídeo: <título>, do canal <canal>.";
  - o link "Assistir no YouTube" tem `href` `https://www.youtube.com/watch?v=dQw4w9WgXcQ`, `target="_blank"` e `rel="noopener noreferrer"`;
  - o `<summary>` "Guia do vídeo" abre com Enter e mostra o `## Sobre o vídeo` do guia;
  - "Marcar como lida" continua visível, e "Assista a pelo menos 80%" não aparece;
  - com `video: null`, nenhum iframe;
  - axe sem `serious`/`critical` em 1440, 768 e 390 com o guia aberto; em 390, `document.documentElement.scrollWidth <= 390`.
- [ ] **Passo 3:** `pnpm e2e` falha nos testes novos.
- [ ] **Passo 4:** implementar o `SupportVideo` (iframe `aspect-video`, mesmos `sandbox`/`allow`/`referrerPolicy` do `VideoPlayer`, crédito, link e `<details>` com `<Markdown source={video.guide} />`) e renderizá-lo no `AulaView` quando `data.type === 'TEXT' && data.video`, no mesmo lugar do `VideoPlayer` (`Reveal i={2}`). Estilo segue os componentes atuais; nada de cor ou fonte nova.
- [ ] **Passo 5:** `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e` verdes.
- [ ] **Passo 6:** commit `feat(web): vídeo de apoio e guia do vídeo na tela da aula (P37)`.

### Tarefa 5: curadoria dos 18 vídeos e guias (Claude, com aprovação do Danilo)

**Arquivos:**
- Criar: `docs/p37-curadoria-videos.md` (tabela para aprovação)
- Modificar: `content/{ai-engineer,data-engineer,full-stack-engineer}/trail.json` (campo `video` das 6 aulas)
- Criar: `content/<trilha>/videos/<aula>.md` (18 guias)

- [ ] **Passo 1:** para cada aula, ler `## Objetivo`, `## Exemplo` e `## Resumo para a IA` e buscar no YouTube um vídeo em pt-BR, de canal com histórico técnico, de preferência entre 5 e 15 min e com legenda em pt. Registrar na tabela: aula, título, canal, URL, duração, legenda pt (manual, automática ou sem), motivo e risco de divergência com o texto. Quando não houver vídeo bom, escrever "sem vídeo adequado" em vez de forçar um.
- [ ] **Passo 2:** **parar e pedir a aprovação do Danilo para a tabela.**
- [ ] **Passo 3:** com a tabela aprovada, preencher `video` no `trail.json` (`reviewed: false`) e escrever os guias com as 3 seções. "Sobre o vídeo" e "Pontos de atenção" ficam só com o que o título, a descrição e os capítulos do vídeo garantem; o que depende de assistir fica marcado como "a confirmar na revisão".
- [ ] **Passo 4:** `pnpm content:check` verde e `pnpm content:check --require-complete` reprovando **só** por `reviewed: false` (esperado até a revisão cruzada).
- [ ] **Passo 5:** commit `content: vídeos de apoio e guias das 3 trilhas (P37)`.

### Tarefa 6: revisão final

- [ ] **Passo 1:** `security-auditor` no diff (iframe, link externo, caminho do guia, CSP) e `/security-review`.
- [ ] **Passo 2:** `reviewer` roda `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e && pnpm e2e` e corrige só quebras de integração.
- [ ] **Passo 3:** abrir o PR para `dev` com a lista da revisão cruzada: um checkbox por vídeo, para alguém do time marcar `reviewed: true` depois de assistir.

## Fora deste plano (depende de pessoas)

- Assistir aos 18 vídeos e marcar `reviewed: true` (revisão cruzada). Só depois disso o `content:check --require-complete` fica verde.
- P36 (tutor de IA): pode usar o guia como contexto; fica para quando a P36 começar.
