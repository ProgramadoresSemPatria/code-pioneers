# P37: curadoria dos vídeos de apoio

Candidatos a vídeo de apoio para as 18 aulas (ADR 0030). Todos estão em pt-BR, permitem embed e têm só a legenda automática em pt. Nenhum tem legenda manual.

A escolha usou o título, o canal, a descrição e a duração. **Ninguém assistiu aos vídeos ainda.** A coluna "Risco" diz o que a revisão cruzada precisa conferir.

Avaliação: **bom** = cobre o núcleo da aula; **parcial** = cobre só parte; **fraco** = tangencia o tema; **sem vídeo** = não achei vídeo adequado em pt-BR.

## AI Engineer

| Aula | Vídeo | Canal | Duração | Avaliação | Risco / o que conferir |
|---|---|---|---|---|---|
| fund-1 · LLMs: tokens, contexto e custo | [Tokens: A Base da Linguagem para a IA](https://www.youtube.com/watch?v=JfJJIrOhWwQ) | Curso em Vídeo | 18:38 | parcial | Explica tokens; pode não chegar a custo por token e corte de histórico. |
| fund-2 · Prompting e saída estruturada | [Como obter saídas estruturadas de uma LLM (JSON, yaml, xml, etc.)](https://www.youtube.com/watch?v=y5CPTx9Bv7o) | DataWay | 23:59 | bom | Longo. Conferir se valida com schema e se não sugere "pedir JSON por favor" como suficiente. Alternativa: [Design de Prompt](https://www.youtube.com/watch?v=ATp4Q4UD-c8) (Curso em Vídeo, 14:57). |
| fund-3 · Embeddings e busca vetorial | [Embeddings e Vector Search para IA Generativa](https://www.youtube.com/watch?v=ygRurMXa5uw) | Samuel Matioli \| DataStax Developers | 12:24 | bom | De 2023 e de um fornecedor (DataStax): conferir se não vira propaganda do produto. |
| n1-1 · RAG: chunking e recuperação | [RAG (Retrieval-Augmented Generation) // Dicionário do Programador](https://www.youtube.com/watch?v=CuPKOGdA46Q) | Código Fonte TV | 15:20 | parcial | Visão geral de RAG; pode não tratar de chunking com sobreposição nem de citar a fonte. |
| n1-2 · Avaliação e alucinação | [Qual Modelo de Avaliação Você Deve Usar?](https://www.youtube.com/watch?v=vN7oCcUosRI) | Arize AI | 4:51 | fraco | Curto, sobre LLM como juiz, de um fornecedor. Não cobre conjunto de avaliação nem métricas de acerto. Talvez seja melhor não usar. |
| n1-3 · Agentes, ferramentas e guardrails | [Agentes de IA (O que são e como trabalhar com eles) // Dicionário do Programador](https://www.youtube.com/watch?v=wxD8MaD0xXk) | Código Fonte TV | 18:39 | fraco | Pelo título e pela descrição, fala de usar agentes no dia a dia do dev, não de construir um com limite de passos e guardrails. |

## Data Engineer

| Aula | Vídeo | Canal | Duração | Avaliação | Risco / o que conferir |
|---|---|---|---|---|---|
| fund-1 · Modelagem relacional e dimensional | [Introdução à Modelagem Dimensional de Dados](https://www.youtube.com/watch?v=6VaX68aAztg) | Inovação com dados em nuvem | 16:21 | bom | Conferir se fala de granularidade e de chave substituta. |
| fund-2 · SQL analítico | [SQL - ROW_NUMBER e Window Functions (Curso Introdução ao SQL Pt.8)](https://www.youtube.com/watch?v=uxR7xyHMR0A) | Aprendiz Moderno | 30:51 | parcial | Longo; conferir o banco usado (a aula é PostgreSQL) e se mostra LAG e soma acumulada. |
| fund-3 · Qualidade de dados | [Qualidade de dados: as 6 dimensões e como medir cada uma](https://www.youtube.com/watch?v=Hi1teVxOmjY) | 4MDG \| Saneamento de Cadastro e MDM | 9:24 | parcial | Visão de dimensões (completude, unicidade…); não mostra checagens em SQL nem a decisão bloquear/avisar. |
| n1-1 · ETL/ELT e idempotência | [Idempotência explicada: o conceito que todo dev precisa dominar](https://www.youtube.com/watch?v=gR3Tsu2NTnw) | Bits Conceituais | 6:15 | parcial | Conceito geral de idempotência, não específico de carga com staging e `ON CONFLICT`. Alternativa: [O que é Idempotência?](https://www.youtube.com/watch?v=fmDnuhSGpZU) (AdonisJS Brasil, 12:00). |
| n1-2 · Cargas incrementais e orquestração | sem vídeo | — | — | sem vídeo | O único em pt-BR ([Dado Humanizado, Aula 6](https://www.youtube.com/watch?v=yKzDx3v6EeQ)) tem 1h45. Os bons sobre watermark e backfill estão em inglês. |
| n1-3 · Observabilidade e contratos de dados | sem vídeo | — | — | sem vídeo | Nada em pt-BR; os bons sobre data contracts estão em inglês (ex.: podcast da Thoughtworks). |

## Full Stack Engineer

| Aula | Vídeo | Canal | Duração | Avaliação | Risco / o que conferir |
|---|---|---|---|---|---|
| fund-1 · HTTP e REST na prática | [REST // Dicionário do Programador](https://www.youtube.com/watch?v=S7MduKwvVGk) | Código Fonte TV | 8:10 | bom | De 2019; conferir códigos de status e formato de erro. Alternativa: [HTTP // Dicionário do Programador](https://www.youtube.com/watch?v=hwttZtWkXTk) (10:15). |
| fund-2 · Autenticação e sessões | [JWT (JSON Web Token - Autenticação e Segurança) // Dicionário do Programador](https://www.youtube.com/watch?v=Gyq-yeot8qM) | Código Fonte TV | 10:07 | parcial | Só JWT; a aula também cobre hash de senha e sessão no servidor. Conferir se não recomenda guardar JWT em `localStorage` sem ressalva. |
| fund-3 · Banco relacional e modelagem | [Relacionamentos One-to-one, One-to-many e Many-to-many (Curso de SQL com MySQL, Aula 2)](https://www.youtube.com/watch?v=4v-SzrpC738) | Otávio Miranda | 23:40 | bom | Usa MySQL; conferir se a sintaxe mostrada não contradiz o texto. Não deve cobrir transações. |
| n1-1 · Segurança web essencial (OWASP) | [SQL Injection (Do Ataque a Prevenção) // Dicionário do Programador](https://www.youtube.com/watch?v=jN8QGOxdhvM) | Código Fonte TV | 16:27 | parcial | Só injeção; a aula também cobre controle de acesso e XSS. Alternativa: [XSS Attack // Dicionário do Programador](https://www.youtube.com/watch?v=2LYPyUk-L0k) (9:27). |
| n1-2 · Testes e qualidade | [Testes Unitários, Integração e E2E: Você realmente sabe a diferença?](https://www.youtube.com/watch?v=5HBS5M97wXo) | Full Cycle | 14:01 | bom | Conferir o que diz sobre dublês (mock/stub). |
| n1-3 · Escala: índices, cache e filas | [Índices em Banco de Dados - O Segredo da Velocidade nas Consultas](https://www.youtube.com/watch?v=ix6O6cU7UrI) | iLucianoDev | 8:10 | parcial | Só índices; a aula também cobre `EXPLAIN`, cache e fila. Alternativa: [Cache // Dicionário do Programador](https://www.youtube.com/watch?v=I8iGQjKGjDA) (11:31). |

## Decisão (Danilo, 2026-12-13)

- As 14 escolhas acima foram aprovadas como estão e ligadas às aulas com `reviewed: false`.
- ~~As 4 aulas sem vídeo adequado ficam sem vídeo por enquanto.~~ Revisto no mesmo dia: o Danilo pediu vídeos em inglês para as 4 aulas sem vídeo em pt-BR:

| Aula | Vídeo | Canal | Duração | Legenda | Risco / o que conferir |
|---|---|---|---|---|---|
| AI n1-2 · Avaliação e alucinação | [Introduction to LLM evaluations in 10 key ideas](https://www.youtube.com/watch?v=K8LLVi5Xrh8) | Evidently AI | 11:42 | manual (en) | Fornecedor de ferramenta de avaliação; conferir se trata de casos sem resposta. |
| AI n1-3 · Agentes, ferramentas e guardrails | [What are AI Agents?](https://www.youtube.com/watch?v=F8NKVhkZZWI) | IBM Technology | 12:28 | manual (en) | Arquitetura de agentes (ReAct); guardrails e limites vêm só do texto. |
| Data n1-2 · Cargas incrementais e orquestração | [Handling Late Arriving Data (The Watermark Problem)](https://www.youtube.com/watch?v=Krc_qeMNJgA) | Manjinder Brar | 18:38 | automática (en) | Focado em streaming; conferir a parte de lote (14:35). |
| Data n1-3 · Observabilidade e contratos de dados | [Data Observability Explained](https://www.youtube.com/watch?v=HDNPI0vegwI) | Software Engineering With Scott Moore | 17:12 | manual (en) | Convidado de fornecedor (IBM); não trata de contratos de dados. |

## Resumo

- 16 aulas com candidato: 6 bons, 8 parciais, 2 fracos (AI n1-2 e n1-3).
- 2 aulas sem vídeo adequado em pt-BR: Data n1-2 e n1-3 (depois cobertas com vídeos em inglês, junto com AI n1-2 e n1-3).
- Nenhum vídeo tem legenda manual em pt; todos têm a automática.
