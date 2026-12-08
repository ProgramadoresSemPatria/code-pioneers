# Backlog

IDs estáveis (`Pnn`). O detalhe de cada item, com interfaces e testes, está em `superpowers/plans/2026-12-07-certificacao-mvp.md` (coluna *Tarefa*). Donos e regras de merge em `team.md` (A = Danilo, B = Matheus, C = Nycolas). Atualize o status no PR que fecha o item.

## MVP (demo, 6 dias): as 3 trilhas completas

| ID | Item | Tarefa | Dono | Status |
|---|---|---|---|---|
| P01 | Monorepo, docker-compose, esqueletos | T1 | A | a fazer |
| P01B | Contratos e esqueletos compartilhados | T1B | A | a fazer |
| P02 | Deploy do esqueleto | T2 | A | a fazer |
| P03 | Política de nota versionada | T3 | B | a fazer |
| P04 | Código público com verificador | T4 | A | a fazer |
| P05 | Payload canônico e assinatura Ed25519 | T5 | A | a fazer |
| P06 | Variante por HMAC, integridade, transições | T6 | B | a fazer |
| P07 | Schema, índice parcial, histórico, seed das 3 trilhas | T7 | A | a fazer |
| P08 | Autenticação | T8 | A | a fazer |
| P09 | Trilhas, matrícula única, desbloqueio | T9 | B | a fazer |
| P10 | Filas, AiService, geração de questões | T10 | B | a fazer |
| P11 | Progresso e checagem de entendimento | T11 | B | a fazer |
| P12 | Prova com variante | T12 | B | a fazer |
| P13 | Desafio prático (rubrica por trilha) | T13 | B | a fazer |
| P14 | Entrevista sobre o código | T14 | B | a fazer |
| P15 | Sinais de integridade | T15 | B | a fazer |
| P16 | Finalização e nota final | T16 | B | a fazer |
| P17 | Emissão do certificado | T17 | A | a fazer |
| P18 | Verificação pública, chaves, revogação | T18 | A | a fazer |
| P19 | Web: base visual e autenticação | T19 | C | a fazer |
| P20 | Web: trilhas, painel, aulas, integridade | T20 | C | a fazer |
| P21 | Web: prova, prático, entrevista | T21 | C | a fazer |
| P22 | Web: resultado e `/verify` | T22 | C | a fazer |
| P23 | E2E: jornada completa + smoke das 3 trilhas | T23 | C | a fazer |
| P24 | Deploy final, segurança, docs | T24 | A + todos | a fazer |
| P25 | Conteúdo Full Stack Engineer (aulas, desafio, questões) | T25 | C | a fazer |
| P26 | Conteúdo AI Engineer | T26 | B | a fazer |
| P27 | Conteúdo Data Engineer | T27 | A | a fazer |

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
