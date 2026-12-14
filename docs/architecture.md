# Arquitetura

> Estado: **planejado** (2026-12-07). No diagrama de componentes, as linhas tracejadas são o que fica fora do MVP. A coluna "Status" do `backlog.md` diz o que já foi implementado. Decisões em `adr/`.

**Resumo:** 2 apps e 1 pacote.

| Peça | O que é | Roda como |
|---|---|---|
| `apps/web` | Next.js: telas e `/verify` | Vercel |
| `apps/api` | NestJS + Prisma: HTTP, banco, conteúdo e **jobs** | **uma imagem, 2 processos**: `api` (`pnpm start`) e `jobs` (`pnpm start:jobs`) |
| `packages/shared` | regras puras e contratos Zod | importado pelos dois apps |
| `content/<trilha>/` | aulas, questões e desafio de cada trilha | lido pela API |

## 1. Camadas

| Pasta | Responsabilidade | Regra |
|---|---|---|
| `packages/shared/` | nota, código público, JSON canônico e payload, variante da prova, integridade, transições de estado, regras de conteúdo, schemas Zod (DTOs, IA, filas) | **puro**: roda no navegador e no Node; sem `node:*`, banco ou rede; testado com Vitest |
| `apps/api/prisma/` | schema, migrations, seed | o seed lê `content/` das 3 trilhas |
| `apps/api/src/<feature>/` | controllers e services HTTP (auth, trilhas, matrícula, aulas, avaliações, finalização, certificados, verify, admin) | valida a entrada com Zod, autoriza, **nunca chama a IA**; muda status só com `assertTransition` |
| `apps/api/src/content/` | lê `content/<trilha>/` do disco | o web nunca lê o disco: pede à API (`GET /trails/:slug/challenge`) |
| `apps/api/src/certificates/` | liberação (link + código), emissão com assinatura Ed25519 (`node:crypto`) e PDF gerado na hora | a chave privada vem do ambiente; token e código guardados só como hash |
| `apps/api/src/jobs/` | fila BullMQ `ai` (checagem, review, entrevista) e job periódico `system.housekeeping` na fila `system` (a cada 5 min: checks PENDING abandonados → FAILED_AI, `LoginThrottle` e `PracticalAttempt` antigos apagados) | roda no processo `jobs`; saída da IA validada por schema; faxina idempotente e segura com várias réplicas (`upsertJobScheduler`); só loga contagens |
| `apps/web/` | telas (Next.js App Router) e `/verify` público | chama a API; **não calcula nota** (só verifica a assinatura no navegador) |
| `content/<trilha>/` | `trail.json`, `aulas/*.md`, `questoes.json` (reservados) + `desafio.md`, `rubrica.md`, `amostras/` (públicos via API) | validado por `pnpm content:check` (ADR 0009) |
| `apps/api/scripts/` | geração de questões, geração de chaves, checagem de conteúdo | nunca gravam segredos |
| `apps/web/e2e/` | Playwright 1440 / 768 / 390 + axe | IA mockada |

## 2. Sessão

Não há tabela de sessões: a sessão é um cookie `cp_session` (`httpOnly`, `SameSite=Lax`, `Secure` em produção) com JWT assinado por `JWT_SECRET`, válido por 7 dias e stateless. Senhas com **argon2id**. O Next faz proxy de `/api/*`, então o cookie é first-party. Consequência: o logout apaga o cookie no navegador, mas revogar uma sessão no servidor exigiria uma lista de bloqueio, **que não foi implementada** (ADR 0008).

## 3. Modelo de dados (PostgreSQL)

| Tabela | Conteúdo |
|---|---|
| `User` | nome, e-mail único, hash da senha, papel (`STUDENT`/`ADMIN`) |
| `Trail` · `Module` · `Lesson` | catálogo das 3 trilhas (seed a partir de `content/`). `Module` tem pré-requisito e nota mínima de desbloqueio. Aula e módulo que saem do `trail.json` ficam com `archivedAt` preenchido (o seed não apaga; ADR 0023) |
| `Enrollment` | matrícula aluno ↔ trilha, status, `shareEvidence`. **Uma ativa por aluno** (índice parcial) |
| `LessonProgress` | segundos assistidos / leitura, `completedAt` (por matrícula) |
| `ComprehensionCheck` | explicação do aluno + `aiLevel` 1–5 + feedback, status `PENDING/DONE/FAILED_AI` |
| `Question` | banco de questões (gerado por IA, revisado por humano), gabarito como índice original |
| `Assessment` | `EXAM`/`PRACTICAL`/`INTERVIEW`, uma de cada por matrícula; status, seed, nota, `rubricVersion`, `aiModel` |
| `AssessmentAnswer` · `PracticalSubmission` · `InterviewTurn` | respostas da prova, repositório + commit + review + `codeSnapshot` (código lido do commit, gravado na revisão do prático e reaproveitado pela entrevista, que só baixa do GitHub se faltar ou o `sha` não bater; apagado no reenvio do prático e em cascata com o `Assessment`), turnos da entrevista com rubrica |
| `IntegrityEvent` | sinais com severidade calculada no servidor |
| `Certificate` | código público, notas, nível, integridade, `payloadHash`, assinatura, `keyId`, status. **Sem arquivo guardado**: o PDF é gerado na hora |
| `CertificateRelease` | liberação do aprovado: `tokenHash`, `codeHash` (SHA-256), `expiresAt` (7 dias), `attempts`, `usedAt`. Uma por matrícula |
| `SigningKey` | chaves **públicas** (a privada fica fora do banco) |
| `VerificationLog` | cada consulta ao `/verify` (método, IP com hash, user agent) |

```sql
CREATE UNIQUE INDEX one_active_enrollment ON "Enrollment"("userId")
  WHERE status IN ('IN_PROGRESS','ASSESSING','APPROVED','CERTIFIED');
```

## 4. Invariantes

1. O aluno só lê e escreve as próprias matrículas e avaliações (um recurso de outro aluno responde **404**). Admin tem permissões separadas, checadas no servidor.
2. Gabarito, seed da variante e rubricas internas **nunca vão ao navegador**.
3. A nota é calculada no servidor, de forma determinística, com pesos e mínimos fixos em `@cp/shared/score` (ADR 0002). Cada avaliação grava `rubricVersion` e `aiModel`.
4. Seed da variante = `HMAC(VARIANT_SECRET, assessmentId)`: o servidor reproduz, o aluno não prevê (ADR 0007).
5. Status só muda pelas transições de `@cp/shared/transitions` (`assertTransition`).
6. Uma matrícula ativa por aluno, garantida no banco.
7. A IA só roda no processo `jobs`. Saída fora do schema não vira nota. O conteúdo do aluno vai ao prompt como dado (ADR 0004).
8. O código do candidato **nunca é executado** por nenhum serviço nosso, só lido (ADR 0003).
9. A chave privada de assinatura fica fora do banco e do repositório. A emissão é idempotente por matrícula. O PDF é sempre reconstruído do certificado assinado (ADR 0006).
12. O certificado só nasce quando o **próprio aluno**, logado, usa o link e o código de liberação. O banco guarda só os hashes, com validade de 7 dias, no máximo 5 tentativas e uso único. Token e código nunca vão para log (ADR 0010).
10. `/verify` nunca expõe e-mail nem IDs internos. Os trechos da entrevista só aparecem com consentimento.
11. Sinais de integridade nunca reprovam sozinhos (ADR 0005).

## 5. Componentes

```mermaid
flowchart LR
  B[Navegador do aluno] --> W[apps/web<br/>Next.js]
  R[Recrutador / jurado] -->|/verify/:code| W
  W -->|/api/* e /.well-known/*| A[api<br/>apps/api: pnpm start]
  A --> DB[(PostgreSQL)]
  A -->|enfileira| Q[(Redis / BullMQ)]
  A -->|commit atual| G[GitHub API]
  A -->|assina na liberação · PDF na hora| P[Ed25519 + pdf-lib + qrcode]
  Q --> J[jobs<br/>apps/api: pnpm start:jobs]
  J --> DB
  J -->|saída estruturada| C[Gemini API]
  J -->|arquivos| G
  J -.->|fora do MVP| V[STT / TTS: entrevista por voz]
  J -.->|fora do MVP| GA[GitHub Actions: testes do desafio]
  J -.->|fora do MVP| E[Embeddings: similaridade]
  W -.->|fora do MVP| OB[Open Badges / LinkedIn]
```

`api` e `jobs` são **o mesmo código** (`apps/api`), com dois entrypoints. Localmente, `pnpm dev` sobe os dois. O código do candidato nunca executa no nosso servidor: os testes automáticos, quando existirem, rodam no GitHub Actions do próprio repositório do aluno.

## 6. Estrutura do repositório

```
code-pioneers/
├── apps/
│   ├── web/                              # Next.js — telas e /verify público
│   │   ├── next.config.ts                # rewrites /api/* e /.well-known/* → API
│   │   ├── playwright.config.ts          # projetos 1440 / 768 / 390
│   │   ├── e2e/                          # auth, aulas, avaliação, resultado, verify, jornada-completa
│   │   └── src/
│   │       ├── proxy.ts                  # rotas privadas sem sessão → /login
│   │       ├── app/
│   │       │   ├── (auth)/login/  (auth)/cadastro/
│   │       │   ├── trilhas/  painel/  aulas/[lessonId]/
│   │       │   ├── avaliacao/prova/  avaliacao/pratico/  avaliacao/entrevista/
│   │       │   ├── resultado/
│   │       │   └── verify/[code]/
│   │       ├── components/               # ui/, lesson/, assessment/, certificate/
│   │       └── lib/                      # api.ts · poll.ts · verify-signature.ts · integrity/
│   │
│   └── api/                              # NestJS — HTTP + jobs (mesmo código)
│       ├── Dockerfile                    # 1 imagem: serviço "api" e serviço "jobs"
│       ├── prisma/                       # schema.prisma · migrations/ (índice parcial) · seed.ts
│       ├── scripts/                      # gen-questions · keys-generate · content-check
│       ├── test/                         # *.e2e-spec.ts · factories.ts · setup.ts
│       └── src/
│           ├── main.ts                   # processo api (HTTP)
│           ├── main-jobs.ts              # processo jobs (BullMQ)
│           ├── app.module.ts  jobs.module.ts
│           ├── common/                   # prisma, zod pipe, guards, filas, erros
│           ├── content/                  # ContentService: lê content/<trilha>/
│           ├── auth/  trails/  enrollments/  lessons/  integrity/
│           ├── assessments/              # prova (+ variant-seed), prático (+ github.client), entrevista
│           ├── finalize/                 # POST /enrollments/:id/finalize
│           ├── certificates/             # signing · release (link + código) · issue · certificate-pdf · GET /certificates/:code/pdf
│           ├── verify/  admin/
│           └── jobs/
│               ├── processors/           # comprehension · practical-review · interview-advance
│               └── ai/                   # ai.service.ts (live | mock) · wrap.ts · prompts/*.v1.md · fixtures/
│
├── packages/
│   └── shared/                           # @cp/shared — regras puras e contratos (sem barril)
│       └── src/
│           ├── score.ts                  # pesos, mínimos, computeFinalScore
│           ├── public-code.ts            # Crockford + Luhn mod 32
│           ├── canonical-json.ts  payload.ts
│           ├── exam-variant.ts           # mulberry32 + sorteio 4/4/2
│           ├── integrity.ts  transitions.ts  repo.ts  content.ts  queues.ts
│           ├── ai-schemas/               # comprehension · practical · interview · questions
│           └── dto/                      # auth · enrollment · assessment · result · integrity · verify
│
├── content/                              # uma pasta por trilha
│   ├── full-stack-engineer/   ai-engineer/   data-engineer/
│   │   └── trail.json · aulas/*.md · questoes.json · desafio.md · rubrica.md · amostras/
│
├── docs/                                 # product · architecture · team · backlog · ai-usage · adr/ · superpowers/
├── docker-compose.yml                    # postgres · redis
├── .env.example  CONTEXT.md  README.md
└── pnpm-workspace.yaml  tsconfig.base.json  eslint.config.mjs  vitest.workspace.ts
```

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
  J -- sim --> R[APPROVED<br/>link + código de liberação<br/>mostrados uma vez]
  R --> S[Aluno abre o link<br/>e digita o código]
  S --> L[CERTIFIED<br/>código público, assinatura, PDF, QR]
  L --> M[/verify/:code público/]
```

### 7.2 Estados

```mermaid
stateDiagram-v2
  direction LR
  state Enrollment {
    [*] --> IN_PROGRESS
    IN_PROGRESS --> ASSESSING: inicia a prova
    ASSESSING --> APPROVED: finalize aprovado
    APPROVED --> CERTIFIED: aluno libera com link + código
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
  participant Redis as Redis/BullMQ
  participant Jobs as jobs (apps/api)
  participant Gemini
  Web->>API: POST (ex.: /lessons/:id/comprehension)
  API->>API: valida (Zod), autoriza, grava PENDING / AWAITING_AI
  API->>Redis: enfileira job
  API-->>Web: 202 { id }
  loop a cada 1,5 s
    Web->>API: GET status
  end
  Redis->>Jobs: job
  Jobs->>Gemini: prompt vN + <student_submission>
  Gemini-->>Jobs: JSON estruturado
  Jobs->>Jobs: valida com Zod (fora da faixa → erro → retry)
  Jobs->>Jobs: grava o resultado (COMPLETED / DONE)
  Web->>API: GET status → resultado
```

### 7.4 Entrevista sobre o próprio código

```mermaid
sequenceDiagram
  participant Aluno
  participant API
  participant Jobs as jobs (apps/api)
  participant Gemini
  Aluno->>API: POST /assessments/interview/start
  API->>Jobs: interview.advance
  Jobs->>Gemini: arquivos do repositório + review + pontos de decisão
  Gemini-->>Jobs: pergunta 1
  Jobs-->>API: turno AI, IN_PROGRESS
  loop 5 vezes
    Aluno->>API: POST /assessments/interview/:id/turn
    API->>Jobs: interview.advance
    Jobs->>Gemini: avaliar a resposta (rubrica + consistência)
    Note over Jobs: consistencyFlag → IntegrityEvent "inconsistency"
    Jobs->>Gemini: próxima pergunta (se < 5)
  end
  Jobs-->>API: score /35, COMPLETED
```

### 7.5 Emissão e verificação do certificado

```mermaid
sequenceDiagram
  participant Aluno
  participant API
  participant Verificador as Recrutador
  Aluno->>API: POST /enrollments/:id/finalize
  API->>API: computeFinalScore + mínimos → APPROVED
  API->>API: createRelease: token (256 bits) + código; grava só os hashes
  API-->>Aluno: link /certificado/liberar#<token> (token no fragmento, ADR 0027) + código (só desta vez)
  Aluno->>API: POST /certificates/release { token, code }
  API->>API: confere hash, validade, tentativas (≤ 5)
  API->>API: código TLFS26-…, payload canônico, assinatura Ed25519 → CERTIFIED
  API-->>Aluno: { code } → /verify/:code + Baixar PDF
  Verificador->>API: GET /certificates/:code/pdf (PDF gerado na hora)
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
  Enrollment ||--o| CertificateRelease : liberação
  SigningKey ||--o{ Certificate : assina
```

- `User` **não** tem `trailId` nem `certId`: tudo passa por `Enrollment`.
- Índice parcial: `CREATE UNIQUE INDEX one_active_enrollment ON "Enrollment"("userId") WHERE status IN ('IN_PROGRESS','ASSESSING','APPROVED','CERTIFIED');`
- A chave **privada** de assinatura nunca vai para o banco: `SigningKey` guarda só a pública.



---

