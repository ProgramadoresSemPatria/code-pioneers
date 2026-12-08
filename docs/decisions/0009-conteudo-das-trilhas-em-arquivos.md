# 0009 — Três trilhas completas, com conteúdo em arquivos versionados

- **Status:** aceita · 2026-12-07 (substitui o "só Full Stack completa" do design inicial)
- **Contexto:** as três trilhas entram no MVP, com conteúdo que ensine de verdade. São 3 pessoas escrevendo em paralelo sem conflito de merge, e a IA precisa de um "gabarito" para avaliar as explicações dos alunos.
- **Decisão:**
  - **Uma pasta por trilha:** `content/<slug>/`.
    - Reservado (nunca servido cru): `trail.json` (módulos e aulas), `aulas/*.md` e `questoes.json` (o gabarito).
    - Público, servido pela API: `desafio.md`, `rubrica.md` e `amostras/`.
  - Lido pelo `ContentService` (`apps/api/src/content`), carregado no banco pelo seed (upsert por chaves estáveis) e validado por `pnpm content:check`.
  - **Toda aula tem as seções** Objetivo · Explicação · Exemplo · Armadilhas comuns · Explique com suas palavras · Resumo para a IA. O "Resumo para a IA" é o que a checagem de entendimento usa como referência.
  - **Cada trilha tem um dono:** Full Stack = C, AI Engineer = B, Data Engineer = A. Outra pessoa faz a revisão cruzada.
  - **20 questões por trilha** (8 fáceis, 8 médias, 4 difíceis; 10 por módulo), geradas por IA e revisadas uma a uma pelo dono.

## Módulos e aulas

| Trilha | Fundamentos (liberado) | Nível 1 (libera com as aulas concluídas e média ≥ 3) |
|---|---|---|
| **Full Stack Engineer** | 1. HTTP e REST na prática · 2. Autenticação e sessões · 3. Banco relacional e modelagem | 1. Segurança web essencial (OWASP) · 2. Testes e qualidade · 3. Escala: índices, cache e filas |
| **AI Engineer** | 1. LLMs: tokens, contexto e custo · 2. Prompting e saída estruturada · 3. Embeddings e busca vetorial | 1. RAG: chunking e recuperação · 2. Avaliação e alucinação · 3. Agentes, ferramentas e guardrails |
| **Data Engineer** | 1. Modelagem relacional e dimensional · 2. SQL analítico · 3. Qualidade de dados | 1. ETL/ELT e idempotência · 2. Cargas incrementais e orquestração · 3. Observabilidade e contratos de dados |

## Desafios práticos

| Trilha | Desafio | Foco da entrevista |
|---|---|---|
| Full Stack | API REST com autenticação + tela que consome a API | arquitetura, segurança, escala |
| AI Engineer | pipeline RAG ou agente, com avaliação das respostas | chunking, alucinação, custo por token |
| Data Engineer | ETL que limpa um CSV sujo (em `samples/`) e carrega no Postgres | modelagem, idempotência, qualidade de dados |

Os 5 critérios da nota prática são os mesmos em todas as trilhas (`architecture`, `security`, `codeQuality`, `tests`, `readme`). A `rubrica.md` de cada trilha define o que cada critério significa ali. Por exemplo, `security` é prompt injection e vazamento de dados em AI Engineer, e PII e credenciais em Data Engineer.

- **Consequências:** mais trabalho de conteúdo, dividido sem conflito. A qualidade é garantida por teste (seções obrigatórias) e pela revisão cruzada humana.
