## Sobre o vídeo

Última aula do curso "Introdução ao SQL", do canal Aprendiz Moderno, sobre funções de janela. Pela descrição, o vídeo trata de `ROW_NUMBER()`, `RANK()`, `DENSE_RANK()` e da cláusula `OVER`, que define a janela.

## Relação com a aula

O vídeo apoia a parte de ranking da aula: numerar e classificar linhas dentro de um grupo com `OVER (PARTITION BY ... ORDER BY ...)`. A aula também usa CTEs, soma acumulada e `LAG` para comparar com o mês anterior, e mostra o `JOIN` que duplica linhas e infla uma soma.

## Pontos de atenção

- `ROW_NUMBER` desempata de forma arbitrária. Quando empates importam (dois produtos com o mesmo faturamento), use `RANK` ou `DENSE_RANK`, como a aula explica.
- Uma window function não pode ser filtrada no `WHERE`: calcule numa CTE e filtre depois.
- O vídeo é longo (cerca de 31 min). A confirmar na revisão: qual banco de dados ele usa (a aula usa PostgreSQL) e se a sintaxe mostrada vale no PostgreSQL.
