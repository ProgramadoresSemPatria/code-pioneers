# code-pioneers

Projeto realizado por Danilo Brito, Matheus Silva e Nycolas Alberto.

**Code Pioneers** é uma plataforma de certificação técnica em que o certificado **se defende sozinho**. O aluno escolhe uma trilha (Full Stack Engineer, AI Engineer ou Data Engineer), estuda, faz uma prova com variante única, entrega um projeto no GitHub e **defende o próprio código numa entrevista com IA**. Quem copiou não consegue explicar as decisões. No fim, recebe um certificado assinado com Ed25519, que qualquer empresa confere em `/verify/:code`.

> **Status:** design e plano aprovados (2026-12-07); implementação em andamento. Veja `docs/backlog.md`.

## Documentação

| Documento | Conteúdo |
|---|---|
| [`docs/product.md`](docs/product.md) | problema, proposta, trilhas, jornada, pontuação, escopo |
| [`docs/architecture.md`](docs/architecture.md) | camadas, sessão, modelo de dados, invariantes, componentes, estrutura de pastas, fluxos |
| [`docs/decisions/`](docs/decisions/) | ADRs 0001–0009 (stack, nota, desafio, IA, integridade, certificado, seed, sessão, conteúdo das trilhas) |
| [`docs/team.md`](docs/team.md) | quem é dono de cada pasta, regras de merge e git |
| [`docs/backlog.md`](docs/backlog.md) | itens P01–P36, dono e status |
| [`docs/ai-usage.md`](docs/ai-usage.md) | IA no produto e no desenvolvimento |
| [`CONTEXT.md`](CONTEXT.md) | resumo para quem entra no projeto (pessoas e agentes) |
| `docs/superpowers/` | design detalhado e plano de implementação (TDD) |

## Arquitetura em uma imagem

```mermaid
flowchart LR
  B[Aluno] --> W[web · Next.js]
  R[Recrutador] -->|/verify/:code| W
  W -->|/api/*| A[api · NestJS]
  A --> DB[(PostgreSQL)]
  A -->|enfileira| Q[(Redis/BullMQ)]
  Q --> J[jobs · mesmo código da api]
  J --> DB
  J --> C[Claude API]
  J --> M[E-mail + PDF anexo]
  A -->|PDF gerado na hora| W
```

```
apps/web          telas + /verify (não calcula nota)
apps/api          NestJS + Prisma: HTTP, banco, conteúdo e jobs
                  (1 imagem, 2 processos: `pnpm start` e `pnpm start:jobs`)
packages/shared   regras puras e contratos: nota, código, assinatura (payload), variante, integridade, transições
content/<trilha>/ aulas, questões, desafio, rubrica e amostras de cada trilha
docs/             produto, arquitetura, time, ADRs, backlog, uso de IA
```

Detalhes, fluxos (sequência e estados) e diagrama do banco: [`docs/architecture.md`](docs/architecture.md).

## Como rodar

Pré-requisitos: Node 22, pnpm 9, Docker.

```bash
pnpm install
cp .env.example .env            # preencha os valores (nunca commite o .env)
pnpm keys:generate              # imprime CERT_SIGNING_PRIVATE_KEY e CERT_SIGNING_KEY_ID → cole no .env
docker compose up -d            # postgres, redis, mailpit
pnpm db:migrate && pnpm db:seed
pnpm dev                        # web :3000 · api :4000 · jobs
```

- E-mails locais: http://localhost:8025 (Mailpit). O PDF do certificado é gerado na hora (`/api/certificates/:code/pdf`), sem storage.
- Sem chave da Anthropic? Use `AI_MODE=mock`: o fluxo inteiro roda com respostas de exemplo.

| Script | O que faz |
|---|---|
| `pnpm dev` | web, api e jobs em modo watch |
| `pnpm test` · `pnpm test:e2e` | unitários/integração · API (Supertest) |
| `pnpm e2e` | Playwright: jornada completa em 1440/768/390 + axe |
| `pnpm lint` · `pnpm typecheck` | qualidade |
| `pnpm --filter api gen:questions --trail <slug>` | gera as questões com IA (revisão humana obrigatória) |

## Como usamos IA

Dentro do produto: checagem de entendimento, code review, entrevista e geração de questões. No desenvolvimento: design, plano, agentes de código, testes e revisão de PR. Detalhes em [`docs/ai-usage.md`](docs/ai-usage.md).
