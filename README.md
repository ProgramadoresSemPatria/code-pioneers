<div align="center">

# 🛡️ Code Pioneers

### Certificação técnica em que o certificado se defende sozinho.

![Status](https://img.shields.io/badge/MVP-em%20finaliza%C3%A7%C3%A3o-f59e0b?style=for-the-badge)
[![CI da dev](https://github.com/ProgramadoresSemPatria/code-pioneers/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/ProgramadoresSemPatria/code-pioneers/actions/workflows/ci.yml)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)
![Node](https://img.shields.io/badge/Node-22-339933?style=flat-square&logo=nodedotjs&logoColor=white)

[**Como funciona**](#-como-funciona) · [**Arquitetura**](#%EF%B8%8F-arquitetura-técnica) · [**Como rodar**](#-como-rodar) · [**Verificar certificado**](#emissão-e-verificação-do-certificado) · [**Deploy e finalização**](#-deploy-e-finalização) · [**Decisões**](#-decisões-adrs)

</div>

---

## 🎯 Problema

Uma prova sozinha prova pouco: dá para colar ou pedir a resposta a uma IA. A empresa que recebe um certificado não sabe se pode confiar nele, nem o que a pessoa realmente sabe.

## 💡 Solução

O aluno estuda, faz uma prova com variante única, entrega um projeto no GitHub e **explica as decisões do próprio código em uma entrevista com IA**. A entrevista compara as respostas com o repositório entregue.

Quem atende aos critérios da avaliação pode emitir um **certificado assinado digitalmente**. Qualquer pessoa pode conferir a assinatura com a chave pública do emissor.

---

## 🧭 Como funciona

```mermaid
flowchart LR
    A([Escolhe 1 trilha]) --> B[Aulas + checagem<br/>de entendimento]
    B --> C[Prova<br/>variante única]
    C --> D[Desafio prático<br/>repositório GitHub]
    D --> E{{Entrevista com IA<br/>sobre o próprio código}}
    E --> F[Nota final<br/>mínimo por etapa]
    F --> G([🔏 Certificado<br/>assinado Ed25519])
    G --> H([🔎 /verify/código])

    style E fill:#f59e0b,stroke:#b45309,color:#000
    style G fill:#6366f1,stroke:#4338ca,color:#fff
```

### Trilhas

| Trilha | 🛠️ Desafio prático | 🎙️ Na entrevista, a IA pergunta sobre… |
|---|---|---|
| **Full Stack Engineer** | API REST com autenticação + tela que consome a API | arquitetura, segurança, escala |
| **AI Engineer** | pipeline RAG ou agente, com avaliação das respostas | chunking, alucinação, custo por token |
| **Data Engineer** | ETL que limpa um CSV sujo e carrega no Postgres | modelagem, idempotência, qualidade de dados |

Cada trilha tem seis aulas em dois módulos. Em `/painel`, o aluno acompanha o progresso por módulo, retoma a próxima aula disponível e acessa a etapa atual da avaliação. Com uma sessão ativa, a logo leva de volta ao painel. [Conteúdo das trilhas](content/) · [PR #60](https://github.com/ProgramadoresSemPatria/code-pioneers/pull/60)

A leitura é registrada em **Marcar como lida**, e a checagem de entendimento dá feedback em escala de 1 a 5. As aulas têm vídeo opcional com créditos e guia expansível. [ADR 0030](docs/adr/0030-video-de-apoio-nas-aulas.md)

### Pontuação

| Etapa | Pontos | Mínimo |
|---|:---:|:---:|
| 📝 Prova | 20 | 10 |
| 🛠️ Desafio prático | 30 | 15 |
| 🎙️ Entrevista com IA | **35** | 17,5 |
| 📈 Acompanhamento | 15 | 7,5 |
| **Total** | **100** | — |

> ✅ **≥ 70 Aprovado** · 🏅 **≥ 85 Distinção** · ❌ abaixo do mínimo em **qualquer** etapa reprova.

---

## 🏗️ Arquitetura técnica

### Visão geral

```mermaid
flowchart LR
    U((Aluno)):::user --> WEB
    R((Empresa /<br/>recrutador)):::user --> VERIFY

    subgraph WEB_APP["apps/web · Next.js :3000"]
        WEB[App do aluno]
        VERIFY["/verify/código<br/>verifica assinatura<br/>no navegador (WebCrypto)"]
    end

    subgraph API_APP["apps/api · NestJS :4000"]
        API[API REST<br/>JWT em cookie · Zod]
        JOBS[Processo de jobs<br/>BullMQ · mesmo código]
    end

    WEB -- REST --> API
    VERIFY -- payload + assinatura --> API
    API -- enfileira --> REDIS[(Redis)]
    REDIS --> JOBS
    API --> PG[(PostgreSQL<br/>Prisma)]
    JOBS --> PG
    JOBS -- saída validada por schema --> GEMINI[[Gemini API]]

    SHARED[/packages/shared<br/>schemas · tipos · assinatura/]
    WEB -.-> SHARED
    API -.-> SHARED

    classDef user fill:#6366f1,color:#fff,stroke:#4338ca
```

**Princípios:**

- **A IA só roda nos jobs** ([ADR 0004](docs/adr/0004-ia-somente-nos-jobs.md)). A API nunca espera o modelo responder: enfileira, e o job valida a resposta contra um schema antes de gravar.
- **Os jobs são um processo separado, mas no mesmo código da API** ([ADR 0001](docs/adr/0001-stack-e-estrutura.md)). Há menos código para manter, e a API continua responsiva.
- **Sessão stateless em cookie** ([ADR 0008](docs/adr/0008-sessao-stateless.md)). Não há sessão em servidor.
- **`AI_MODE=mock`** roda o fluxo inteiro sem chave de IA, com respostas de exemplo.

### Onde a IA entra

```mermaid
flowchart TB
    subgraph Produto
        Q[Geração de questões] --> P[Prova com seed HMAC]
        CE[Checagem de entendimento<br/>nível 1–5 + feedback]
        CR[Code review do desafio] --> INT[Entrevista sobre o código<br/>perguntas usam o review]
    end
    INT --> SIG{{Sinais de integridade<br/>fala × código}}
    SIG --> CERT[Indicador no certificado]
```

### Emissão e verificação do certificado

```mermaid
sequenceDiagram
    autonumber
    actor A as Aluno
    participant API as API
    participant DB as Postgres
    actor E as Empresa
    participant W as /verify (navegador)

    A->>API: finaliza a trilha
    API-->>A: APPROVED + link e código de liberação (só uma vez)
    A->>API: autenticado, abre o link e informa o código
    API->>API: confere hash, validade e tentativas
    API->>API: assina o payload com Ed25519 (chave privada só no servidor)
    API->>DB: grava certificado + assinatura (CERTIFIED)
    E->>W: abre /verify/código ou lê o QR do PDF
    W->>API: busca payload + assinatura
    W->>W: confere a assinatura e o hash das evidências (WebCrypto)
    W-->>E: mostra o estado do certificado e da assinatura
```

A emissão acontece na requisição de liberação. O token do link fica no fragmento da URL. Em `/verify/<código>`, a pessoa pode conferir a assinatura Ed25519 e a integridade das evidências com a chave pública publicada pelo emissor. Trechos da entrevista aparecem apenas com autorização do aluno. [Emissão e liberação](docs/adr/0010-liberacao-do-certificado-sem-email.md) · [Evidências assinadas](docs/adr/0028-hash-das-evidencias-e-aposentadoria-de-chave.md) · [Token no fragmento](docs/adr/0029-token-de-liberacao-no-fragmento.md)

### Modelo de dados (resumo)

```mermaid
erDiagram
    USER ||--o{ ENROLLMENT : "faz"
    TRAIL ||--o{ ENROLLMENT : "de"
    ENROLLMENT ||--o{ ASSESSMENT : "prova · desafio · entrevista"
    ENROLLMENT ||--o{ INTEGRITY_EVENT : "sinais"
    ENROLLMENT ||--o| CERTIFICATE : "emite"
    CERTIFICATE }o--|| SIGNING_KEY : "assinado com"
```

Detalhes completos em [`docs/architecture.md`](docs/architecture.md).

### Estrutura do repositório

```text
.
├── apps/
│   ├── web/          # Next.js (App Router) · aluno + /verify
│   └── api/          # NestJS · API REST + processo de jobs (BullMQ)
├── packages/
│   └── shared/       # schemas Zod, tipos, assinatura Ed25519
├── content/          # aulas, desafios, questões e guias dos vídeos
├── docs/
│   └── adr/          # decisões de arquitetura
├── CONTEXT.md        # domínio e regras de negócio
└── CLAUDE.md         # instruções para o agente
```

### Stack

| Camada | Tecnologia |
|---|---|
| 🖥️ Front | Next.js (App Router), TypeScript, Tailwind |
| ⚙️ API | NestJS, Prisma, PostgreSQL, Zod, JWT em cookie, argon2 |
| 📬 Jobs | Redis + BullMQ (mesmo código da API, processo separado) |
| 🤖 IA | Gemini Flash via `@google/genai` (free tier), com saída estruturada validada (ADR 0027) |
| 🔏 Certificado | liberação por link + código, Ed25519 (`node:crypto` + WebCrypto), pdf-lib, qrcode |
| 🧪 Testes | Vitest, Supertest, Playwright + axe |

---

## 🚀 Como rodar

Use Node 22.18 ou superior na série 22, pnpm 12.4.1 e Docker com Compose.

```bash
pnpm install --frozen-lockfile
cp .env.example .env            # preencha (nunca commite o .env)
pnpm keys:generate              # imprime a chave de assinatura → cole no .env
docker compose up -d            # postgres, redis
pnpm db:migrate && pnpm db:seed
pnpm dev                        # web :3000 · api :4000 · jobs
```

Abra [http://localhost:3000](http://localhost:3000). Com `AI_MODE=mock`, os jobs usam respostas de exemplo. Para chamar o Gemini, configure `GEMINI_API_KEY`, `AI_MODEL` e `AI_MODE=live`. O desafio prático usa um repositório público no GitHub. [Variáveis de ambiente](.env.example) · [ADR 0027](docs/adr/0027-gemini-como-provedor-de-ia.md)

### Testes

| Comando | O que roda |
|---|---|
| `pnpm lint` e `pnpm typecheck` | Lint e checagem de tipos no monorepo |
| `pnpm test` | Testes unitários. Os testes de fila usam Redis local |
| `pnpm test:e2e` | Integração da API com um banco local dedicado em `DATABASE_URL_TEST` e Redis |
| `pnpm e2e` | Playwright + axe em desktop, tablet e celular com API simulada |
| `pnpm e2e:stack` | Jornada completa e testes das três trilhas em desktop, tablet e celular, com web, API, jobs, Postgres e Redis. Usa IA em modo mock e GitHub simulado. [PR #59](https://github.com/ProgramadoresSemPatria/code-pioneers/pull/59) |
| `pnpm content:check` | Valida o conteúdo das três trilhas. Para a entrega, use `pnpm --filter api content:check --require-complete` |

Instale o Chromium para o Playwright com `pnpm --filter web exec playwright install chromium`. Para `pnpm e2e:stack`, suba o Postgres e o Redis locais com `docker compose up -d`. A suíte recria os dados no banco dedicado `code_pioneers_e2e`. [Configuração da suíte](apps/web/playwright.stack.config.ts)

<details>
<summary><b>Portas ocupadas? Problemas com o Node?</b></summary>

<br/>

```bash
POSTGRES_PORT=5435 docker compose up -d   # omita POSTGRES_PORT se a 5432 estiver livre
```

- `POSTGRES_PORT` e `REDIS_PORT` só mudam a porta publicada no host pelo `docker-compose.yml` (padrões `5432` e `6379`). Se mudar a do Postgres, ajuste a porta em `DATABASE_URL` no seu `.env`.
- Se mudar a porta publicada do Redis, ajuste `REDIS_URL`. Para os testes de integração, aponte `DATABASE_URL_TEST` para um banco separado do banco de desenvolvimento.

</details>

---

## 🌐 Deploy e finalização

| Serviço | Acesso |
|---|---|
| Web (Vercel) | [URL pública](https://code-pioneers.vercel.app/) |
| API (Railway) | [Endpoint de saúde da API](https://code-pioneers-production.up.railway.app/health). O web usa a API pelo proxy |
| Jobs (Railway) | Worker interno, com verificação via `system.ping` |

### Pendências para entrega

- [ ] Confirmar os checks do CI da `dev`, incluindo a suíte de jornada completa. [CI](https://github.com/ProgramadoresSemPatria/code-pioneers/actions/workflows/ci.yml?query=branch%3Adev)
- [ ] Revisar os 18 vídeos de apoio já integrados, conferir conteúdo, legendas e equivalência com o texto aula por aula, atualizar os guias e marcar a revisão no manifesto. Executar a validação estrita de conteúdo. [Curadoria](docs/p37-curadoria-videos.md) · [ADR 0030](docs/adr/0030-video-de-apoio-nas-aulas.md)
- [ ] Confirmar a URL pública do web e validar a jornada no ambiente publicado, incluindo o cabeçalho `Referrer-Policy` da tela de liberação. [Guia de deploy](docs/deploy.md) · [Issue #44](https://github.com/ProgramadoresSemPatria/code-pioneers/issues/44)

Acompanhe as [PRs abertas para a dev](https://github.com/ProgramadoresSemPatria/code-pioneers/pulls?q=is%3Apr+is%3Aopen+base%3Adev).

### Roteiro da demo

1. Crie uma conta, escolha uma trilha, conclua uma aula e confira a atualização do progresso em `/painel`.
2. Complete as aulas, faça a prova, envie o repositório do desafio e responda à entrevista sobre o código.
3. Em `/resultado`, confira as notas e, se aprovado, use o link e o código para liberar o certificado.
4. Abra o QR do PDF em uma janela sem sessão e confira a assinatura e as evidências em `/verify/<código>`.

---

## 🧱 Decisões (ADRs)

| ADR | Decisão |
|:---:|---|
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
| [0011](docs/adr/0011-testes-do-shared-em-pasta-propria.md) | pasta própria para os testes |
| [0012](docs/adr/0012-shared-em-ts-cru-no-runtime.md) | TypeScript compartilhado sem build extra |
| [0013](docs/adr/0013-score-lanca-erro-em-entrada-invalida.md) | validação da faixa das notas |
| [0014](docs/adr/0014-exclusao-de-usuario-com-certificado.md) | anonimização de usuário com certificado existente |
| [0020](docs/adr/0020-api-so-pelo-proxy-do-web.md) | acesso à API de produção pelo proxy do web |
| [0023](docs/adr/0023-arquivamento-de-aula-e-modulo.md) | o seed arquiva aula e módulo removidos em vez de apagar |
| [0026](docs/adr/0026-migrations-e-seed-no-pre-deploy.md) | migrations e seed no pré-deploy da API |
| [0027](docs/adr/0027-gemini-como-provedor-de-ia.md) | Gemini como provedor dos jobs de IA |
| [0028](docs/adr/0028-hash-das-evidencias-e-aposentadoria-de-chave.md) | hash das evidências assinado e aposentadoria de chaves |
| [0029](docs/adr/0029-token-de-liberacao-no-fragmento.md) | token de liberação no fragmento do link |
| [0030](docs/adr/0030-video-de-apoio-nas-aulas.md) | vídeos opcionais e revisão cruzada |

## 🤖 Como usamos IA

| No produto | No desenvolvimento |
|---|---|
| Checagem de entendimento | Design e plano |
| Code review do desafio | Agentes de código |
| Entrevista sobre o código | Testes |
| Geração de questões | Revisão de PR |

Detalhes em [`docs/ai-usage.md`](docs/ai-usage.md).

## 📚 Mais documentação

| Arquivo | Para quem | Conteúdo |
|---|---|---|
| `README.md` | pessoas (recrutadores, devs) | problema, solução, stack, decisões, como rodar |
| [`CONTEXT.md`](CONTEXT.md) | o time e o agente | domínio, regras de negócio, glossário, entidades |
| [`CLAUDE.md`](CLAUDE.md) | o agente (Claude Code) | comandos, convenções, estrutura, o que não mexer |
| [`docs/adr/`](docs/adr/) | quem vier depois | contexto → decisão → alternativas → consequências |
| [`.env.example`](.env.example) | quem clona o repositório | variáveis necessárias |
| [`architecture`](docs/architecture.md) · [`team`](docs/team.md) · [`backlog`](docs/backlog.md) · [`product`](docs/product.md) · [`ai-usage`](docs/ai-usage.md) | o time | arquitetura detalhada, divisão do trabalho, backlog, produto, uso de IA |

---

## 👥 Time

<table>
  <tr>
    <td align="center"><b>Danilo Brito</b></td>
    <td align="center"><b>Matheus Silva</b></td>
    <td align="center"><b>Nycolas Alberto</b></td>
  </tr>
</table>

<div align="center">
<sub>Feito para o Hackathon Borderless · 2026</sub>
</div>
