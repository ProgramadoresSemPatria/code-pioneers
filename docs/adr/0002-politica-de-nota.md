# 0002 — Política de nota fixa e explícita

- **Status:** aceita · 2026-12-07

## Contexto
O certificado precisa ser explicável e reprodutível, e ninguém pode passar só com uma etapa forte.

## Decisão
Constantes `STAGE_MAX` e `STAGE_MIN` em `packages/shared/src/score.ts`:

| Etapa | Pontos | Mínimo |
|---|---|---|
| Prova | 20 | 10 |
| Desafio prático | 30 | 15 |
| Entrevista com IA | 35 | 17,5 |
| Acompanhamento | 15 | 7,5 |

- Total ≥ 70 = Aprovado; ≥ 85 = Distinção.
- Abaixo do mínimo em qualquer etapa reprova, mesmo com total ≥ 70.
- Notas de etapa e total com 1 casa decimal.

## Alternativas consideradas
- **Pesos antigos (prova 30 / entrevista 50 / acompanhamento 20):** não tinham o desafio prático.
- **Só a soma, sem mínimos:** permitia passar com uma etapa fraca.
- **Versionar a política e gravar a versão em cada matrícula:** custo maior que o benefício no MVP.

## Consequências
- A nota é determinística e calculada no servidor.
- Mudar qualquer valor exige uma ADR nova.
