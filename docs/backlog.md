# Backlog

IDs estáveis (`Pnn`). O detalhe de cada item, com interfaces e testes, está em `superpowers/plans/2026-12-07-certificacao-mvp.md` (coluna *Tarefa*). Features (F0–F8), donos e regras de merge em `team.md` (A = Danilo, B = Matheus, C = Nycolas). Atualize o status no PR que fecha o item.

## MVP (demo, 6 dias): as 3 trilhas completas

| ID | Feature | Item | Tarefa | Dono | Status |
|---|---|---|---|---|---|
| P01 | F0 | Monorepo, docker-compose, esqueletos | T1 | A | a fazer |
| P01B | F0 | Contratos e esqueletos compartilhados | T1B | A | a fazer |
| P02 | F0 | Deploy do esqueleto | T2 | A | a fazer |
| P03 | F4 | Política de nota versionada | T3 | C | a fazer |
| P04 | F6 | Código público com verificador | T4 | A | a fazer |
| P05 | F6 | Payload canônico e assinatura Ed25519 | T5 | A | a fazer |
| P06 | F4 · F2 | Variante por HMAC, integridade, transições | T6 | C (T6a) · B (T6b) | a fazer |
| P07 | F0 | Schema, índice parcial, histórico, seed das 3 trilhas | T7 | A | a fazer |
| P08 | F1 | Autenticação | T8 | B | a fazer |
| P09 | F2 | Trilhas, matrícula única, desbloqueio | T9 | B | a fazer |
| P10 | F3 | Filas, AiService, geração de questões | T10 | B | a fazer |
| P11 | F2 | Progresso e checagem de entendimento | T11 | B | a fazer |
| P12 | F4 | Prova com variante | T12 | C | a fazer |
| P13 | F4 | Desafio prático (rubrica por trilha) | T13 | C | a fazer |
| P14 | F4 | Entrevista sobre o código | T14 | C | a fazer |
| P15 | F2 | Sinais de integridade | T15 | B | a fazer |
| P16 | F5 | Finalização e nota final | T16 | C | a fazer |
| P17 | F6 | Liberação (link + código) e emissão do certificado | T17 | A | a fazer |
| P18 | F6 | Verificação pública, chaves, revogação | T18 | A | a fazer |
| P19 | F0 · F1 | Web: base visual e autenticação | T19 | A (T19a) · B (T19b) | a fazer |
| P20 | F2 | Web: trilhas, painel, aulas, integridade | T20 | B | a fazer |
| P21 | F4 | Web: prova, prático, entrevista | T21 | C | a fazer |
| P22 | F5 · F6 | Web: resultado e `/verify` | T22 | C (T22a) · A (T22b) | a fazer |
| P23 | F6 | E2E: jornada completa + smoke das 3 trilhas | T23 | A | a fazer |
| P24 | F8 | Deploy final, segurança, docs | T24 | A + todos | a fazer |
| P25 | F7 | Conteúdo Full Stack Engineer (aulas, desafio, questões) | T25 | C | a fazer |
| P26 | F7 | Conteúdo AI Engineer | T26 | B | a fazer |
| P27 | F7 | Conteúdo Data Engineer | T27 | A | a fazer |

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
