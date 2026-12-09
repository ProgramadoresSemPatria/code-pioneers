# 0013 — Funções de nota lançam `RangeError` em entrada inválida

- **Status:** aceita · 2026-12-08

## Contexto
A ADR 0002 define a política de nota, mas não diz o que acontece com entrada fora da faixa (NaN, Infinity, negativo, acima do máximo, acertos > total). Devolver uma nota nesses casos esconderia dado corrompido e poderia aprovar ou reprovar alguém por engano.

## Decisão
- `computeFinalScore`, `scoreExam`, `scorePractical`, `scoreInterview` e `computeTrackingScore` validam as entradas e lançam `RangeError` quando são inválidas (fora da faixa, não finitas ou, nas contagens, não inteiras). `scorePractical` e `scoreInterview` também validam a rubrica. Nunca devolvem nota nem passam pelos mínimos nesse caso.
- `scoreBreakdownSchema` valida a mesma faixa (0 a `STAGE_MAX` de cada etapa), e `ScoreBreakdown` é derivado dele. Contratos (DTOs) usam o schema na borda; o cálculo usa os `RangeError` como última defesa.
- Como o chamador trata esse erro fica para a P16 (finalização). Se faltar um estado para isso, a mudança é uma PR de contrato em `transitions.ts`, com o dono (A).

## Alternativas consideradas
- **Devolver `Result` em vez de lançar:** mais verboso para um erro que indica bug ou dado corrompido, não fluxo normal.
- **Truncar para a faixa (clamp):** esconde o problema e produz nota sem base.

## Consequências
- Entrada inválida vira falha visível, nunca nota.
- O chamador precisa de `try/catch` (ou da validação prévia com o schema) onde a entrada vem de fora.
