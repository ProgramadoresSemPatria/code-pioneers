<div align="center">

# 🛡️ Code Pioneers

### Certificação técnica em que o certificado se defende sozinho.

![Status](https://img.shields.io/badge/status-em%20desenvolvimento-f59e0b?style=for-the-badge)
![MVP](https://img.shields.io/badge/demo-13%2F12%2F2026-6366f1?style=for-the-badge)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)
![Node](https://img.shields.io/badge/Node-22-339933?style=flat-square&logo=nodedotjs&logoColor=white)

[**Problema**](#-problema) · [**Como funciona**](#-como-funciona) · [**Arquitetura**](#%EF%B8%8F-arquitetura-técnica) · [**Como rodar**](#-como-rodar) · [**Decisões**](#-decisões-adrs) · [**Verificar certificado**](#-verificação-do-certificado)

</div>

---

> **Deploy:** link publicado na entrega · **Verificar um certificado:** `/verify/<código>`

## 🎯 Problema

Uma prova sozinha prova pouco: dá para colar ou pedir a resposta a uma IA. A empresa que recebe um certificado não sabe se pode confiar nele, nem o que a pessoa realmente sabe.

## 💡 Solução

**Cada etapa confere a anterior.** O aluno estuda, faz uma prova com variante única, entrega um projeto no GitHub e **defende o próprio código numa entrevista com IA**. Quem copiou não consegue explicar as decisões.

No fim, recebe um **certificado assinado digitalmente**, que qualquer empresa verifica, mesmo sem confiar no nosso site.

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
    SIG -. sinal, não punição .-> NOTA[Nota final]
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
    A->>API: logado, abre o link e digita o código
    API->>API: confere hash, validade e tentativas
    API->>API: assina o payload com Ed25519 (chave privada só no servidor)
    API->>DB: grava certificado + assinatura (CERTIFIED)
    E->>W: abre /verify/código ou lê o QR do PDF
    W->>API: busca payload + assinatura
    W->>W: confere a assinatura com a chave pública (WebCrypto)
    W-->>E: ✅ válido / ❌ revogado, com nota e evidências
```

> A assinatura acontece no request da liberação, sem fila nem e-mail ([ADR 0010](docs/adr/0010-liberacao-do-certificado-sem-email.md)). A verificação acontece **no navegador de quem confere** ([ADR 0006](docs/adr/0006-certificado-assinado-ed25519.md)). A empresa não precisa confiar no nosso servidor, só na chave pública.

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
├── docs/
│   ├── adr/          # decisões de arquitetura
│   └── screenshots/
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

**Pré-requisitos:** Node 22 · pnpm 9 · Docker

```bash
pnpm install
cp .env.example .env            # preencha (nunca commite o .env)
pnpm keys:generate              # imprime a chave de assinatura → cole no .env
docker compose up -d            # postgres, redis
pnpm db:migrate && pnpm db:seed
pnpm dev                        # web :3000 · api :4000 · jobs
```

> 💡 **Sem chave de IA?** Deixe `AI_MODE=mock`: o fluxo inteiro roda com respostas de exemplo. Para o modo live (de graça), gere uma chave no Google AI Studio e preencha `GEMINI_API_KEY`, `AI_MODEL` e `AI_MODE=live`.

### Testes

| Comando | O que roda |
|---|---|
| `pnpm test` | unitários (a fila precisa do Redis em `localhost:6379`) |
| `pnpm test:e2e` | testes da API |
| `pnpm e2e` | Playwright + axe (navegador e acessibilidade) |

<details>
<summary><b>Portas ocupadas? Problemas com o Node?</b></summary>

<br/>

```bash
POSTGRES_PORT=5435 docker compose up -d   # omita POSTGRES_PORT se a 5432 estiver livre
```

- `POSTGRES_PORT` e `REDIS_PORT` só mudam a porta publicada no host pelo `docker-compose.yml` (padrões `5432` e `6379`). Se mudar a do Postgres, ajuste a porta em `DATABASE_URL` no seu `.env`.
- Os testes **não dependem do `.env`**: usam `REDIS_URL` se existir e, senão, `redis://localhost:6379`.
- Node 22 (`.nvmrc`). O Prisma avisa em versões fora de 20.19+ / 22.12+ / 24+.

</details>

---

## 📸 Screenshots

<table>
  <tr>
    <td align="center"><b>Escolha da trilha</b><br/><img src="docs/screenshots/trilhas.png" width="400"/></td>
    <td align="center"><b>Aula com checagem de entendimento</b><br/><img src="docs/screenshots/aula.png" width="400"/></td>
  </tr>
  <tr>
    <td align="center"><b>Entrevista sobre o código</b><br/><img src="docs/screenshots/entrevista.png" width="400"/></td>
    <td align="center"><b>Certificado (PDF)</b><br/><img src="docs/screenshots/certificado.png" width="400"/></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><b>Verificação pública</b><br/><img src="docs/screenshots/verify.png" width="600"/></td>
  </tr>
</table>

## 🌐 Deploy

| Serviço | URL |
|---|---|
| Web | _a publicar_ |
| API | https://code-pioneers-production.up.railway.app |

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
| [0012](docs/adr/0012-shared-em-ts-cru-no-runtime.md) | zero build extra e nenhuma dependencia nova | 
| [0013](docs/adr/0013-score-lanca-erro-em-entrada-invalida.md) | proteção sob notas fora da faixa | 
| [0014](docs/adr/0014-exclusao-de-usuario-com-certificado.md) | restrição de delete de usuário com certificado existente, apenas anonimizar | 
| [0023](docs/adr/0023-arquivamento-de-aula-e-modulo.md) | o seed arquiva aula e módulo removidos em vez de apagar |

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
