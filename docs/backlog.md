# Backlog

IDs estáveis (`Pnn`). O detalhe de cada item, com interfaces e testes, está em `superpowers/plans/2026-12-07-certificacao-mvp.md` (coluna *Tarefa*). Features (F0–F8), donos e regras de merge em `team.md` (A = Danilo, B = Matheus, C = Nycolas). Atualize o status no PR que fecha o item.

## MVP (demo, 6 dias): as 3 trilhas completas

Ordem = prioridade (caminho crítico primeiro). Duas colunas de dependência:
- **Para começar:** o que precisa estar mergeado antes de abrir a branch.
- **Para integrar:** o que precisa existir para a task funcionar de verdade, fora dos testes. Até lá, ela trabalha com os contratos e stubs da P01B, as factories (`apps/api/test/factories.ts`), o `AiService` em modo mock e o `page.route` no front.

| # | ID | Item | Tarefa | Dono | Para começar | Para integrar | Status |
|---|---|---|---|---|---|---|---|
| 1 | P01 | Monorepo, docker-compose, esqueletos | T1 | A | nada | nada | a fazer |
| 2 | P01B | Contratos e esqueletos compartilhados | T1B | A | P01 | nada | a fazer |
| 3 | P07 | Schema, índice parcial, histórico, seed das 3 trilhas | T7 | A | P01B | P25–P27 (seed com o conteúdo real) | a fazer |
| 4 | P03 | Política de nota fixa (`score.ts`) | T3 | C | P01 | nada | a fazer |
| 5 | P04 | Código público com verificador | T4 | A | P01 | nada | a fazer |
| 6 | P06 | Variante por HMAC (T6a), integridade (T6b) | T6 | C (T6a) · B (T6b) | P01B | nada | a fazer |
| 7 | P05 | Payload canônico e assinatura Ed25519 | T5 | A | P03, P04 (tipos do payload) | nada | a fazer |
| 8 | P08 | Autenticação | T8 | B | P07 | nada | feito (API) |
| 8b | P08b | Recuperação de senha por código: cadastro devolve o código, `recover` (o código gira), regenerar logado, admin gera código, `sessionVersion` (ADR 0015) | — | B | P08 | web: telas de código e `/conta` (frontend) | API feita; web a fazer |
| 9 | P19 | Web: base visual (T19a) e autenticação (T19b) | T19 | A (T19a) · B (T19b) | T19a: P01B · T19b: T19a | T19b: P08 | a fazer |
| 10 | P02 | Deploy do esqueleto | T2 | A | P07, T19a | nada | a fazer |
| 11 | P09 | Trilhas, matrícula única, desbloqueio (+ download de amostras; "Foco da entrevista" fora da rubrica pública, ADR 0016) | T9 | B | P08 | nada | feito (API) |
| 12 | P10 | Filas, AiService live, geração de questões | T10 | B | P01B (interface do mock) | nada | a fazer |
| 13 | P11 | Progresso e checagem de entendimento (+ `GET /lessons/:id`) | T11 | B | P09 | P10 (IA live) | feito (API) |
| 14 | P12 | Prova com variante | T12 | C | P03, P06 (T6a), P08 | P11 (aulas concluídas de verdade), questões revisadas (P25–P27) | a fazer |
| 15 | P13 | Desafio prático (rubrica por trilha) | T13 | C | P03, P08 | P10 (IA live), `desafio.md` + `rubrica.md` (P25–P27) | a fazer |
| 16 | P15 | Sinais de integridade | T15 | B | P06 (T6b), P08 | nada | a fazer |
| 17 | P17 | Liberação (link + código) e emissão do certificado | T17 | A | P04, P05, P15 (`integrityLevelFor`) | P16 (quem chama `createRelease`) | a fazer |
| 18 | P14 | Entrevista sobre o código | T14 | C | P13 (exige o prático `COMPLETED`) | P10 (IA live) | a fazer |
| 19 | P18 | Verificação pública, chaves, revogação | T18 | A | P17 | nada | a fazer |
| 20 | P16 | Finalização e nota final | T16 | C | P03, P15 | P12, P13, P14 (as 3 etapas), P11 (acompanhamento), P17 (`createRelease`) | a fazer |
| 21 | P20 | Web: trilhas, painel, aulas, integridade | T20 | B | T19a | P09, P11, P15 | feito (web; `GET /lessons/:id` pendente na P11) |
| 22 | P21 | Web: prova, prático, entrevista | T21 | C | T19a, P20 (`useIntegrityCapture`) | P12, P13, P14 | a fazer |
| 23 | P22 | Web: resultado (T22a) e `/verify` + liberação (T22b) | T22 | C (T22a) · A (T22b) | T19a; T22b também P05 (verificação no navegador) | T22a: P16 · T22b: P17, P18 | a fazer |
| 24 | P25 | Conteúdo Full Stack Engineer (aulas, desafio, questões) | T25 | C | P01B (formato do `content/`) | P10 (`gen:questions`) + revisão humana | a fazer |
| 25 | P26 | Conteúdo AI Engineer | T26 | B | P01B | P10 + revisão humana | a fazer |
| 26 | P27 | Conteúdo Data Engineer | T27 | A | P01B | P10 + revisão humana | a fazer |
| 27 | P23 | E2E: jornada completa + smoke das 3 trilhas | T23 | A | P08–P22 todas mergeadas | P25–P27 (smoke das trilhas) | a fazer |
| 28 | P24 | Deploy final, segurança, docs | T24 | A + todos | P23, P25–P27 completas (`content:check --require-complete`) | nada | a fazer |

**P20b (ADR 0018):** CSP com nonce no `proxy.ts` e `sandbox` no iframe do player (feito). **P20c (feito):** HSTS (sem `preload`), `X-Content-Type-Options`, `Referrer-Policy` e `Permissions-Policy` via `headers()` no `next.config.ts`; aviso de captura de integridade (adendo da ADR 0017); `api()` lança `INVALID_RESPONSE` em 2xx não JSON; `API_URL` validada como URL absoluta; pista estática no botão ocupado com movimento reduzido.

**P24, item (relatório de CSP):** criar na API um endpoint de relatório de CSP (`report-uri`/`report-to`) que aceite `application/csp-report` e `application/reports+json` apesar do middleware `jsonOnly`, com rate limit e destino em log/observabilidade (sem dados pessoais); depois ligar `report-to` (e o header `Reporting-Endpoints`) na CSP do web (ADR 0018).

**Follow-ups de segurança da P08 (ADR 0015):** M2 (API sem ingresso público ou header secreto do proxy), M3 (backoff progressivo de login por conta, com migration), B2 (logout derruba todas as sessões), B4 (lista de senhas comuns), B5 (auditoria persistente, aviso ao aluno e MFA do admin), B6 (`JwtGuard` global via `APP_GUARD` + `@Public`).

**Caminho crítico** (atraso em qualquer elo atrasa a demo):
- Avaliação: P01 → P01B → P07 → P08 → P13 → P14 → P16 → P22 (T22a) → P23 → P24.
- Certificado: P04 + P05 → P17 → P18 → P22 (T22b) → P23.
- Aprendizagem: P08 → P09 → P11 → P20 → P23.

**Paralelas desde o D1 (só precisam da P01/P01B):** P03, P04, P05, P06, P10, T19a e o esboço de P25–P27.

**Pontos de encontro entre pessoas:**
- P16 (C) chama `createRelease` da P17 (A). A assinatura já vem como stub na P01B.
- P12 e P13 (C) usam o `AiService`. A P10 (B) troca o mock pelo live sem mudar a interface.
- P21 (C) usa o `useIntegrityCapture` da P20 (B).
- P23 (A) só fecha quando todas as tasks de código entraram.

## Depois do MVP (por prioridade)

| ID | Item | Observação |
|---|---|---|
| P28 | Entrevista por voz (STT → LLM → TTS) | `InterviewTurn.audioUrl` já existe |
| P29 | Testes do desafio via GitHub Actions no repositório do aluno | preenche `testResults`; o código continua sem rodar no nosso servidor (ADR 0003) |
| P30 | Similaridade entre alunos (embeddings) | `IntegrityEvent` do tipo `similarity` |
| P31 | Open Badges 3.0 / W3C VC + botão "Adicionar ao LinkedIn" | reaproveita a assinatura (ADR 0006) |
| P32 | Painel "seu certificado foi verificado N vezes" | `VerificationLog` já grava |
| P33 | Mais módulos por trilha (Nível 2…) | só arquivos em `content/<slug>/` (ADR 0009) |
| P34 | Revogação de sessão no servidor | ADR 0008 |
| P35 | Prova adaptativa de verdade | hoje: variante por seed |
| P36 | Tutor de IA durante as aulas | usa o "Resumo para a IA" das aulas |
| P37 | Vídeo de apoio em cada aula (terceiros, com guia do vídeo) | ADR 0030; a aula continua TEXT |

**P24, item (API_URL):** exigir `https:` em `API_URL` de produção (hoje o `next.config.ts` aceita `http:` e `https:`, para o dev local).
