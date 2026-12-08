# 0007 — Seed da variante por HMAC

- **Status:** aceita · 2026-12-07

## Contexto
Cada aluno recebe uma prova diferente, que precisa ser reproduzível para auditoria e imprevisível para o aluno.

## Decisão
- `seed = HMAC-SHA256(VARIANT_SECRET, assessmentId)`, com os 4 primeiros bytes como uint32 >>> 1.
- `mulberry32(seed)` sorteia 10 de 20 questões (4 fáceis, 4 médias, 2 difíceis) e embaralha as alternativas.
- A seed fica gravada para auditoria e nunca vai ao cliente.

## Alternativas consideradas
- **Seed aleatória gravada:** funciona, mas não dá para recalcular sem o banco.
- **Gerar as questões com IA ao vivo:** lento, caro e não auditável.

## Consequências
- `VARIANT_SECRET` é um segredo de ambiente.
- Trocá-lo não afeta provas já iniciadas.
