# code-pioneers

Projeto realizado por Danilo Brito, Matheus Silva e Nycolas Alberto.

**Code Pioneers** é uma plataforma de certificação técnica em que o certificado **se defende sozinho**. O aluno escolhe uma trilha (Full Stack Engineer, AI Engineer ou Data Engineer), estuda, faz uma prova com variante única, entrega um projeto no GitHub e **defende o próprio código numa entrevista com IA**. Quem copiou não consegue explicar as decisões. No fim, recebe um certificado assinado com Ed25519, que qualquer empresa confere em `/verify/:code`.

> **Status:** design e plano aprovados (2026-12-07); implementação em andamento. Veja `docs/backlog.md`.

## Documentação

| Documento | Conteúdo |
|---|---|
| [`docs/product.md`](docs/product.md) | problema, proposta, trilhas, jornada, pontuação, escopo |
| [`docs/architecture.md`](docs/architecture.md) | camadas, sessão, modelo de dados, invariantes, componentes, estrutura de pastas, fluxos |
| [`docs/decisions/`](docs/decisions/) | ADRs 0001–0010 (stack, nota, desafio, IA, integridade, certificado, seed, sessão, conteúdo, serviços gratuitos) |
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
  A -->|jobs| Q[(fila pg-boss)]
  Q --> K[worker]
  K --> DB
  K --> C[Claude API]
  A -->|PDF sob demanda| W
  K --> M[E-mail]
```

```
apps/web          telas + /verify (não calcula nota)
apps/api          HTTP: sessão, autorização, validação (nunca chama a IA)
apps/worker       IA, code review, entrevista, emissão do certificado
packages/domain   regras puras: nota, código, assinatura, variante, integridade, transições
packages/db       Prisma — único ponto que fala com o banco
packages/integrations  GitHub
packages/catalog  lê content/ e challenges/
content/          aulas e questões das 3 trilhas (reservado)
challenges/       enunciados, rubricas e amostras públicas dos desafios
docs/             produto, arquitetura, ADRs, backlog, uso de IA
```

Detalhes, fluxos (sequência e estados) e diagrama do banco: [`docs/architecture.md`](docs/architecture.md).

## Como rodar

Pré-requisitos: Node 22, pnpm 9, Docker.

```bash
pnpm install
cp .env.example .env            # preencha os valores (nunca commite o .env)
pnpm keys:generate              # imprime CERT_SIGNING_PRIVATE_KEY e CERT_SIGNING_KEY_ID → cole no .env
docker compose up -d            # postgres, mailpit
pnpm db:migrate && pnpm db:seed
pnpm dev                        # web :3000 · api :4000 · worker (local: processo separado)
```

- E-mails locais: http://localhost:8025 (Mailpit)
- **Custo zero:** só serviços gratuitos (Vercel Hobby, Koyeb free, Neon free, Brevo free; PDF gerado sob demanda). Ver [ADR 0010](docs/decisions/0010-somente-servicos-gratuitos.md).
- Sem chave da Anthropic? Use `AI_MODE=mock`: o fluxo inteiro roda com respostas de exemplo.

| Script | O que faz |
|---|---|
| `pnpm dev` | web, api e worker em modo watch |
| `pnpm test` · `pnpm test:e2e` | unitários/integração · API (Supertest) |
| `pnpm e2e` | Playwright: jornada completa em 1440/768/390 + axe |
| `pnpm lint` · `pnpm typecheck` | qualidade |
| `pnpm --filter worker gen:questions` | gera as questões com IA (revisão humana obrigatória) |

## Como usamos IA

Dentro do produto: checagem de entendimento, code review, entrevista e geração de questões. No desenvolvimento: design, plano, agentes de código, testes e revisão de PR. Detalhes em [`docs/ai-usage.md`](docs/ai-usage.md).
