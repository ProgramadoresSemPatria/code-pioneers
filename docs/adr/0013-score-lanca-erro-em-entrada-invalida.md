# 0013 — Funções de nota lançam `RangeError` em entrada inválida

- **Status:** aceita · 2026-12-08

## Contexto
A ADR 0002 define a política de nota, mas não diz o que acontece com entrada fora da faixa (NaN, Infinity, negativo, acima do máximo, acertos > total). Devolver uma nota nesses casos esconderia dado corrompido e poderia aprovar ou reprovar alguém por engano.

## Decisão
- `computeFinalScore`, `scoreExam`, `scoreInterview` e `computeTrackingScore` lançam `RangeError` quando a entrada está fora da faixa. Nunca devolvem nota nem passam pelos mínimos nesse caso.
- `scoreBreakdownSchema` valida a mesma faixa (0 a `STAGE_MAX` de cada etapa), e `ScoreBreakdown` é derivado dele. Contratos (DTOs) usam o schema na borda; o cálculo usa os `RangeError` como última defesa.
- Quem chama (finalize, jobs) deve tratar o erro: o job marca a avaliação como falha e não repete a tentativa, pois a entrada não muda sozinha.

## Alternativas consideradas
- **Devolver `Result` em vez de lançar:** mais verboso para um erro que indica bug ou dado corrompido, não fluxo normal.
- **Truncar para a faixa (clamp):** esconde o problema e produz nota sem base.

## Consequências
- Entrada inválida vira falha visível, nunca nota.
- O chamador precisa de `try/catch` (ou da validação prévia com o schema) onde a entrada vem de fora.
