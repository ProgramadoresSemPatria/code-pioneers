# 0005 — Integridade como sinal, não como punição

- **Status:** aceita · 2026-12-07
- **Contexto:** bloquear Ctrl+V se burla com DevTools ou outro dispositivo, e detectores de "texto de IA" erram.
- **Decisão:** o front captura `paste`, `tab_blur` e `fast_typing`; o processo `jobs` gera `inconsistency` (resposta da entrevista × código). A severidade é **sempre calculada no servidor**: paste < 50 / < 300 / ≥ 300 caracteres; aba < 10 s / < 60 s / ≥ 60 s; os demais tipos são médios. Pontos 1/3/5, soma ≤ 3 = Alta, ≤ 12 = Média, senão Baixa. O nível aparece no certificado.
- **Consequências:** nenhum sinal reprova sozinho. `similarity` (embeddings entre alunos) fica no backlog.
