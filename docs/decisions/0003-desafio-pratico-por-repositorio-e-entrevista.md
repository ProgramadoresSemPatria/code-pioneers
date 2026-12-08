# 0003 — Desafio prático por repositório + entrevista sobre o código

- **Status:** aceita · 2026-12-07
- **Contexto:** uma prova sozinha é fácil de colar. O anti-cola mais forte é o aluno defender o próprio código. Testes automáticos do desafio não cabem em 6 dias.
- **Decisão:** no MVP, o aluno envia a URL de um repositório **público** do GitHub. A API registra o commit atual. O processo `jobs` lê até cerca de 80 KB de arquivos relevantes, a IA gera a rubrica (arquitetura, segurança, qualidade, testes, README; 0–5) e de 3 a 5 "pontos de decisão". A entrevista (5 perguntas) parte desses pontos. O enunciado (`desafio.md`), a rubrica e as amostras públicas ficam em `content/<trilha>/` e chegam ao web por `GET /trails/:slug/challenge`.
- **Consequências:** o código do candidato **nunca é executado** por nós, só lido. `testResults = { status: "skipped" }` até existirem testes via GitHub Actions (backlog). Repositório privado ou inexistente → 422.
