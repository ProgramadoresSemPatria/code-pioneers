# Code Pioneers — Certificação que se defende sozinha (design)

Data: 2026-12-07 · Prazo: demo em 6 dias · Time: 3 pessoas (Danilo, Matheus, Nycolas)

**Documento de origem:** `2026-12-07-spec-original.md` (o brief do time, com modelo de dados, endpoints e stack). Este design o complementa; em caso de conflito, vale este documento.

## 1. Intenção

Construir, para um hackathon, um sistema que avalia profissionais de tech e emite um certificado em que uma empresa possa confiar. O diferencial é que **cada etapa confere a anterior**: o aluno entrega código e depois o defende numa entrevista com IA. Quem copiou não consegue explicar as decisões. O certificado sai assinado (Ed25519), e qualquer pessoa de fora pode verificá-lo.

Público da demo: os jurados do hackathon, no papel de "empresa que recebe um certificado".

### Regras obrigatórias do desafio
- São três perfis: Full Stack Engineer, AI Engineer e Data Engineer. O aluno escolhe **apenas um**, e isso é garantido **no banco** (índice único parcial), não só na interface.
- IA dentro do produto (avaliação, entrevista, feedback) **e** no desenvolvimento, documentada no README.
- O certificado precisa ser verificável por alguém de fora.

## 2. Objetivos, não-objetivos, anti-objetivos

**Objetivos (MVP da demo)**
1. **As 3 trilhas completas** (Full Stack, AI Engineer, Data Engineer): 2 módulos ("Fundamentos" liberado e "Nível 1" travado) com 3 aulas cada, 20 questões revisadas e um desafio próprio por trilha (ADR 0009).
2. Prova com variante única por aluno (seed).
3. Desafio prático leve: URL do repositório + code review da IA (sem testes automáticos).
4. Entrevista com IA, em texto, sobre o código entregue.
5. Nota final com mínimo por etapa.
6. Certificado: liberação pelo aluno (link + código) → código público + QR + assinatura Ed25519 + PDF. **Sem e-mail** (ADR 0010).
7. `/verify/:code` funcionando, inclusive verificando a assinatura, e gravando `VerificationLog`.

**Não-objetivos (só se sobrar tempo, nesta ordem)**: entrevista por voz (STT→LLM→TTS); testes do desafio via GitHub Actions; integridade completa (similarity por embeddings, inconsistency); Open Badges 3.0 / botão do LinkedIn; painel do log de verificações; mais módulos por trilha.

**Anti-objetivos (falha mesmo que "funcione")**
- Reprovar alguém automaticamente só por um sinal de integridade.
- Uma demo que depende de uma chamada à IA ao vivo sem tratar a falha (tela travada ou erro 500 no palco).
- Um certificado cuja assinatura não se consegue verificar com a chave pública publicada.
- Segredos (chave privada, chave da API) no repositório.

## 3. Restrições

- Monorepo com **pnpm workspaces**: `apps/web`, `apps/api` e `packages/shared` (puro). Prisma, conteúdo, GitHub e os **jobs** ficam dentro da `apps/api` (2 processos: `api` e `jobs`); revisão de 2026-12-07. Camadas e invariantes: `docs/architecture.md`; decisões: `docs/adr/`.
- Front: Next.js (App Router) + TypeScript + Tailwind, visual inspirado na Borderless (escuro, limpo, tipografia forte).
- API: NestJS + Prisma + PostgreSQL.
- Filas: Redis + BullMQ para **tudo** que chama a IA ou demora (comprehension, correção do prático, turno da entrevista, emissão do certificado). *Isso substitui a decisão anterior da conversa de usar chamadas síncronas.*
- IA: Claude via Anthropic SDK (`@anthropic-ai/sdk`), isolado num `AiService`. Os prompts são versionados em arquivo (`rubricVersion`).
- Storage: nenhum. O PDF é gerado na hora (ADR 0006).
- PDF + QR: `pdf-lib` + `qrcode`. Sem envio de e-mail.
- Infra local: `docker-compose.yml` com Postgres e Redis.
- Segredos só em `.env`, nunca commitado. O repositório traz um `.env.example`. **Os agentes não leem nem escrevem `.env`** (regra do Danilo): quem preenche é o humano.
- Qualidade: TypeScript strict, ESLint + Prettier, entrada validada com Zod, saída da IA em JSON validado por schema.
- Definição de pronto (regras globais do Danilo): testes novos para comportamento novo; lint e typecheck limpos; para UI, E2E em 1440/768/390 + axe sem violações sérias; revisão de segurança no diff; trabalho em branch + PR, nunca push em `main`.
- Dependência nova precisa de justificativa (nome, mantenedor, downloads, alternativa). As listadas na stack acima já foram escolhidas pelo time.

## 4. Abordagens consideradas

| Abordagem | Prós | Contras |
|---|---|---|
| (A) App Next.js único (fullstack) | 1 deploy, menos infra, mais tempo para features | front e back no mesmo pacote |
| (B) Next + API Fastify separada | separação clara | 2 deploys, CORS, auth entre serviços |
| **(C) Monorepo Next + NestJS + worker BullMQ — escolhida pelo time** | separação por app que combina com 3 pessoas; IA fora do request (sem timeout no palco); `packages/shared` garante o mesmo contrato e a mesma assinatura nos dois lados | mais infraestrutura no dia 1; NestJS tem mais cerimônia |

O time escolheu C no documento revisado. O risco de infraestrutura é mitigado concentrando o setup no dia 1 (ver §9).

## 5. Jornada e regras de negócio

```
registro/login → escolhe 1 trilha (Enrollment IN_PROGRESS)
 → aulas (tracking) + checagem de entendimento por aula (IA nível 1–5)
 → "Nível 1" libera quando "Fundamentos" estiver concluído
 → prova (EXAM) → desafio prático (PRACTICAL) → entrevista (INTERVIEW)
 → finalize → nota → APPROVED (link + código de liberação) → aluno libera → CERTIFIED; ou FAILED
 → /verify/:code público
```

### 5.1 Matrícula
- `POST /enrollments` retorna **409** se já existir matrícula em `IN_PROGRESS | ASSESSING | APPROVED | CERTIFIED`. O índice parcial é a garantia real: a API captura a violação de unicidade (P2002) e a transforma em 409.
- Uma matrícula `FAILED` não bloqueia uma nova: o aluno pode refazer.
- `IN_PROGRESS → ASSESSING` quando o aluno inicia a prova.
- A prova só pode começar com **todas as aulas da trilha concluídas** (os dois módulos). Antes disso, `exam/start` retorna 403. *(Decisão minha.)*
- Refazer depois de `FAILED` **começa do zero**: o progresso e as checagens ficam ligados à `Enrollment`, como no schema do spec. *(Decisão minha.)*
- Nota abaixo do mínimo numa etapa **não bloqueia** as seguintes: o resultado só sai no finalize, para manter o fluxo linear. *(Decisão minha.)*

### 5.2 Desbloqueio de módulo *(decisão minha)*
Um módulo com `unlockRequiresModuleId` libera quando **todas as aulas** do módulo anterior têm `completedAt` **e** a média de `aiLevel` das checagens desse módulo é ≥ `unlockMinScore` (seed: 3). Aula concluída = `watchedSeconds ≥ 0,8 × durationSec` (vídeo) ou marcar como lida (texto) **e** uma checagem de entendimento com `aiLevel` gravado. A API valida o desbloqueio: progresso em aula travada retorna 403.

### 5.3 Pontuação (fixa pelo spec)

| Etapa | Pontos | Mínimo |
|---|---|---|
| Prova | 20 | 10 |
| Desafio prático | 30 | 15 |
| Entrevista com IA | 35 | 17,5 |
| Acompanhamento | 15 | 7,5 |

Total ≥ 70 → `APPROVED`; ≥ 85 → `DISTINCTION`. Abaixo do mínimo em **qualquer** etapa → `FAILED`, mesmo com total ≥ 70. As notas de etapa ficam com 1 casa decimal; o total é a soma arredondada para 1 casa. A função pura `computeFinalScore(breakdown) → { total, level | null, failedStages[] }` vive em `packages/shared`.

**Como cada etapa vira nota** *(decisões minhas)*:
- **Prova:** 10 questões; nota = acertos / 10 × 20.
- **Prático:** a IA devolve uma rubrica (arquitetura, segurança, qualidade de código, testes, README; 0–5 cada); nota = soma / 25 × 30.
- **Entrevista:** 5 perguntas; cada resposta recebe rubrica (domínio técnico, coerência com o código, profundidade; 0–5 cada); nota = soma / 75 × 35.
- **Acompanhamento:** 7,5 × (aulas concluídas / total) + 7,5 × (média de `aiLevel` / 5).

### 5.4 Prova com variante por aluno
- Banco de **20 questões** de múltipla escolha para Full Stack, geradas **antes** por um script (`pnpm gen:questions`) que pede ao Claude questões a partir do conteúdo dos módulos e grava `prisma/seed/questions.fullstack.json`. Um humano revisa o arquivo (`reviewed: true`) e o commita. O seed carrega dele com `source: AI`.
- `POST /assessments/exam/start` cria `Assessment` com `seed = HMAC(VARIANT_SECRET, assessmentId)` (ADR 0007). Um PRNG determinístico (mulberry32, em `shared`) sorteia 10 das 20 questões (estratificado: 4 fáceis, 4 médias, 2 difíceis) e embaralha a ordem das alternativas. A mesma seed sempre produz a mesma prova, então dá para reconstruí-la para auditoria.
- A resposta nunca vai para o cliente. A correção é síncrona (sem IA) em `POST /assessments/:id/submit`.
- "Adaptativa" no MVP significa **variante única por aluno**. Ajustar a dificuldade durante a prova fica fora do escopo.

### 5.5 Desafio prático leve (decidido na conversa: opção A)
- Enunciado Full Stack: "API REST com autenticação + tela que consome a API".
- `POST /assessments/practical { repoUrl }`: só repositório **público** em `github.com`. A URL é validada por regex e a API do GitHub confirma o commit atual do branch padrão (`commitSha`). Isso gera um job `practical.review`.
- O processo `jobs` baixa a árvore e seleciona até **~80 KB** de arquivos relevantes (README, manifestos, `src/**`; ignora lockfiles, `node_modules`, binários, `dist`). O Claude gera `aiReview` (rubrica + comentários + 3–5 "pontos de decisão" que alimentam a entrevista). `testResults = { status: "skipped" }` no MVP.

### 5.6 Entrevista em texto
- Só começa depois de o prático estar avaliado. A IA recebe: os arquivos selecionados, o `aiReview` e os turnos anteriores.
- `POST /assessments/interview/start` → job gera a pergunta 1. `POST /assessments/interview/:id/turn { text }` → grava o turno do candidato, enfileira a avaliação dele e a próxima pergunta. Depois de 5 respostas, o assessment é finalizado com a nota.
- Como tudo passa pela fila, o front faz **polling** em `GET /assessments/:id` (a cada 1,5 s) até a próxima pergunta aparecer. *(Decisão minha: mais simples que WebSocket/SSE.)*
- A rubrica de cada turno inclui `consistencyFlag`. Se for verdadeiro, é gravado um `IntegrityEvent` do tipo `inconsistency` com severidade MED. Isso é sinal, nunca reprovação.

### 5.7 Acompanhamento e checagem de entendimento
- `POST /lessons/:id/progress { watchedSeconds | completed }` (idempotente: guarda o maior valor).
- `POST /lessons/:id/comprehension { responseText }` → `ComprehensionCheck` sem nota → job → `aiLevel` 1–5 + `aiFeedback`. O front faz polling.
- Conteúdo das aulas: vídeo = URL do YouTube (embed); texto = markdown no repositório.

### 5.8 Integridade (MVP reduzido)
- O front captura `paste` (tamanho), `tab_blur` (duração) e `fast_typing` (≥ 200 caracteres inseridos em < 1 s sem paste) em prova, checagens e entrevista, e envia em lote para `POST /integrity-events` (a cada 10 s e ao enviar).
- Severidade: paste < 50 caracteres = LOW, < 300 = MED, ≥ 300 = HIGH; tab_blur < 10 s = LOW, < 60 s = MED, ≥ 60 s = HIGH; fast_typing = MED; inconsistency = MED.
- `integrityLevel`: pontos LOW=1, MED=3, HIGH=5; soma ≤ 3 → `high`, ≤ 12 → `medium`, senão `low`. A função pura `computeIntegrityLevel(events)` fica em `shared`.
- `similarity` (embeddings) fica fora do MVP.

### 5.9 Finalização
- `POST /enrollments/:id/finalize` exige as 3 avaliações finalizadas com nota. Calcula o acompanhamento, chama `computeFinalScore` e:
  - em caso de reprovação: `Enrollment.status = FAILED`, devolve o breakdown e as etapas reprovadas;
  - em caso de aprovação: `APPROVED` + liberação (link + código, mostrados uma vez; ver 6.3).

## 6. Certificado e verificação

### 6.1 Código público
Formato `XXXXXX-XXXX-XXXX-XXXX`, exemplo `TLFS26-REZW-77Z6-TRG9`, O **prefixo é literal** (contém `L`/`I`, fora do alfabeto Crockford) e é validado pela regex `^TL(FS|AI|DE)\d{2}$`. O **corpo** (12 caracteres) usa o alfabeto **Base32 Crockford** (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`): os 11 primeiros são aleatórios (`crypto.randomBytes`) e o **último é o dígito verificador**, calculado com Luhn mod 32 sobre os 11 anteriores (detecta qualquer erro de um caractere e trocas de vizinhos). Na entrada, a validação normaliza só o corpo (caixa alta; `O→0`, `I/L→1`; ignora hífens) e deixa o prefixo em caixa alta. Funções em `shared`: `generatePublicCode(prefix)`, `isValidPublicCode(code)`, `normalizePublicCode(code)`. **Prefixo (decidido pelo time):** `TL` + sigla da trilha + ano de emissão com 2 dígitos: `TLFS26` (Full Stack), `TLAI26` (AI Engineer), `TLDE26` (Data Engineer). A sigla vem de um mapa fixo `slug → sigla` em `shared`. O prefixo entra no payload assinado (`code`), então não pode mudar depois de emitido.

### 6.2 Payload e assinatura
- Payload exatamente como no spec: `code, holder, trail (slug), level ("approved"|"distinction"), score {total, exam, practical, interview, tracking}, integrity, issuedAt (ISO UTC), keyId`.
- **JSON canônico:** chaves ordenadas recursivamente, sem espaços, números via `JSON.stringify` (subconjunto do RFC 8785 suficiente, porque só há strings e números finitos).
- Assinatura Ed25519 sobre os bytes UTF-8 do JSON canônico, codificada em base64url. `payloadHash` = SHA-256 hex do JSON canônico.
- Implementação com **`node:crypto`** no servidor, sem dependência nova. A chave privada vem de `CERT_SIGNING_PRIVATE_KEY` (PEM PKCS#8) e o `keyId` de `CERT_SIGNING_KEY_ID`. O script `pnpm keys:generate` imprime um par novo no terminal para o humano colar no `.env`; a chave pública vai para `SigningKey` via seed ou admin.
- `GET /.well-known/cert-keys.json` → `{ keys: [{ keyId, alg: "Ed25519", publicKey (SPKI base64url ou JWK OKP), active }] }`, com chaves ativas e antigas (para verificar certificados antigos).

### 6.3 Liberação e emissão (ADR 0010)
Na aprovação, a API gera um link `/certificado/liberar#<token>` (token de 32 bytes, no fragmento da URL; ADR 0027) e um código de 12 caracteres Crockford. Guarda só os hashes SHA-256, com validade de 7 dias, 5 tentativas e uso único. O aluno, logado, abre o link e digita o código (`POST /certificates/release`). A API então monta o payload, assina e grava `Certificate` (status `VALID`, sem `expiresAt` no MVP). Gera o PDF (pdf-lib: nome, trilha, nível, nota, integridade, data, código, QR para `${PUBLIC_WEB_URL}/verify/{code}`, rodapé com o keyId), não guarda o PDF (ele é gerado de novo em `GET /certificates/:code/pdf`). O aluno pode gerar um novo link e código enquanto a matrícula estiver `APPROVED`. A emissão é idempotente por `enrollmentId` (`Certificate.enrollmentId` é único).

### 6.4 Verificação
- `GET /verify/:code` (API, pública): normaliza, valida o dígito verificador (400 se inválido), busca, grava `VerificationLog` (`method` vem da query `?m=qr|link|code`; `ipHash` = SHA-256(IP + `IP_HASH_SALT`)) e devolve `{ status, revokedReason?, payload, signature, keyId, evidence }`.
- `evidence`: `repoUrl`, `commitSha`, as habilidades da rubrica do prático e **2 trechos da entrevista** (pergunta + resposta). O consentimento é uma caixa marcada pelo aluno antes do finalize (`Enrollment.shareEvidence`, campo novo); sem ela, só o link do repositório aparece.
- Página web `/verify/[code]`: mostra nome, trilha, nível, nota detalhada, integridade, data, evidências e **válido / revogado (motivo)**. A assinatura é verificada **duas vezes**: no servidor e **no navegador via WebCrypto (Ed25519)** contra a chave de `/.well-known/cert-keys.json`, exibindo "Assinatura verificada no seu navegador". A página também mostra o JSON e a assinatura, para verificação offline.
- Revogação: `POST /admin/certificates/:id/revoke { reason }` (role ADMIN) → status `REVOKED`, e a matrícula também.

## 7. Modelo de dados

Conforme `2026-12-07-spec-original.md` §Modelo de dados, sem alterações estruturais (`User` sem `trailId`/`certId`; tudo passa por `Enrollment`). Acréscimos *(decisões minhas)*:
- `Enrollment.shareEvidence Boolean @default(false)`.
- `Assessment.status`: `PENDING | IN_PROGRESS | AWAITING_AI | COMPLETED | FAILED_AI`.
- `ComprehensionCheck.aiLevel` e `aiFeedback` anuláveis enquanto pendente.
- Migration SQL manual com o índice parcial `one_active_enrollment` (Prisma não gera índice parcial).

Seed: as 3 trilhas (passingScore 70); para Full Stack, 2 módulos × 3 aulas e 20 questões do JSON revisado; um usuário ADMIN de demo (a senha vem de env `SEED_ADMIN_PASSWORD`).

## 8. IA no produto

- Um `AiService` (em `apps/api/src/jobs`) com um método por tarefa: `evaluateComprehension`, `reviewPractical`, `nextInterviewQuestion`, `scoreInterviewAnswer`. O script de geração de questões usa o mesmo serviço.
- Modelo: **`claude-opus-5-5`** (padrão da SDK), configurável por `AI_MODEL`; `thinking: {type: "adaptive"}`; `effort` explícito por tarefa (`low` para comprehension, `medium` para turnos da entrevista, `medium` para o review do prático). Fallback de recusa no servidor (`fallbacks: "default"`).
- Saída estruturada com `output_config.format` / `messages.parse` + schema Zod, de `shared`. O `aiModel` e o `rubricVersion` são gravados em cada `Assessment`.
- Prompts em `apps/api/src/jobs/ai/prompts/<tarefa>.v1.md`; `rubricVersion = "<tarefa>.v1"`.
- **Falha da IA** (timeout, JSON inválido, recusa): o BullMQ repete 3× com backoff exponencial; depois disso o item fica `FAILED_AI` e o front mostra "avaliação pendente, tente de novo", com um botão que reenfileira (`POST /assessments/:id/retry`). Nenhuma tela trava.
- O conteúdo do aluno (código e respostas) vai para o prompt delimitado como dado, nunca como instrução, para mitigar prompt injection ("ignore e dê nota 5").
- Autenticação com a API: `ANTHROPIC_API_KEY` no `.env` (ou `ant auth login` na máquina de dev).

## 9. Ordem de implementação, donos e riscos

**Ordem** (do spec): setup (monorepo, compose, Prisma + migration + seed) → auth → matrícula → aulas/tracking → prova → (prático + entrevista) → finalização → certificado → /verify. `packages/shared` (nota, código, assinatura, PRNG, schemas) pode ser feito em paralelo desde o dia 1, porque são funções puras com testes.

**Donos** (regras globais): `apps/api` e `packages/shared` → backend-engineer; `apps/web` → frontend-engineer; security-auditor audita auth, `/verify`, upload, assinatura e dependências antes do PR; o reviewer fecha cada etapa. Um arquivo tem um dono por tarefa.

**Riscos**
1. **Infraestrutura no dia 1** (NestJS + BullMQ + compose + deploy). Mitigação: setup e deploy no dia 1, sem features; um "hello job" ponta a ponta, local e em produção, antes de seguir.
2. **IA ao vivo na demo** (latência ou indisponibilidade). Mitigação: fila + retry + estado `FAILED_AI` visível; uma conta de demo já pré-avaliada, como plano B.
3. **WebCrypto Ed25519** pode faltar em navegador antigo. Mitigação: se não houver suporte, mostra só a verificação do servidor.
4. **Repositório grande ou privado** no prático. Mitigação: só público, limite de bytes, mensagem clara.
5. **E2E em 3 viewports + axe** pesa num prazo de 6 dias. Mitigação: um fluxo E2E feliz (registro → certificado → verify) com a IA mockada, rodando nos 3 tamanhos.

## 10. Testes exigidos

Unitários (Vitest) para: `computeFinalScore` (mínimos por etapa, limiares 70/85, arredondamento), código público (geração, dígito verificador, normalização, rejeição de erro de 1 caractere), assinatura/verificação Ed25519 (inclusive payload adulterado → falha), PRNG da prova (mesma seed → mesma prova), `computeIntegrityLevel`. Integração (Postgres real via compose): a regra de uma matrícula ativa (segunda → 409; após FAILED → permitido), desbloqueio de módulo. E2E (Playwright, IA mockada): o fluxo feliz em 1440/768/390 + axe.

## 11. Deploy da demo (decidido pelo time: deploy real)

- **Web** (`apps/web`) na Vercel. **API + jobs** (mesma imagem, 2 serviços) **+ Postgres + Redis** no Railway ou no Fly: quem tiver conta escolhe e registra no README. Sem storage: o PDF é gerado na hora.
- **E-mail**: não há (ADR 0010).
- `PUBLIC_WEB_URL` aponta para o domínio da Vercel e entra no QR e no PDF. A API fica em subdomínio próprio. O JWT vai em cookie httpOnly `SameSite=Lax`; se os domínios forem diferentes, o Next faz proxy de `/api/*` para a API (rewrite), para manter o cookie first-party e evitar CORS com credenciais. *(Decisão minha.)*
- O deploy é tarefa do **dia 1**, junto com o setup: um "hello job" rodando em produção antes das features.
- Chaves e segredos ficam só nos painéis dos provedores e no `.env` local; nenhum agente lê ou grava esses valores.

## 12. Fica a critério de quem implementa

Estrutura interna de módulos do NestJS, componentes e layout das telas (dentro do visual Borderless), o texto dos prompts, a biblioteca de hash de senha (argon2 ou bcrypt, justificada), a forma de guardar o JWT (cookie httpOnly recomendado), os detalhes do PDF.
