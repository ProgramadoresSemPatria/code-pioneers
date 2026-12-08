# Arquitetura

> Estado: **planejado** (2026-12-07). Só serviços gratuitos (ADR 0010). No diagrama de componentes, as linhas tracejadas são o que fica fora do MVP. A coluna "Status" do `backlog.md` diz o que já foi implementado. Decisões em `decisions/`.

## 1. Camadas

| Pasta | Responsabilidade | Regra |
|---|---|---|
| `packages/domain/` | política de nota, código público, payload e assinatura, variante da prova, integridade, transições de estado, schemas Zod e contratos | puro, sem IO (lint impede importar banco, rede, fs); testado com Vitest |
| `packages/db/` | schema Prisma, migrations, seed, `transitionEnrollment`/`transitionAssessment` | **único ponto que fala com o banco** |
| `packages/integrations/` | `GithubClient` | IO de rede compartilhado entre api e worker |
| `apps/api/` | rotas HTTP (NestJS): sessão, autorização, validação | valida a entrada com Zod; chama domain + db; **nunca chama a IA** |
| `apps/worker/` | jobs pg-boss: IA, code review, entrevista, emissão (assinatura, e-mail com o PDF) | todo IO lento; saída da IA validada por schema |
| `apps/web/` | telas (Next.js App Router) e `/verify` público | chama a API; **não calcula nota** (só verifica a assinatura no navegador) |
| `packages/catalog/` | lê `content/` e `challenges/` do disco | usado pelo seed, pelo worker (prompts) e pelo web (enunciado) |
| `content/<trilha>/` | `trail.json`, aulas em markdown, banco de questões | reservado: nunca servido cru; validado por `pnpm content:check` (ADR 0009) |
| `challenges/<trilha>/` | enunciado, `rubric.md` e amostras públicas do desafio | nada reservado aqui |
| `packages/db/prisma/seed/` · `*/scripts/` | seed, geração de questões, geração de chaves | utilitários; nunca gravam segredos |
| `apps/web/e2e/` | Playwright 1440 / 768 / 390 + axe | IA mockada |

## 2. Sessão

Não há tabela de sessões: a sessão é um cookie `cp_session` (`httpOnly`, `SameSite=Lax`, `Secure` em produção) com JWT assinado por `JWT_SECRET`, válido por 7 dias e stateless. Senhas com **argon2id**. O Next faz proxy de `/api/*`, então o cookie é first-party. Consequência: o logout apaga o cookie no navegador, mas revogar uma sessão no servidor exigiria uma lista de bloqueio, **que não foi implementada** (ADR 0008).

## 3. Modelo de dados (PostgreSQL)

| Tabela | Conteúdo |
|---|---|
| `User` | nome, e-mail único, hash da senha, papel (`STUDENT`/`ADMIN`) |
| `Trail` · `Module` · `Lesson` | catálogo das trilhas (seed). `Module` tem pré-requisito e nota mínima de desbloqueio |
| `Enrollment` | matrícula aluno ↔ trilha, status, `shareEvidence`, `policyVersion`. **Uma ativa por aluno** (índice parcial) |
| `LessonProgress` | segundos assistidos / leitura, `completedAt` (por matrícula) |
| `ComprehensionCheck` | explicação do aluno + `aiLevel` 1–5 + feedback, status `PENDING/DONE/FAILED_AI` |
| `Question` | banco de questões (gerado por IA, revisado por humano), gabarito como índice original |
| `Assessment` | `EXAM`/`PRACTICAL`/`INTERVIEW`, uma de cada por matrícula; status, seed, nota, `rubricVersion`, `aiModel` |
| `AssessmentAnswer` · `PracticalSubmission` · `InterviewTurn` | respostas da prova, repositório + commit + review, turnos da entrevista com rubrica |
| `IntegrityEvent` | sinais com severidade calculada no servidor |
| `StatusTransition` | histórico de toda mudança de status (matrícula e avaliação) |
| `Certificate` | código público, notas, nível, integridade, `payloadHash`, assinatura, `keyId`, status, `emailedAt` (o PDF é gerado sob demanda, não armazenado) |
| `SigningKey` | chaves **públicas** (a privada fica fora do banco) |
| `VerificationLog` | cada consulta ao `/verify` (método, IP com hash, user agent) |

```sql
CREATE UNIQUE INDEX one_active_enrollment ON "Enrollment"("userId")
  WHERE status IN ('IN_PROGRESS','ASSESSING','CERTIFIED');
```

## 4. Invariantes

1. O aluno só lê e escreve as próprias matrículas e avaliações (um recurso de outro aluno responde **404**). Admin tem permissões separadas, checadas no servidor.
2. Gabarito, seed da variante e rubricas internas **nunca vão ao navegador**.
3. A nota é calculada no servidor, de forma determinística, registrando `policyVersion` (ADR 0002) e, por avaliação, `rubricVersion` e `aiModel`.
4. Seed da variante = `HMAC(VARIANT_SECRET, assessmentId)`: o servidor reproduz, o aluno não prevê (ADR 0007).
5. Status só muda pelas transições de `packages/domain/src/transitions.ts`, e cada mudança gera um `StatusTransition`.
6. Uma matrícula ativa por aluno, garantida no banco.
7. A IA só roda no worker. Saída fora do schema não vira nota. O conteúdo do aluno vai ao prompt como dado (ADR 0004).
8. O código do candidato **nunca é executado** por nenhum serviço nosso, só lido (ADR 0003).
9. A chave privada de assinatura fica fora do banco e do repositório. A emissão é idempotente por matrícula (ADR 0006).
10. `/verify` nunca expõe e-mail nem IDs internos. Os trechos da entrevista só aparecem com consentimento.
11. Sinais de integridade nunca reprovam sozinhos (ADR 0005).

## 5. Componentes

```mermaid
flowchart LR
  B[Navegador do aluno] --> W[apps/web<br/>Next.js]
  R[Recrutador / jurado] -->|/verify/:code| W
  W -->|/api/* e /.well-known/*| A[apps/api<br/>NestJS]
  A --> DB[(PostgreSQL)]
  A -->|jobs| Q[(fila pg-boss<br/>no Postgres)]
  A -->|commit atual| G[GitHub API]
  Q --> K[apps/worker]
  K --> DB
  K -->|saída estruturada| C[Claude API]
  K -->|arquivos| G
  A -->|PDF sob demanda| P[pdf-lib + qrcode]
  K -->|e-mail + PDF anexo| M[SMTP: Brevo free / Mailpit]
  K -.->|fora do MVP| V[STT / TTS: entrevista por voz]
  K -.->|fora do MVP| GA[GitHub Actions: testes do desafio]
  K -.->|fora do MVP| E[Embeddings: similaridade]
  W -.->|fora do MVP| OB[Open Badges / LinkedIn]
```

O código do candidato nunca executará no servidor web nem no worker: os testes automáticos, quando existirem, rodam no GitHub Actions do próprio repositório do aluno.

## 6. Estrutura do repositório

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
│   └── worker/                           # pg-boss — tudo que é lento ou chama a IA (em produção roda no processo da api)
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
│           │   └── certificate-issue.ts  # código, assinatura, e-mail com PDF anexo
│           └── certificate/              # build-payload, mailer
│
├── packages/
│   ├── domain/                           # @cp/domain — camada de domínio PURA (sem IO)
│   │   ├── scripts/keys-generate.ts      # imprime um par Ed25519 (não grava arquivo)
│   │   └── src/
│   │       ├── score.ts                  # política de nota versionada, computeFinalScore
│   │       ├── public-code.ts            # Crockford + Luhn mod 32
│   │       ├── canonical-json.ts  payload.ts
│   │       ├── exam-variant.ts           # mulberry32 + sorteio 4/4/2
│   │       ├── integrity.ts              # severidade e nível
│   │       ├── transitions.ts            # únicas transições de status permitidas
│   │       ├── repo.ts                   # parseGithubUrl, selectFiles
│   │       ├── content.ts                # seções obrigatórias e schemas do conteúdo
│   │       ├── ai-schemas.ts  queues.ts  dto/{auth,enrollment,assessment,integrity,verify}.ts
│   │       └── node/                     # @cp/domain/node — só node:crypto, sem rede
│   │           ├── certificate-pdf.ts    # pdf-lib + QR, determinístico
│   │           ├── signing.ts            # Ed25519
│   │           └── variant-seed.ts       # HMAC(VARIANT_SECRET, assessmentId)
│   ├── catalog/                          # @cp/catalog — lê content/ e challenges/
│   ├── integrations/                     # @cp/integrations — IO de rede compartilhado
│   │   └── src/github.ts                 # GithubClient
│   └── db/                               # @cp/db — único ponto que fala com o banco
│       ├── src/transitions.ts            # transitionEnrollment / transitionAssessment + histórico
│       └── prisma/
│           ├── schema.prisma
│           ├── migrations/               # inclui o índice parcial one_active_enrollment
│           └── seed/                     # 3 trilhas, Full Stack 2×3 aulas, 20 questões, admin
│
├── content/                              # reservado (gabarito): trail.json, lessons/*.md, questions.json
│   ├── full-stack-engineer/   ai-engineer/   data-engineer/
├── challenges/                           # público: README.md, rubric.md, samples/
│   ├── full-stack-engineer/   ai-engineer/   data-engineer/
├── docs/
│   ├── product.md  architecture.md  backlog.md  team.md  ai-usage.md  deploy.md
│   ├── decisions/                        # ADRs 0001…
│   └── superpowers/{specs,plans}/        # design e plano de implementação
├── docker-compose.yml                    # postgres, mailpit
├── .env.example                          # chaves sem valores reais
├── CONTEXT.md                            # contexto para pessoas e agentes
├── pnpm-workspace.yaml  tsconfig.base.json  eslint.config.mjs  vitest.workspace.ts
└── README.md
```

---

## 7. Fluxos

### 7.1 Jornada do aluno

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

### 7.2 Estados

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

### 7.3 Chamada à IA (padrão usado em todas as etapas avaliadas)

```mermaid
sequenceDiagram
  participant Web
  participant API
  participant Fila as pg-boss (Postgres)
  participant Worker
  participant Claude
  Web->>API: POST (ex.: /lessons/:id/comprehension)
  API->>API: valida (Zod), autoriza, grava PENDING / AWAITING_AI
  API->>Fila: enfileira job
  API-->>Web: 202 { id }
  loop a cada 1,5 s
    Web->>API: GET status
  end
  Fila->>Worker: job
  Worker->>Claude: prompt vN + <student_submission>
  Claude-->>Worker: JSON estruturado
  Worker->>Worker: valida com Zod (fora da faixa → erro → retry)
  Worker->>Worker: grava resultado via @cp/db (COMPLETED / DONE)
  Web->>API: GET status → resultado
```

### 7.4 Entrevista sobre o próprio código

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

### 7.5 Emissão e verificação do certificado

```mermaid
sequenceDiagram
  participant Aluno
  participant API
  participant Worker
  participant SMTP
  participant Verificador as Recrutador
  Aluno->>API: POST /enrollments/:id/finalize
  API->>API: computeFinalScore + mínimos
  API->>Worker: certificate.issue (singletonKey = matrícula)
  Worker->>Worker: código TLFS26-…, payload canônico, assinatura Ed25519
  Worker->>SMTP: e-mail com o PDF (gerado em memória) anexado + link
  Verificador->>API: GET /verify/:code (QR)
  API->>API: normaliza o código, grava VerificationLog, refaz o payload, verifica a assinatura
  API-->>Verificador: status, nota, integridade, evidências, assinatura
  Verificador->>API: GET /.well-known/cert-keys.json
  Verificador->>Verificador: verifica Ed25519 no navegador (WebCrypto)
```

---

## 8. Modelo de dados (diagrama)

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
  Enrollment ||--o{ StatusTransition : histórico
  Assessment ||--o{ StatusTransition : histórico
```

- `User` **não** tem `trailId` nem `certId`: tudo passa por `Enrollment`.
- Índice parcial: `CREATE UNIQUE INDEX one_active_enrollment ON "Enrollment"("userId") WHERE status IN ('IN_PROGRESS','ASSESSING','CERTIFIED');`
- A chave **privada** de assinatura nunca vai para o banco: `SigningKey` guarda só a pública.



---

