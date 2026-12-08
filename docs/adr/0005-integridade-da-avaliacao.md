# 0005 — Integridade como sinal, não como punição

- **Status:** aceita · 2026-12-07

## Contexto
Bloquear Ctrl+V se burla com DevTools ou outro dispositivo, e detectores de "texto de IA" erram.

## Decisão
Os sinais viram eventos com severidade **sempre calculada no servidor**:

| Sinal | Origem | Severidade |
|---|---|---|
| `paste` | front | < 50 caracteres baixa · < 300 média · ≥ 300 alta |
| `tab_blur` | front | < 10 s baixa · < 60 s média · ≥ 60 s alta |
| `fast_typing` | front | média |
| `inconsistency` | jobs (entrevista × código) | média |

Pontos: baixa 1, média 3, alta 5. Soma ≤ 3 = Alta; ≤ 12 = Média; acima disso, Baixa. O nível aparece no certificado.

## Alternativas consideradas
- **Bloquear copiar e colar:** fácil de burlar e atrapalha quem é honesto.
- **Detector de texto gerado por IA:** muitos falsos positivos.
- **Reprovar automaticamente por sinal:** injusto.

## Consequências
- Nenhum sinal reprova sozinho.
- `similarity` (embeddings entre alunos) fica no backlog.
