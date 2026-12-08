# 0002 — Política de nota fixa e explícita

- **Status:** aceita · 2026-12-07
- **Contexto:** o certificado precisa ser explicável e reprodutível. Pesos e mínimos podem mudar depois do hackathon.
- **Decisão:** constantes `STAGE_MAX` e `STAGE_MIN` em `packages/shared/src/score.ts`:
  - pesos: prova 20 · prático 30 · entrevista 35 · acompanhamento 15;
  - mínimos: 10 · 15 · 17,5 · 7,5;
  - limiares: ≥ 70 Aprovado · ≥ 85 Distinção;
  - abaixo do mínimo em qualquer etapa reprova, mesmo com total ≥ 70;
  - notas de etapa e total com 1 casa decimal.


  Mudar qualquer valor exige uma ADR nova. Na revisão de 2026-12-07, saiu o versionamento da política: guardar a versão em cada matrícula não paga o custo no MVP.
- **Consequências:** a nota é determinística e auditável. O web não recalcula nada: só exibe.
