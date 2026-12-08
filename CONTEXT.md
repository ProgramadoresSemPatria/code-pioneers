# CONTEXT — Code Pioneers

Contexto rápido para qualquer pessoa ou agente que entrar no projeto. Leia antes de mexer no código.

## O que é
Plataforma de certificação técnica feita para um hackathon (demo em 2026-12-13), com **as 3 trilhas completas** e um time de 3 pessoas dividido **por feature**: A Danilo (Fundação, Certificado e Verificação), B Matheus (Conta, Aprendizagem, IA), C Nycolas (Avaliação, Resultado). Ver `docs/team.md`. O aluno escolhe **uma** trilha (Full Stack Engineer, AI Engineer ou Data Engineer), estuda, faz a prova, entrega um projeto, defende o próprio código numa entrevista com IA e recebe um certificado assinado que qualquer pessoa verifica em `/verify/:code`.

**Tese do produto:** "um certificado que se defende sozinho". Cada etapa confere a anterior, e quem copiou o código não consegue explicar as decisões na entrevista.

## Onde está cada coisa
| Documento | Para quê |
|---|---|
| `docs/product.md` | problema, trilhas, jornada, pontuação, escopo |
| `docs/architecture.md` | camadas, sessão, modelo de dados, **invariantes**, componentes, pastas, fluxos |
| `docs/decisions/NNNN-*.md` | ADRs. Decisão nova ou regra que muda = ADR nova |
| `docs/team.md` | **features por pessoa, dono de cada arquivo**, regras anti-conflito e git |
| `docs/backlog.md` | itens P01–P36, dono e status |
| `docs/ai-usage.md` | IA no produto e no desenvolvimento |
| `docs/superpowers/specs/` | brief original + design detalhado (o design **prevalece**) |
| `docs/superpowers/plans/2026-12-07-certificacao-mvp.md` | plano TDD: tarefa Tn = item Pnn do backlog |
| `docs/deploy.md` | URLs e variáveis de produção (sem segredos); criado em P02 |

## Glossário
| Termo | Significado |
|---|---|
| Trilha (`Trail`) | um dos 3 perfis certificados. Slugs: `full-stack-engineer`, `ai-engineer`, `data-engineer` |
| Matrícula (`Enrollment`) | o vínculo aluno ↔ trilha. Só uma ativa (`IN_PROGRESS`, `ASSESSING`, `CERTIFIED`) por aluno |
| Módulo / Aula | conteúdo da trilha. "Fundamentos" já vem liberado; "Nível 1" é travado |
| Checagem de entendimento | o aluno explica a aula com as próprias palavras e a IA dá nível 1–5 + feedback |
| Avaliação (`Assessment`) | `EXAM` (prova), `PRACTICAL` (desafio), `INTERVIEW` (entrevista). Uma de cada por matrícula |
| Variante | a prova de cada aluno: 10 de 20 questões + ordem das alternativas, derivadas da seed `HMAC(VARIANT_SECRET, assessmentId)` |
| Política de nota | pesos, mínimos e limiares fixos em `@cp/shared/score` |
| Transição | mudança de status permitida por `@cp/shared/transitions` (`assertTransition`) |
| Sinal de integridade | `paste`, `tab_blur`, `fast_typing`, `inconsistency` (e `similarity`, depois). É sinal, **nunca** reprovação |
| Código público | `TLFS26-XXXX-XXXX-XXXX`: prefixo `TL` + sigla da trilha + ano; corpo Crockford com dígito verificador |
| Payload assinado | o JSON canônico do certificado, assinado com Ed25519 |

## Regras que não podem quebrar
1. **Uma trilha por aluno**: garantida pelo índice parcial `one_active_enrollment` no Postgres. A API transforma a violação em 409.
2. **Nota:** prova 20 (mín. 10) · prático 30 (mín. 15) · entrevista 35 (mín. 17,5) · acompanhamento 15 (mín. 7,5). ≥ 70 Aprovado, ≥ 85 Distinção. Abaixo do mínimo em qualquer etapa = reprovado.
3. **A API nunca chama a IA.** Ela grava o estado e enfileira um job no BullMQ; o processo `jobs` (mesmo código da API) processa; o front faz polling.
4. **Toda saída da IA é validada por schema Zod.** O conteúdo do aluno vai ao prompt delimitado como dado (`<student_submission>`), nunca como instrução.
5. **O gabarito nunca vai ao cliente.** Uma avaliação de outro aluno responde 404.
6. **O certificado é verificável sem confiar no site:** JSON canônico + Ed25519 + chave pública em `/.well-known/cert-keys.json`. A página `/verify` também verifica a assinatura no navegador.
7. **`/verify` nunca expõe e-mail nem IDs internos.** Trechos da entrevista só aparecem com o consentimento do aluno (`shareEvidence`).
8. **Status só muda via `assertTransition`** (`@cp/shared/transitions`).
9. **O código do candidato nunca é executado** por nenhum serviço nosso, só lido.

Lista completa: `docs/architecture.md` §Invariantes.

## Pacotes e responsabilidades
| Peça | Responsável por | Dono por feature |
|---|---|---|
| `packages/shared` | regras **puras** e contratos: nota, código público, JSON canônico/payload, variante, integridade, transições, regras de conteúdo, schemas Zod (DTOs, IA, filas) | A, B ou C conforme o arquivo (`docs/team.md`) |
| `apps/api` | NestJS + Prisma: HTTP, banco (`prisma/`), conteúdo (`src/content`), assinatura e PDF (`src/certificates`) e **jobs** (`src/jobs`: IA, emissão). Uma imagem, 2 processos: `api` e `jobs` | por pasta de feature |
| `apps/web` | Next.js: todas as telas e a página pública `/verify`. **Não calcula nota** | por pasta de rota |
| `content/<trilha>/` | aulas e questões (reservado) + desafio, rubrica e amostras (públicos via API) | FS = C, AI = B, DE = A |

Agentes: `backend-engineer` nos arquivos de servidor e `frontend-engineer` nos de tela, cada pessoa só nos arquivos de que é dona. O security-auditor audita cada PR (não corrige). O reviewer fecha cada etapa e corrige só quebras de integração.

## Convenções
- TypeScript strict. Entrada validada com Zod (schemas em `@cp/shared`). Erros no formato `{ error: { code, message } }`.
- Commits em Conventional Commits (`feat(api): …`), em português.
- Um branch por dia de trabalho e um PR. **Nunca** push em `main`.
- Testes: Vitest (unitário), Supertest (API contra o Postgres de teste), Playwright em 1440/768/390 + axe.
- Prompts em `apps/api/src/jobs/ai/prompts/<tarefa>.v1.md`. Mudou o prompt, sobe a versão (`v2`): o `rubricVersion` fica gravado em cada avaliação.
- IA: `AI_MODEL` (padrão `claude-opus-5-5`). `AI_MODE=mock` usa fixtures, para testes, E2E e o plano B da demo.
- Textos da interface em pt-BR.

## Segredos
Ficam só em `.env` (local, fora do git) e nos painéis dos provedores. **Agentes não leem nem escrevem `.env`.** O `.env.example` lista as chaves, sem valores reais. A chave privada de assinatura é gerada com `pnpm keys:generate`, que só imprime no terminal, e o humano cola no `.env`/painel.

## Estado atual
- 2026-12-07: design, plano e docs (produto, arquitetura, ADRs 0001–0008, backlog) prontos; o código ainda não começou. Três trilhas completas no MVP (ADR 0009). Próximo item: P01 / T1 (A).
