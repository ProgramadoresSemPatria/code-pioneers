# Backlog

IDs estáveis (`Pnn`). O detalhe de cada item, com interfaces e testes, está em `superpowers/plans/2026-12-07-certificacao-mvp.md` (coluna *Tarefa*). Atualize o status no PR que fecha o item.

## MVP (demo, 6 dias)
| ID | Item | Tarefa | Status |
|---|---|---|---|
| P01 | Monorepo, docker-compose, esqueletos de api e worker | T1 | a fazer |
| P02 | Deploy do esqueleto (api + worker) | T2 | a fazer |
| P03 | Política de nota versionada | T3 | a fazer |
| P04 | Código público com dígito verificador | T4 | a fazer |
| P05 | Payload canônico e assinatura Ed25519 | T5 | a fazer |
| P06 | Variante por HMAC, integridade, transições de estado | T6 | a fazer |
| P07 | Schema Prisma, índice parcial, histórico de status, seed | T7 | a fazer |
| P08 | Autenticação (cookie, argon2, throttle) | T8 | a fazer |
| P09 | Trilhas, matrícula única, desbloqueio de módulos | T9 | a fazer |
| P10 | Filas, AiService (live/mock), geração de questões | T10 | a fazer |
| P11 | Progresso de aulas e checagem de entendimento | T11 | a fazer |
| P12 | Prova com variante | T12 | a fazer |
| P13 | Desafio prático + `challenges/full-stack-engineer` | T13 | a fazer |
| P14 | Entrevista sobre o código | T14 | a fazer |
| P15 | Sinais de integridade | T15 | a fazer |
| P16 | Finalização e nota final | T16 | a fazer |
| P17 | Emissão do certificado (PDF, QR, e-mail) | T17 | a fazer |
| P18 | Verificação pública, chaves, revogação | T18 | a fazer |
| P19 | Web: base visual e autenticação | T19 | a fazer |
| P20 | Web: trilhas, painel, aulas, captura de integridade | T20 | a fazer |
| P21 | Web: prova, prático, entrevista | T21 | a fazer |
| P22 | Web: resultado e `/verify` com assinatura no navegador | T22 | a fazer |
| P23 | E2E da jornada completa (3 viewports + axe) | T23 | a fazer |
| P24 | Deploy final, revisão de segurança, docs | T24 | a fazer |

## Depois do MVP (por prioridade)
| ID | Item | Observação |
|---|---|---|
| P25 | Entrevista por voz (STT → LLM → TTS) | `InterviewTurn.audioUrl` já existe |
| P26 | Testes do desafio via GitHub Actions no repositório do aluno | preenche `testResults`; o código continua sem rodar no nosso servidor (ADR 0003) |
| P27 | Similaridade entre alunos (embeddings) | novo `IntegrityEvent` do tipo `similarity` |
| P28 | Open Badges 3.0 / W3C VC + botão "Adicionar ao LinkedIn" | reaproveita a assinatura (ADR 0006) |
| P29 | Painel "seu certificado foi verificado N vezes" | `VerificationLog` já grava |
| P30 | Conteúdo e desafios das trilhas AI Engineer e Data Engineer | `challenges/ai-engineer`, `challenges/data-engineer` |
| P31 | Revogação de sessão no servidor (lista de bloqueio) | ADR 0008 |
| P32 | Prova adaptativa de verdade (dificuldade ajustada durante a prova) | hoje: variante por seed |
| P33 | Tutor de IA durante as aulas | |
