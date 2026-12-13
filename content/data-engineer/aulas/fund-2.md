## Objetivo

Ao final, você consegue escrever consultas analíticas em PostgreSQL com CTEs e window functions (ranking, acumulado e comparação com o mês anterior) e evitar o `JOIN` que duplica linhas e infla uma soma.

## Explicação

A gerente comercial da Lume Mercado manda duas perguntas: "quais são os 2 produtos mais vendidos de cada categoria?" e "quanto cada categoria cresceu em relação ao mês anterior?". Com o que você já sabe, `GROUP BY categoria` dá o total de cada categoria, mas colapsa as linhas: você perde os produtos. E para comparar um mês com o anterior, a linha de fevereiro precisaria "enxergar" a de janeiro, o que um `GROUP BY` não faz. É para esse tipo de pergunta que existem as **window functions** (funções de janela).

Uma window function calcula um valor olhando para um conjunto de linhas relacionadas, **sem colapsar** nenhuma. A sintaxe é `função() OVER (PARTITION BY ... ORDER BY ...)`. O `PARTITION BY` divide as linhas em grupos independentes (uma partição por categoria, por exemplo), e o `ORDER BY` dentro do `OVER` define a ordem em cada grupo. Três famílias cobrem a maior parte do trabalho. As de **ranking**: `ROW_NUMBER()` numera 1, 2, 3 sem repetir, enquanto `RANK()` dá o mesmo número a empates e depois pula (1, 1, 3). As de **vizinhança**: `LAG(x)` traz o valor da linha anterior e `LEAD(x)`, o da seguinte. E os **agregados com OVER**: `SUM(x) OVER (PARTITION BY ... ORDER BY ...)` vira um acumulado, porque com `ORDER BY` a janela cresce da primeira linha até a atual.

Há uma regra de ordem de execução que causa muita confusão. O banco processa `FROM`, `WHERE`, `GROUP BY`, `HAVING`, e só depois calcula as window functions, antes de `ORDER BY` e `LIMIT`. Por isso você **não pode** escrever `WHERE ROW_NUMBER() OVER (...) <= 2`: no momento do `WHERE`, o número ainda não existe. A solução é calcular o ranking numa consulta interna e filtrar em outra por fora. A forma mais legível de fazer isso é a **CTE** (`WITH nome AS (...)`), que dá nome a um passo intermediário. Pense nela como dividir um problema grande em etapas que você consegue ler de cima para baixo, em vez de uma subconsulta dentro de outra dentro de outra.

Dois pequenos detalhes de agregação aparecem o tempo todo. O `WHERE` filtra linhas **antes** de agrupar e o `HAVING` filtra grupos **depois** (por exemplo, "categorias com mais de 500 de faturamento"). E `SUM(x) FILTER (WHERE condição)` soma só as linhas que atendem a condição, o que evita escrever `CASE WHEN` dentro de cada soma.

Agora o ponto em que mais gente erra, mesmo sabendo SQL: o **`JOIN` que duplica linhas** (fan-out). Imagine somar o valor das vendas juntando `vendas` com `pagamentos`. O pedido 1001 teve 2 itens e foi pago em 2 parcelas. O `JOIN` pelo `pedido_id` casa cada item com cada parcela e devolve 2 × 2 = 4 linhas. Se você somar o valor dos itens, cada item entra duas vezes e o faturamento sai quase o dobro, **sem erro nenhum**. A consulta roda, o número é plausível e está errado. A defesa é a mesma ideia de granularidade da aula de modelagem: antes de qualquer `JOIN`, pergunte "qual é o grão de cada lado?". Se os dois lados têm várias linhas por chave, o resultado multiplica. A correção usual é agregar um dos lados até o grão da chave (uma linha por pedido) e só então juntar.

Um jeito simples de checar é conferir o total antes e depois do `JOIN`: se uma soma que deveria ser igual mudou, algo duplicou. Esse hábito vale mais do que decorar as funções, porque a consulta de analytics que dá resultado errado sem avisar é o pior tipo de bug em dados.

## Exemplo

Uma versão enxuta da fato de vendas, já com a categoria e a data do pedido, e a tabela de pagamentos (um pedido pode ser pago em mais de uma parcela).

```sql
CREATE TABLE vendas (
  pedido_id   integer  NOT NULL,
  item_seq    smallint NOT NULL,
  data_pedido date     NOT NULL,
  categoria   text     NOT NULL,
  sku         text     NOT NULL,
  quantidade  integer  NOT NULL,
  valor_total numeric(12,2) NOT NULL,
  PRIMARY KEY (pedido_id, item_seq)
);
INSERT INTO vendas VALUES
  (1001, 1, '2026-01-10', 'casa',   'CAN-001', 2,  79.80),
  (1001, 2, '2026-01-10', 'eletro', 'FON-010', 1, 129.00),
  (1002, 1, '2026-01-25', 'casa',   'LUM-005', 1,  89.90),
  (1003, 1, '2026-02-03', 'casa',   'CAN-001', 1,  39.90),
  (1003, 2, '2026-02-03', 'casa',   'LUM-005', 2, 179.80),
  (1004, 1, '2026-02-14', 'eletro', 'FON-010', 2, 258.00),
  (1004, 2, '2026-02-14', 'moda',   'CAM-020', 1,  59.90),
  (1005, 1, '2026-03-02', 'casa',   'CAN-001', 5, 199.50),
  (1005, 2, '2026-03-02', 'casa',   'LUM-005', 1,  89.90),
  (1006, 1, '2026-03-09', 'eletro', 'FON-010', 1, 129.00),
  (1006, 2, '2026-03-09', 'eletro', 'CAR-030', 3, 147.00),
  (1007, 1, '2026-03-20', 'moda',   'CAM-020', 2, 119.80);

CREATE TABLE pagamentos (
  pedido_id integer NOT NULL,
  metodo    text    NOT NULL,
  valor     numeric(12,2) NOT NULL
);
INSERT INTO pagamentos VALUES
  (1001, 'cartao', 100.00),
  (1001, 'pix',    108.80),   -- o pedido 1001 foi pago em duas parcelas
  (1002, 'pix',     89.90);

-- 1) Faturamento mensal por categoria e crescimento sobre o mês anterior.
--    A CTE agrega no grão (mês, categoria); o LAG olha a linha anterior da MESMA categoria.
WITH mensal AS (
  SELECT date_trunc('month', data_pedido)::date AS mes,
         categoria,
         SUM(valor_total) AS faturamento
  FROM vendas
  GROUP BY 1, 2
)
SELECT mes, categoria, faturamento,
       LAG(faturamento) OVER (PARTITION BY categoria ORDER BY mes) AS mes_anterior,
       round(100.0 * (faturamento - LAG(faturamento) OVER (PARTITION BY categoria ORDER BY mes))
             / NULLIF(LAG(faturamento) OVER (PARTITION BY categoria ORDER BY mes), 0), 1) AS crescimento_pct
FROM mensal
ORDER BY categoria, mes;   -- no primeiro mês de cada categoria não há anterior: LAG devolve NULL

-- 2) Os 2 produtos mais vendidos (em valor) de cada categoria.
--    Não dá para filtrar a window function no WHERE: calcula-se na CTE e filtra-se por fora.
WITH por_produto AS (
  SELECT categoria, sku, SUM(valor_total) AS faturamento
  FROM vendas
  GROUP BY categoria, sku
), ranqueado AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY categoria ORDER BY faturamento DESC) AS posicao
  FROM por_produto
)
SELECT categoria, posicao, sku, faturamento
FROM ranqueado
WHERE posicao <= 2
ORDER BY categoria, posicao;

-- 3) Acumulado do ano por categoria. A moldura (frame) explícita deixa claro o que se soma.
WITH mensal AS (
  SELECT date_trunc('month', data_pedido)::date AS mes, categoria, SUM(valor_total) AS faturamento
  FROM vendas GROUP BY 1, 2
)
SELECT categoria, mes, faturamento,
       SUM(faturamento) OVER (PARTITION BY categoria ORDER BY mes
                              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS acumulado
FROM mensal
ORDER BY categoria, mes;

-- 4) A armadilha do fan-out. Itens dos pedidos 1001 e 1002 somam 298.70.
SELECT SUM(valor_total) AS total_correto
FROM vendas WHERE pedido_id IN (1001, 1002);

-- ERRADO: o pedido 1001 tem 2 itens x 2 parcelas = 4 linhas depois do JOIN, e cada item entra duas vezes.
SELECT SUM(v.valor_total) AS total_inflado
FROM vendas v
JOIN pagamentos p ON p.pedido_id = v.pedido_id;

-- CERTO: agregue os pagamentos até o grão da chave (uma linha por pedido) ANTES de juntar.
WITH pago AS (
  SELECT pedido_id, SUM(valor) AS valor_pago
  FROM pagamentos
  GROUP BY pedido_id
)
SELECT SUM(v.valor_total) AS total_correto_com_join
FROM vendas v
JOIN pago ON pago.pedido_id = v.pedido_id;
```

Veja o resultado da consulta 4: o total correto é 298.70, e o `JOIN` ingênuo devolve 507.50, sem nenhum erro. A versão corrigida volta a 298.70 porque cada pedido aparece uma única vez do lado dos pagamentos.

## Armadilhas comuns

- **`JOIN` que multiplica linhas.** Acontece quando os dois lados têm várias linhas para a mesma chave (itens × parcelas). A consulta roda sem erro e a soma sai inflada. Como evitar: pergunte o grão de cada lado antes de juntar, agregue um dos lados até uma linha por chave e compare o total antes e depois do `JOIN`.
- **Filtrar uma window function no `WHERE`.** Acontece por tentar `WHERE ROW_NUMBER() OVER (...) <= 2`. O banco dá erro, porque a janela só é calculada depois do `WHERE`. Como evitar: calcule o ranking numa CTE ou subconsulta e filtre por fora dela.
- **Usar `ROW_NUMBER` onde empates importam.** Acontece quando dois produtos têm o mesmo faturamento: o `ROW_NUMBER` desempata de forma arbitrária e um deles some do "top 2" sem aviso. Como evitar: decida a regra de empate; use `RANK` para manter os dois ou acrescente um critério de desempate no `ORDER BY` do `OVER` (por exemplo, o `sku`).
- **Esquecer o `ORDER BY` no `OVER` do `LAG` ou do acumulado.** Acontece por achar que a ordem da tabela basta. Tabelas não têm ordem garantida, então o "mês anterior" pode ser qualquer um. Como evitar: sempre declare a ordem dentro do `OVER` e use `PARTITION BY` para não misturar categorias.
- **Dividir por zero ao calcular crescimento.** Acontece quando o mês anterior foi 0. Como evitar: use `NULLIF(denominador, 0)`, que transforma o zero em `NULL` e faz a conta devolver `NULL` em vez de erro.

## Explique com suas palavras

Explique a diferença entre `GROUP BY` e uma window function, e conte como um `JOIN` entre itens de pedido e parcelas de pagamento pode inflar uma soma sem dar erro. Diga o que você checaria para perceber o problema e como o corrigiria.

## Resumo para a IA

- Uma window function calcula um valor sobre um conjunto de linhas relacionadas sem colapsá-las; já o `GROUP BY` reduz cada grupo a uma linha.
- A sintaxe é `função() OVER (PARTITION BY ... ORDER BY ...)`: `PARTITION BY` separa grupos independentes e o `ORDER BY` do `OVER` define a ordem dentro de cada grupo.
- `ROW_NUMBER` numera sem repetir, `RANK` repete o número nos empates e pula o seguinte, `LAG`/`LEAD` trazem a linha anterior/seguinte, e `SUM() OVER (... ORDER BY ...)` produz um acumulado.
- As window functions são calculadas depois de `WHERE`, `GROUP BY` e `HAVING`; por isso não se filtra o ranking no `WHERE` e usa-se uma CTE (ou subconsulta) para calcular e filtrar por fora.
- Uma CTE (`WITH`) nomeia passos intermediários e deixa a consulta legível, como etapas lidas de cima para baixo.
- `WHERE` filtra linhas antes de agrupar e `HAVING` filtra grupos depois; `FILTER (WHERE ...)` em um agregado soma só as linhas que atendem à condição.
- O `JOIN` entre duas tabelas com várias linhas por chave (itens × parcelas) multiplica as linhas e infla somas sem gerar erro; a defesa é conhecer o grão de cada lado, agregar um lado até uma linha por chave antes de juntar e comparar o total antes e depois.
- `NULLIF(x, 0)` evita divisão por zero, e `LAG` devolve `NULL` na primeira linha de cada partição.
