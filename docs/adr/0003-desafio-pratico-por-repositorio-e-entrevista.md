# 0003 — Desafio prático por repositório + entrevista sobre o código

- **Status:** aceita · 2026-12-07

## Contexto
Uma prova sozinha é fácil de colar. O anti-cola mais forte é o aluno defender o próprio código. Testes automáticos do desafio não cabem em 6 dias.

## Decisão
- O aluno envia a URL de um repositório **público** do GitHub; a API registra o commit atual.
- O processo `jobs` lê até cerca de 80 KB de arquivos relevantes.
- A IA gera uma rubrica (`architecture`, `security`, `codeQuality`, `tests`, `readme`, cada um de 0 a 5) e de 3 a 5 pontos de decisão.
- A entrevista (5 perguntas) parte desses pontos.
- O enunciado (`desafio.md`), a rubrica e as amostras ficam em `content/<trilha>/` e chegam ao web por `GET /trails/:slug/challenge`.

## Alternativas consideradas
- **Testes automáticos via GitHub Actions:** fica para depois (backlog).
- **Rodar o código do aluno no nosso servidor:** risco de segurança inaceitável.
- **Só prova + entrevista genérica:** perde o anti-cola "defenda o seu código".

## Consequências
- O código do candidato **nunca é executado** por nós, só lido.
- `testResults = { status: "skipped" }` no MVP.
- Repositório privado ou inexistente → 422.
