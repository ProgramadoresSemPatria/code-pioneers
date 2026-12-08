# Code Pioneers

**Certificação técnica em que o certificado se defende sozinho.**

Projeto realizado por Danilo Brito, Matheus Silva e Nycolas Alberto.

> **Status:** em desenvolvimento para a demo do hackathon (2026-12-13). · **Deploy:** _link publicado na entrega_ · **Verificar um certificado:** `/verify/<código>`

---

## Problema
Uma prova sozinha prova pouco: dá para colar ou pedir a resposta a uma IA. A empresa que recebe um certificado não sabe se pode confiar nele, nem *o que* a pessoa realmente sabe.

## Solução
Cada etapa confere a anterior. O aluno estuda, faz uma prova com variante única, entrega um projeto no GitHub e **defende o próprio código numa entrevista com IA**. Quem copiou não consegue explicar as decisões. No fim, recebe um certificado **assinado digitalmente**, que qualquer empresa verifica, mesmo sem confiar no nosso site.

```mermaid
flowchart LR
  A[Aulas +<br/>checagem por IA] --> B[Prova com<br/>variante única]
  B --> C[Desafio prático<br/>repositório GitHub]
  C --> D[Entrevista com IA<br/>sobre o próprio código]
  D --> E[Nota com mínimo<br/>por etapa]
  E --> L[Link + código<br/>de liberação]
  L --> F[Certificado assinado<br/>PDF + QR]
  F --> G[/verify público<br/>com evidências/]
```

| Trilha | Desafio prático | Na entrevista, a IA pergunta sobre… |
|---|---|---|
| Full Stack Engineer | API REST com autenticação + tela que consome a API | arquitetura, segurança, escala |
| AI Engineer | pipeline RAG ou agente, com avaliação das respostas | chunking, alucinação, custo por token |
| Data Engineer | ETL que limpa um CSV sujo e carrega no Postgres | modelagem, idempotência, qualidade de dados |

| Etapa | Pontos | Mínimo |
|---|---|---|
| Prova | 20 | 10 |
| Desafio prático | 30 | 15 |
| Entrevista com IA | 35 | 17,5 |
| Acompanhamento | 15 | 7,5 |

≥ 70 **Aprovado** · ≥ 85 **Distinção** · abaixo do mínimo em qualquer etapa reprova.

## Stack

| Camada | Tecnologia |
|---|---|
| Front | Next.js (App Router), TypeScript, Tailwind |
| API | NestJS, Prisma, PostgreSQL, Zod, JWT em cookie, argon2 |
| Jobs | Redis + BullMQ (mesmo código da API, processo separado) |
| IA | Claude via `@anthropic-ai/sdk`, com saída estruturada validada |
| Certificado | liberação por link + código, Ed25519 (`node:crypto` + WebCrypto), pdf-lib, qrcode |
| Testes | Vitest, Supertest, Playwright + axe |

```mermaid
flowchart LR
  U[Aluno / Recrutador] --> W[web · Next.js]
  W -->|/api/*| A[api · NestJS]
  A --> DB[(PostgreSQL)]
  A -->|enfileira IA| Q[(Redis)]
  A -->|liberação · assinatura · PDF| W
  Q --> J[jobs · mesmo código]
  J --> DB
  J --> C[Claude API]
```

Detalhes: [`docs/architecture.md`](docs/architecture.md).

## Decisões

| ADR | Decisão |
|---|---|
| [0001](docs/adr/0001-stack-e-estrutura.md) | 2 apps + 1 pacote; jobs no mesmo código da API |
| [0002](docs/adr/0002-politica-de-nota.md) | pesos fixos e mínimo por etapa |
| [0003](docs/adr/0003-desafio-pratico-por-repositorio-e-entrevista.md) | desafio por repositório + entrevista sobre o código |
| [0004](docs/adr/0004-ia-somente-nos-jobs.md) | IA só nos jobs, saída validada por schema |
| [0005](docs/adr/0005-integridade-da-avaliacao.md) | integridade como sinal, não punição |
| [0006](docs/adr/0006-certificado-assinado-ed25519.md) | certificado assinado com Ed25519, verificado no navegador |
| [0007](docs/adr/0007-seed-da-variante-por-hmac.md) | prova única por aluno com seed HMAC |
| [0008](docs/adr/0008-sessao-stateless.md) | sessão stateless em cookie |
| [0009](docs/adr/0009-conteudo-das-trilhas-em-arquivos.md) | 3 trilhas completas, conteúdo em arquivos |
| [0010](docs/adr/0010-liberacao-do-certificado-sem-email.md) | sem e-mail: o aluno libera o certificado com link + código |

## Como rodar

Pré-requisitos: Node 22, pnpm 9, Docker.

```bash
pnpm install
cp .env.example .env            # preencha (nunca commite o .env)
pnpm keys:generate              # imprime a chave de assinatura → cole no .env
docker compose up -d            # postgres, redis
pnpm db:migrate && pnpm db:seed
pnpm dev                        # web :3000 · api :4000 · jobs
```

- Sem chave da Anthropic? Deixe `AI_MODE=mock`: o fluxo inteiro roda com respostas de exemplo.
- Copie `.env.example` para `.env` (`cp .env.example .env`) e rode `pnpm dev`: a api e os jobs carregam o `.env` da raiz sozinhos em dev (variável já definida no shell tem prioridade; em produção nada é carregado). O processo de jobs recusa subir sem `AI_MODE` (`live` ou `mock`).
- Testes: `pnpm test` · `pnpm test:e2e` · `pnpm e2e`.

## Rodando localmente

```bash
POSTGRES_PORT=5435 docker compose up -d   # Postgres + Redis (omita POSTGRES_PORT se a 5432 estiver livre)
pnpm install
pnpm test                                  # unitários (a fila precisa do Redis em localhost:6379)
pnpm test:e2e                              # testes da API
```

- `POSTGRES_PORT` e `REDIS_PORT` só mudam a porta publicada no host pelo `docker-compose.yml` (padrões 5432 e 6379). Se mudar a do Postgres, ajuste a porta em `DATABASE_URL` no seu `.env`.
- Os testes não dependem do `.env`: usam `REDIS_URL` se existir e, senão, `redis://localhost:6379`.
- Node 22 (`.nvmrc`). O Prisma avisa em versões de Node fora de 20.19+/22.12+/24+.

## Screenshots

_Adicionadas na entrega._

| Tela | Imagem |
|---|---|
| Escolha da trilha | `docs/screenshots/trilhas.png` |
| Aula com checagem de entendimento | `docs/screenshots/aula.png` |
| Entrevista sobre o código | `docs/screenshots/entrevista.png` |
| Certificado (PDF) | `docs/screenshots/certificado.png` |
| Verificação pública | `docs/screenshots/verify.png` |

## Deploy

| Serviço | URL |
|---|---|
| Web | _a publicar_ |
| API | _a publicar_ |

## Mais documentação

| Arquivo | Para quem | Conteúdo |
|---|---|---|
| `README.md` | pessoas (recrutadores, devs) | problema, solução, stack, decisões, como rodar |
| [`CONTEXT.md`](CONTEXT.md) | o time e o agente | domínio, regras de negócio, glossário, entidades |
| [`CLAUDE.md`](CLAUDE.md) | o agente (Claude Code) | comandos, convenções, estrutura, o que não mexer |
| [`docs/adr/`](docs/adr/) | quem vier depois | contexto → decisão → alternativas → consequências |
| [`.env.example`](.env.example) | quem clona o repositório | variáveis necessárias |
| [`docs/architecture.md`](docs/architecture.md) · [`docs/team.md`](docs/team.md) · [`docs/backlog.md`](docs/backlog.md) · [`docs/product.md`](docs/product.md) · [`docs/ai-usage.md`](docs/ai-usage.md) | o time | arquitetura detalhada, divisão do trabalho, backlog, produto, uso de IA |

## Como usamos IA
No produto: checagem de entendimento, code review, entrevista e geração de questões. No desenvolvimento: design, plano, agentes de código, testes e revisão de PR. Detalhes em [`docs/ai-usage.md`](docs/ai-usage.md).
