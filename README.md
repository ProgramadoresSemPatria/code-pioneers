# code-pioneers

Projeto realizado por Danilo Brito, Matheus Silva e Nycolas Alberto.

**Code Pioneers** é uma plataforma de certificação técnica em que o certificado **se defende sozinho**. O aluno escolhe uma trilha (Full Stack Engineer, AI Engineer ou Data Engineer), estuda, faz uma prova com variante única, entrega um projeto no GitHub e **defende o próprio código numa entrevista com IA**. Quem copiou não consegue explicar as decisões. No fim, recebe um certificado assinado digitalmente, que qualquer empresa confere em `/verify/:code`, mesmo sem confiar no nosso site.

> **Status:** design e plano aprovados (2026-12-07); implementação em andamento. Este README descreve a arquitetura-alvo do MVP. Veja `CONTEXT.md` e `docs/superpowers/`.

---

## Sumário
1. [Arquitetura](#1-arquitetura)
2. [Estrutura do repositório](#2-estrutura-do-repositório)
3. [Fluxos](#3-fluxos)
4. [Modelo de dados](#4-modelo-de-dados)
5. [API](#5-api)
6. [Pontuação, integridade e certificado](#6-pontuação-integridade-e-certificado)
7. [Como rodar](#7-como-rodar)
8. [Testes e qualidade](#8-testes-e-qualidade)
9. [Decisões](#9-decisões)
10. [Como usamos IA no desenvolvimento](#10-como-usamos-ia-no-desenvolvimento)

---

## 1. Arquitetura

```mermaid
flowchart LR
  subgraph Cliente
    B[Navegador do aluno]
    R[Recrutador / jurado<br/>QR ou link]
  end

  subgraph Vercel
    W[apps/web<br/>Next.js App Router]
  end

  subgraph Railway/Fly
    A[apps/api<br/>NestJS]
    K[apps/worker<br/>BullMQ]
    P[(PostgreSQL)]
    Q[(Redis)]
  end

  S[(S3 / R2<br/>PDFs)]
  M[SMTP<br/>Resend / Mailpit]
  C[Claude API<br/>claude-opus-5-5]
  G[GitHub API]

  B -->|HTTPS| W
  R -->|/verify/:code| W
  W -->|rewrite /api/* e /.well-known/*| A
  A --> P
  A -->|enfileira jobs| Q
  A -->|commit do repositório| G
  Q --> K
  K --> P
  K -->|saída estruturada + Zod| C
  K -->|arquivos do repositório| G
  K -->|PDF| S
  K -->|e-mail do certificado| M
```

**Princípios**
- **A API nunca chama a IA.** Ela valida, grava o estado e enfileira um job. O worker chama o Claude, valida a saída com Zod e grava o resultado. O front acompanha por polling (1,5 s). Assim, uma IA lenta ou indisponível nunca derruba uma requisição: na pior hipótese, a etapa fica `FAILED_AI`, com o botão "tentar de novo".
- **Regras de negócio puras ficam em `packages/shared`** (nota, código público, assinatura, variante da prova, integridade). São testadas isoladamente e importadas pela API, pelo worker e pelo web, então os três calculam igual.
- **Cookie first-party.** O Next reescreve `/api/*` para a API, então o JWT vive num cookie `httpOnly` no domínio do site, sem CORS com credenciais.
- **Verificação independente.** A chave pública fica em `/.well-known/cert-keys.json`, e a página `/verify` confere a assinatura Ed25519 **no navegador** de quem verifica.

### Stack
| Camada | Tecnologia |
|---|---|
| Front | Next.js (App Router), TypeScript, Tailwind. Visual escuro inspirado na Borderless |
| API | NestJS, Prisma, PostgreSQL 16, Zod, JWT em cookie, argon2, throttler |
| Jobs | Redis 7 + BullMQ (3 tentativas, backoff exponencial) |
| IA | Claude via `@anthropic-ai/sdk` (`claude-opus-5-5`, adaptive thinking, saída estruturada) |
| Certificado | `node:crypto` Ed25519, pdf-lib, qrcode, S3 (`@aws-sdk/client-s3`), nodemailer (SMTP) |
| Testes | Vitest, Supertest, Playwright + axe |
| Infra local | docker-compose: Postgres, Redis, MinIO, Mailpit |

---

## 2. Estrutura do repositório

```
code-pioneers/
├── apps/
│   ├── web/                              # Next.js — telas e /verify público
│   │   ├── next.config.ts                # rewrites /api/* e /.well-known/* → API
│   │   ├── playwright.config.ts          # projetos 1440 / 768 / 390
│   │   ├── e2e/                          # auth, aulas, avaliação, verify, jornada-completa
│   │   └── src/
│   │       ├── middleware.ts             # rotas privadas sem sessão → /login
│   │       ├── app/
│   │       │   ├── (auth)/login/  (auth)/cadastro/
│   │       │   ├── trilhas/              # escolher 1 trilha
│   │       │   ├── painel/               # módulos, progresso, notas parciais
│   │       │   ├── aulas/[lessonId]/     # vídeo/texto + checagem de entendimento
│   │       │   ├── avaliacao/prova/  avaliacao/pratico/  avaliacao/entrevista/
│   │       │   ├── resultado/            # nota final, consentimento, emissão
│   │       │   └── verify/[code]/        # página pública de verificação
│   │       ├── components/               # ui/, lesson/, assessment/, certificate/
│   │       └── lib/
│   │           ├── api.ts                # fetch tipado + ApiError
│   │           ├── poll.ts               # pollUntil
│   │           ├── verify-signature.ts   # Ed25519 via WebCrypto
│   │           └── integrity/            # detect.ts (fast typing), capture.ts (hook)
│   │
│   ├── api/                              # NestJS — HTTP
│   │   ├── Dockerfile
│   │   ├── test/                         # *.e2e-spec.ts (Supertest + Postgres de teste)
│   │   └── src/
│   │       ├── main.ts  app.module.ts
│   │       ├── common/                   # prisma, zod pipe, guards (JWT/roles), filas, erros
│   │       ├── auth/                     # register, login, logout, me
│   │       ├── trails/                   # GET /trails
│   │       ├── enrollments/              # matrícula, overview, unlock.ts, finalize.service.ts
│   │       ├── lessons/                  # progresso e checagem de entendimento
│   │       ├── assessments/              # exam / practical / interview (+ retry)
│   │       ├── integrity/                # POST /integrity-events
│   │       ├── verify/                   # GET /verify/:code, /.well-known/cert-keys.json
│   │       └── admin/                    # revogação
│   │
│   └── worker/                           # BullMQ — tudo que é lento ou chama a IA
│       ├── Dockerfile
│       ├── scripts/gen-questions.ts      # gera as 20 questões (revisadas por humano)
│       └── src/
│           ├── main.ts  queues.ts  signing-key.ts
│           ├── ai/
│           │   ├── ai.service.ts         # run(task, input, schema) — live | mock
│           │   ├── wrap.ts               # <student_submission> (anti prompt injection)
│           │   ├── prompts/*.v1.md       # prompts versionados (rubricVersion)
│           │   └── fixtures/*.json       # respostas do modo mock
│           ├── processors/
│           │   ├── comprehension.ts      # nível 1–5 + feedback
│           │   ├── practical-review.ts   # rubrica, habilidades, pontos de decisão
│           │   ├── interview-advance.ts  # avalia a resposta e gera a próxima pergunta
│           │   └── certificate-issue.ts  # código, assinatura, PDF, S3, e-mail
│           └── certificate/              # build-payload, render-pdf, storage, mailer
│
├── packages/
│   ├── shared/                           # @cp/shared — regras puras e contratos
│   │   ├── scripts/keys-generate.ts      # imprime um par Ed25519 (não grava arquivo)
│   │   └── src/
│   │       ├── score.ts                  # pesos, mínimos, computeFinalScore
│   │       ├── public-code.ts            # Crockford + Luhn mod 32
│   │       ├── canonical-json.ts  payload.ts
│   │       ├── exam-variant.ts           # mulberry32 + sorteio 4/4/2
│   │       ├── integrity.ts              # severidade e nível
│   │       ├── ai-schemas.ts  dto.ts  queues.ts
│   │       └── node/                     # @cp/shared/node — só servidor
│   │           ├── signing.ts            # Ed25519 (node:crypto)
│   │           └── github.ts             # parseGithubUrl, selectFiles, GithubClient
│   └── db/                               # @cp/db — Prisma
│       └── prisma/
│           ├── schema.prisma
│           ├── migrations/               # inclui o índice parcial one_active_enrollment
│           └── seed/                     # 3 trilhas, Full Stack 2×3 aulas, 20 questões, admin
│
├── docs/
│   ├── deploy.md
│   └── superpowers/{specs,plans}/        # design e plano
├── docker-compose.yml                    # postgres, redis, minio, mailpit
├── .env.example                          # chaves sem valores reais
├── CONTEXT.md                            # contexto para pessoas e agentes
├── pnpm-workspace.yaml  tsconfig.base.json  eslint.config.mjs  vitest.workspace.ts
└── README.md
```

---

## 3. Fluxos

### 3.1 Jornada do aluno

```mermaid
flowchart TD
  A[Cadastro / login] --> B[Escolhe 1 trilha<br/>cria Enrollment]
  B --> C[Fundamentos: 3 aulas]
  C --> D{Todas concluídas<br/>e média de checagem ≥ 3?}
  D -- não --> C
  D -- sim --> E[Nível 1: 3 aulas]
  E --> F[Prova: 10 questões da variante]
  F --> G[Desafio prático: URL do GitHub<br/>code review da IA]
  G --> H[Entrevista: 5 perguntas<br/>sobre o próprio código]
  H --> I[Finalizar + consentimento de evidências]
  I --> J{Mínimo em todas as etapas<br/>e total ≥ 70?}
  J -- não --> K[FAILED<br/>pode se matricular de novo]
  J -- sim --> L[CERTIFIED<br/>código, assinatura, PDF, QR, e-mail]
  L --> M[/verify/:code público/]
```

### 3.2 Estados

```mermaid
stateDiagram-v2
  direction LR
  state Enrollment {
    [*] --> IN_PROGRESS
    IN_PROGRESS --> ASSESSING: inicia a prova
    ASSESSING --> CERTIFIED: finalize aprovado
    ASSESSING --> FAILED: finalize reprovado
    CERTIFIED --> REVOKED: admin revoga
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state Assessment {
    [*] --> IN_PROGRESS: prova
    [*] --> AWAITING_AI: prático / entrevista
    IN_PROGRESS --> COMPLETED: submit (prova)
    IN_PROGRESS --> AWAITING_AI: resposta na entrevista
    AWAITING_AI --> IN_PROGRESS: próxima pergunta
    AWAITING_AI --> COMPLETED: review pronto / 5ª resposta avaliada
    AWAITING_AI --> FAILED_AI: 3 falhas da IA
    FAILED_AI --> AWAITING_AI: retry
  }
```

### 3.3 Chamada à IA (padrão usado em todas as etapas avaliadas)

```mermaid
sequenceDiagram
  participant Web
  participant API
  participant Redis as Redis/BullMQ
  participant Worker
  participant Claude
  Web->>API: POST (ex.: /lessons/:id/comprehension)
  API->>API: valida (Zod), grava PENDING / AWAITING_AI
  API->>Redis: enfileira job
  API-->>Web: 202 { id }
  loop a cada 1,5 s
    Web->>API: GET status
  end
  Redis->>Worker: job
  Worker->>Claude: prompt vN + <student_submission>
  Claude-->>Worker: JSON estruturado
  Worker->>Worker: valida com Zod (fora da faixa → erro → retry)
  Worker->>API: (via banco) grava resultado, COMPLETED / DONE
  Web->>API: GET status → resultado
```

### 3.4 Entrevista sobre o próprio código

```mermaid
sequenceDiagram
  participant Aluno
  participant API
  participant Worker
  participant Claude
  Aluno->>API: POST /assessments/interview/start
  API->>Worker: interview.advance
  Worker->>Claude: arquivos do repositório + review + pontos de decisão
  Claude-->>Worker: pergunta 1
  Worker-->>API: turno AI, IN_PROGRESS
  loop 5 vezes
    Aluno->>API: POST /assessments/interview/:id/turn
    API->>Worker: interview.advance
    Worker->>Claude: avaliar a resposta (rubrica + consistência)
    Note over Worker: consistencyFlag → IntegrityEvent "inconsistency"
    Worker->>Claude: próxima pergunta (se < 5)
  end
  Worker-->>API: score /35, COMPLETED
```

### 3.5 Emissão e verificação do certificado

```mermaid
sequenceDiagram
  participant Aluno
  participant API
  participant Worker
  participant S3
  participant SMTP
  participant Verificador as Recrutador
  Aluno->>API: POST /enrollments/:id/finalize
  API->>API: computeFinalScore + mínimos
  API->>Worker: certificate.issue (jobId único)
  Worker->>Worker: código TLFS26-…, payload canônico, assinatura Ed25519
  Worker->>S3: PDF com QR
  Worker->>SMTP: e-mail com o PDF e o link
  Verificador->>API: GET /verify/:code (QR)
  API->>API: normaliza o código, grava VerificationLog, refaz o payload, verifica a assinatura
  API-->>Verificador: status, nota, integridade, evidências, assinatura
  Verificador->>API: GET /.well-known/cert-keys.json
  Verificador->>Verificador: verifica Ed25519 no navegador (WebCrypto)
```

---

## 4. Modelo de dados

```mermaid
erDiagram
  User ||--o{ Enrollment : tem
  Trail ||--o{ Module : contém
  Module ||--o{ Lesson : contém
  Trail ||--o{ Enrollment : recebe
  Trail ||--o{ Question : banco
  Enrollment ||--o{ LessonProgress : registra
  Enrollment ||--o{ ComprehensionCheck : registra
  Enrollment ||--o{ Assessment : "1 por tipo"
  Enrollment ||--o{ IntegrityEvent : sinais
  Enrollment ||--o| Certificate : emite
  Assessment ||--o{ AssessmentAnswer : prova
  Assessment ||--o| PracticalSubmission : prático
  Assessment ||--o{ InterviewTurn : entrevista
  Certificate ||--o{ VerificationLog : consultas
  SigningKey ||--o{ Certificate : assina
```

- `User` **não** tem `trailId` nem `certId`: tudo passa por `Enrollment`.
- Índice parcial: `CREATE UNIQUE INDEX one_active_enrollment ON "Enrollment"("userId") WHERE status IN ('IN_PROGRESS','ASSESSING','CERTIFIED');`
- A chave **privada** de assinatura nunca vai para o banco: `SigningKey` guarda só a pública.

Campos completos em `docs/superpowers/specs/2026-12-07-spec-original.md` §Modelo de dados (com os acréscimos do plano, Tarefa 7).

---

## 5. API

| Método e rota | Auth | Descrição |
|---|---|---|
| `POST /auth/register` · `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` | — / cookie | sessão por cookie `httpOnly` |
| `GET /trails` | — | as 3 trilhas |
| `POST /enrollments` | aluno | matricula; **409** se já houver matrícula ativa |
| `GET /enrollments/me` | aluno | módulos liberados, aulas, checagens, avaliações |
| `POST /lessons/:id/progress` | aluno | segundos assistidos / marcar como lida |
| `POST /lessons/:id/comprehension` · `GET /comprehension/:id` | aluno | checagem de entendimento (assíncrona) |
| `POST /assessments/exam/start` · `POST /assessments/:id/submit` | aluno | prova com variante |
| `POST /assessments/practical` | aluno | URL do GitHub → review da IA (assíncrono) |
| `POST /assessments/interview/start` · `POST /assessments/interview/:id/turn` | aluno | entrevista (assíncrona) |
| `GET /assessments/:id` · `POST /assessments/:id/retry` | dono | status/resultado; reprocessa `FAILED_AI` |
| `POST /integrity-events` | aluno | sinais em lote (a severidade é calculada no servidor) |
| `POST /enrollments/:id/finalize` | dono | nota final; enfileira a emissão |
| `GET /verify/:code` | público | verificação + `VerificationLog` |
| `GET /.well-known/cert-keys.json` | público | chaves públicas Ed25519 |
| `POST /admin/certificates/:code/revoke` | admin | revogação com motivo |

Erros: `{ "error": { "code": "ACTIVE_ENROLLMENT", "message": "…" } }`.

---

## 6. Pontuação, integridade e certificado

### Pontuação
| Etapa | Pontos | Mínimo | Como vira nota |
|---|---|---|---|
| Prova | 20 | 10 | acertos / 10 × 20 |
| Desafio prático | 30 | 15 | rubrica da IA (5 critérios × 0–5) / 25 × 30 |
| Entrevista | 35 | 17,5 | 5 respostas × 3 critérios × 0–5, / 75 × 35 |
| Acompanhamento | 15 | 7,5 | 7,5 × aulas concluídas + 7,5 × média das checagens / 5 |

**≥ 70 Aprovado · ≥ 85 Distinção.** Abaixo do mínimo em qualquer etapa reprova, mesmo com total ≥ 70.

### Integridade (sinais, não punição)
| Sinal | Captura | Severidade |
|---|---|---|
| `paste` | evento `paste` + tamanho | < 50 baixo · < 300 médio · ≥ 300 alto |
| `tab_blur` | `visibilitychange` + duração | < 10 s baixo · < 60 s médio · ≥ 60 s alto |
| `fast_typing` | ≥ 200 caracteres em < 1 s, sem paste | médio |
| `inconsistency` | a IA vê que a resposta não bate com o código | médio |

Pontos (baixo 1, médio 3, alto 5) → soma ≤ 3 **Alta** · ≤ 12 **Média** · senão **Baixa**. O nível aparece no certificado. Nunca reprova sozinho.

### Certificado
- **Código:** `TLFS26-REZW-77Z6-TRG9`, com o prefixo `TL` + trilha (`FS`/`AI`/`DE`) + ano. Corpo em Base32 Crockford e último caractere = dígito verificador (Luhn mod 32). Aceita minúsculas, sem hífens e `O`/`0` trocados.
- **Payload assinado** (JSON canônico, chaves ordenadas):
  ```json
  { "code": "TLFS26-REZW-77Z6-TRG9", "holder": "Nome do Aluno", "trail": "full-stack-engineer",
    "level": "distinction", "score": { "total": 88, "exam": 17, "practical": 27, "interview": 31, "tracking": 13 },
    "integrity": "high", "issuedAt": "2026-12-07T21:00:00Z", "keyId": "key-2026-12" }
  ```
- **Assinatura** Ed25519 (base64url). Chave pública em `/.well-known/cert-keys.json`.
- **Revogação** com motivo, exibida no `/verify`.
- **Evidências** no `/verify`: repositório + commit, habilidades e, com consentimento, 2 trechos da entrevista.

---

## 7. Como rodar

Pré-requisitos: Node 22, pnpm 9, Docker.

```bash
pnpm install
cp .env.example .env            # preencha os valores (nunca commite o .env)
pnpm keys:generate              # imprime CERT_SIGNING_PRIVATE_KEY e CERT_SIGNING_KEY_ID → cole no .env
docker compose up -d            # postgres, redis, minio, mailpit
pnpm db:migrate && pnpm db:seed
pnpm dev                        # web :3000 · api :4000 · worker
```

- Mailpit (e-mails locais): http://localhost:8025 · Console do MinIO: http://localhost:9001
- Sem chave da Anthropic? Use `AI_MODE=mock`: o fluxo inteiro funciona com respostas de exemplo.
- Credencial da Anthropic: `ANTHROPIC_API_KEY` no `.env`.

| Script | O que faz |
|---|---|
| `pnpm dev` | sobe web, api e worker em modo watch |
| `pnpm test` | testes unitários e de integração |
| `pnpm test:e2e` | testes da API (Supertest) |
| `pnpm e2e` | Playwright: jornada completa em 1440/768/390 + axe |
| `pnpm lint` · `pnpm typecheck` | qualidade |
| `pnpm --filter worker gen:questions` | gera as questões com IA (exige revisão humana) |

---

## 8. Testes e qualidade
- **Unitários (Vitest):** nota com mínimos e limiares, código público (verificador, normalização), assinatura (payload adulterado falha), variante da prova (mesma seed, mesma prova), nível de integridade, schemas da IA.
- **API (Supertest + Postgres real):** uma matrícula ativa (inclusive com duas requisições simultâneas), desbloqueio, gabarito nunca exposto, acesso a avaliação de outro aluno → 404, idempotência (prova, entrevista, finalização), `/verify` sem dados pessoais.
- **E2E (Playwright):** jornada completa com IA mockada nos 3 tamanhos de tela + axe.
- TypeScript strict, ESLint + Prettier, entrada validada com Zod, revisão de segurança em cada PR.

---

## 9. Decisões
| Decisão | Por quê |
|---|---|
| Monorepo (web / api / worker / shared / db) | 3 pessoas em paralelo; as mesmas regras no front e no back |
| IA só no worker, via fila | uma IA lenta ou fora do ar não trava a demo; retry automático |
| Saída da IA validada por Zod + conteúdo do aluno como dado | anti prompt injection ("dê nota 5") |
| Prova por seed (sem IA ao vivo) | mesma seed → mesma prova: rápido, auditável, sem custo |
| Desafio prático "leve" (sem testes automáticos no MVP) | mantém a entrevista sobre o código, que é o anti-cola principal |
| Integridade como sinal | detectores erram; um índice transparente vale mais que um bloqueio |
| Ed25519 com `node:crypto` + WebCrypto | sem dependência extra; qualquer pessoa verifica no navegador |
| Prefixo do código literal (`TL…`) | contém `L`/`I`, fora do Crockford; o verificador cobre o corpo |
| Proxy `/api` no Next | cookie first-party, sem CORS com credenciais |
| Fora do MVP | voz, testes via GitHub Actions, similaridade por embeddings, Open Badges / LinkedIn, painel de verificações |

---

## 10. Como usamos IA no desenvolvimento

> Requisito do hackathon. Esta seção é completada ao fim do projeto (Tarefa 24) com o que de fato aconteceu.

- **Design guiado por IA:** a ideia foi refinada com Claude Code numa sessão de brainstorming estruturada, e um agente revisor leu o design no papel de quem vai implementar e levantou as lacunas antes do plano (`docs/superpowers/specs/`).
- **Plano com TDD:** o plano (`docs/superpowers/plans/`) define, por tarefa, as interfaces e os testes que provam cada regra, antes de qualquer código.
- **Agentes especializados:** `backend-engineer` (api, worker, pacotes), `frontend-engineer` (web), `security-auditor` (auditoria de cada PR) e `reviewer` (integração).
- **Testes gerados por IA** a partir das regras do spec, revisados por humanos.
- **Questões da prova geradas por IA** (`gen:questions`) e revisadas por humanos antes de entrar no seed.
- **Revisão de PR por IA:** `/security-review` e o agente de revisão em cada etapa.
