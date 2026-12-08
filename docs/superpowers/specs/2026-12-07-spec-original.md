# Brief original do time (2026-12-07)

> Cópia do brief enviado pelo time. O design em `2026-12-07-certificacao-design.md` complementa este texto e prevalece onde os dois divergem.

## Regras do desafio (obrigatórias)
- O sistema certifica três perfis: Full Stack Engineer, AI Engineer e Data Engineer. O aluno escolhe apenas um. Isso precisa ser garantido no banco, não só na interface.
- IA dentro do produto (avaliação, entrevista, feedback) e IA no desenvolvimento.
- O certificado precisa ser verificável por alguém de fora.

## Ideia central
Um "certificado que se defende sozinho": cada etapa confere a anterior. O aluno entrega um desafio prático e depois defende o próprio código numa entrevista com IA. Quem copiou não consegue explicar as decisões.

## Jornada do aluno
1. Login / registro
2. Escolhe 1 trilha → cria uma matrícula (enrollment)
3. Aulas (vídeo/texto) com tracking; módulos liberados em sequência ("Fundamentos" liberado, "Nível 1" travado até concluir o anterior)
4. Checagem de entendimento por aula: o aluno explica com as próprias palavras (texto; voz depois) e a IA dá nível 1–5 com feedback
5. Prova técnica adaptativa: questões com variante única por aluno (seed)
6. Desafio prático: link do repositório GitHub, testes automáticos e code review da IA
7. Entrevista com IA sobre o código entregue
8. Cálculo da nota final
9. Emissão do certificado assinado (PDF + QR + e-mail) e página pública /verify/:code

## Pontuação
| Etapa | Pontos | Mínimo |
|---|---|---|
| Prova adaptativa | 20 | 10 |
| Desafio prático | 30 | 15 |
| Entrevista com IA | 35 | 17,5 |
| Acompanhamento (tracking + checagens) | 15 | 7,5 |
| Total | 100 | ≥70 Aprovado · ≥85 Distinção |

Reprova quem não atingir o mínimo em qualquer etapa, mesmo com total ≥70.

## Anti-cola (registrar sinais, não só bloquear)
Capture no frontend e grave em `integrity_events`:
- `paste` (com tamanho do texto colado)
- `tab_blur` (saída da aba, com duração)
- `fast_typing` (bloco grande de texto em poucos ms)
- `similarity` (embeddings de respostas dissertativas comparados entre alunos)
- `inconsistency` (a IA detecta que a fala na entrevista não bate com o código)

Some os eventos por severidade e gere um `integrity_level` (high | medium | low) exibido no certificado. Nunca reprove automaticamente só por um sinal.

## Validação do certificado
- `public_code` no formato `TSWI26-REZW-77Z6-TRG9`: Base32 Crockford, sem caracteres ambíguos, com dígito verificador
- QR code apontando para `/verify/{code}`
- Payload JSON canônico assinado com Ed25519; chave pública exposta em `GET /.well-known/cert-keys.json`
- Status `valid | revoked` com motivo
- A página /verify mostra nome, trilha, nível, nota detalhada, nível de integridade, data e evidências (link do repo, habilidades), além de "válido / revogado"
- Cada verificação grava um `verification_logs`

Exemplo de payload assinado:

```json
{
  "code": "TSWI26-REZW-77Z6-TRG9",
  "holder": "Nome do Aluno",
  "trail": "full-stack-engineer",
  "level": "distinction",
  "score": { "total": 88, "exam": 17, "practical": 27, "interview": 31, "tracking": 13 },
  "integrity": "high",
  "issuedAt": "2026-12-07T21:00:00Z",
  "keyId": "key-2026-01"
}
```

## Stack
- Monorepo com pnpm workspaces: `apps/web`, `apps/api`, `apps/worker`, `packages/shared` (tipos, schemas Zod, util de assinatura e código)
- Frontend: Next.js (App Router) + TypeScript + Tailwind, visual inspirado na Borderless (escuro, limpo, tipografia forte)
- API: NestJS + Prisma + PostgreSQL
- Filas: Redis + BullMQ para tudo que chama IA ou demora (correção, entrevista, emissão)
- IA: Claude via API (Anthropic SDK), isolado em um `AiService` com prompts versionados em arquivos (`rubric_version`)
- Storage: S3 compatível (MinIO no docker-compose) para áudios e PDFs
- PDF + QR: pdf-lib + qrcode
- E-mail: Resend (ou Mailpit no ambiente local)
- Infra local: `docker-compose.yml` com Postgres, Redis, MinIO e Mailpit
- Segredos só em `.env` (nunca commitados); entregar um `.env.example`

## Modelo de dados (Prisma)
`User` não tem `trailId` nem `certId`; tudo passa por `Enrollment`.

- **User** (id uuid, name, email único, passwordHash, role STUDENT|ADMIN, createdAt)
- **Trail** (id, slug único, name, description, passingScore)
- **Module** (id, trailId, title, position, unlockRequiresModuleId?, unlockMinScore?)
- **Lesson** (id, moduleId, title, type VIDEO|TEXT, contentUrl, durationSec, position)
- **Enrollment** (id, userId, trailId, status IN_PROGRESS|ASSESSING|CERTIFIED|FAILED|REVOKED, startedAt, finishedAt?)
  - Índice único parcial (migration SQL): `CREATE UNIQUE INDEX one_active_enrollment ON "Enrollment"("userId") WHERE status IN ('IN_PROGRESS','ASSESSING','CERTIFIED');`
- **LessonProgress** (enrollmentId + lessonId como PK composta, watchedSeconds, completedAt?)
- **ComprehensionCheck** (id, enrollmentId, lessonId, mode TEXT|VOICE, responseText, audioUrl?, aiLevel 1–5, aiFeedback, createdAt)
- **Question** (id, trailId, moduleId?, difficulty, statement, options Json, answer, source AI|HUMAN, reviewed)
- **Assessment** (id, enrollmentId, type EXAM|PRACTICAL|INTERVIEW, status, seed, score?, maxScore, rubricVersion, aiModel, startedAt, finishedAt?)
- **AssessmentAnswer** (id, assessmentId, questionId, response, isCorrect, timeSpentMs)
- **PracticalSubmission** (id, assessmentId, repoUrl, commitSha, testResults Json, aiReview Json)
- **InterviewTurn** (id, assessmentId, turnNo, speaker AI|CANDIDATE, text, audioUrl?, rubricScores Json?)
- **IntegrityEvent** (id, enrollmentId, assessmentId?, type, severity LOW|MED|HIGH, payload Json, createdAt)
- **Certificate** (id, enrollmentId único, publicCode único, finalScore, level APPROVED|DISTINCTION, scoreBreakdown Json, integrityLevel, payloadHash, signature, keyId, status VALID|REVOKED, revokedReason?, issuedAt, expiresAt?)
- **SigningKey** (keyId, publicKey, active, createdAt); a chave privada fica só no `.env`
- **VerificationLog** (id, certificateId, method QR|LINK|CODE, ipHash, userAgent, verifiedAt)

Seed: as 3 trilhas e, para Full Stack Engineer, 2 módulos ("Fundamentos" liberado e "Nível 1" travado), 3 aulas cada e 20 questões.

## Endpoints principais (API)
- `POST /auth/register`, `POST /auth/login` (JWT)
- `GET /trails`, `POST /enrollments` (409 se já houver matrícula ativa)
- `GET /enrollments/me` (progresso, módulos liberados, notas parciais)
- `POST /lessons/:id/progress`, `POST /lessons/:id/comprehension`
- `POST /assessments/exam/start` → questões geradas a partir da seed; `POST /assessments/:id/submit`
- `POST /assessments/practical` (repoUrl) → job de correção
- `POST /assessments/interview/start`, `POST /assessments/interview/:id/turn` (a IA gera a próxima pergunta usando o código e o review do desafio)
- `POST /integrity-events` (em lote)
- `POST /enrollments/:id/finalize` → calcula a nota e enfileira a emissão
- `GET /verify/:code` (público) e `GET /.well-known/cert-keys.json`

## Escopo do MVP
- Trilha Full Stack completa com 2 módulos
- Prova com variantes por aluno
- Entrevista com IA em texto
- Certificado com código + QR + assinatura Ed25519 + PDF
- Página /verify funcionando, inclusive verificando a assinatura

Depois, se sobrar tempo: entrevista por voz (STT → LLM → TTS), desafio prático com testes via GitHub Actions, índice de integridade completo, Open Badges 3.0 / botão do LinkedIn, painel com o log de verificações.

## Qualidade
- TypeScript strict, ESLint + Prettier, validação de entrada com Zod
- Testes unitários (Vitest/Jest) para: cálculo de nota com mínimos, geração e validação do public_code, assinatura e verificação Ed25519, e a regra de uma matrícula ativa
- Prompts de IA com saída em JSON validada por schema; se a IA falhar, a avaliação fica PENDING e é reprocessada pela fila
- README com: como rodar (`docker compose up` + `pnpm dev`), arquitetura, decisões e uma seção "Como usamos IA no desenvolvimento"

## Como começar
1. Ler o documento e devolver um plano em etapas (estrutura de pastas, ordem de implementação e riscos), sem escrever código.
2. Depois da aprovação: montar o monorepo, o docker-compose, o schema Prisma + migration do índice parcial e o seed.
3. Em seguida: auth → matrícula → aulas/tracking → prova → entrevista → finalização → certificado → /verify.
4. Ao final de cada etapa: rodar os testes, fazer commit com mensagem descritiva e mostrar o que mudou.

Padrões assumidos para perguntas em aberto: trilha da demo (Full Stack), framework da API (NestJS), voz no MVP (não), LLM (Claude via API).
