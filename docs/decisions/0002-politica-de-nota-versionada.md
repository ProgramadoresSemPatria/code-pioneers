# 0002 — Política de nota versionada

- **Status:** aceita · 2026-12-07
- **Contexto:** o certificado precisa ser explicável e reprodutível. Pesos e mínimos podem mudar depois do hackathon.
- **Decisão:** `SCORE_POLICY_VERSION = 'policy-2026-12-v1'` em `packages/domain/src/score.ts`:
  - pesos: prova 20 · prático 30 · entrevista 35 · acompanhamento 15;
  - mínimos: 10 · 15 · 17,5 · 7,5;
  - limiares: ≥ 70 Aprovado · ≥ 85 Distinção;
  - abaixo do mínimo em qualquer etapa reprova, mesmo com total ≥ 70;
  - notas de etapa e total com 1 casa decimal.

  A versão é gravada na matrícula no finalize. Qualquer mudança gera uma nova versão e uma nova ADR. As notas antigas continuam valendo pela versão com que foram calculadas.
- **Consequências:** a nota é determinística e auditável. O web não recalcula nada: só exibe.
