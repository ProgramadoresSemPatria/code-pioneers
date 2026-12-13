## Objetivo

Ao final, você consegue modelar os pedidos de uma loja em tabelas normalizadas e transformá-las num esquema estrela (uma tabela fato e suas dimensões), declarando a granularidade da fato antes de escolher as colunas.

## Explicação

A **Lume Mercado**, uma loja online fictícia, começou controlando as vendas numa planilha única: uma linha por item vendido, com nome, e-mail e cidade do cliente repetidos em todas elas. Quando a Ana Souza troca de e-mail, alguém precisa corrigir as 40 linhas em que ela aparece. Se corrigir 39, a loja passa a ter duas Anas, e ninguém sabe qual vale. Esse é o problema que a **normalização** resolve: cada fato do negócio é guardado em **um único lugar**, e as outras tabelas apenas apontam para ele.

No modelo normalizado da Lume há quatro tabelas. `clientes` e `produtos` guardam cadastros. `pedidos` registra que um cliente comprou numa data. `itens_pedido` registra o que entrou em cada pedido. Cada tabela tem uma **chave primária** (o que identifica uma linha de forma única) e as ligações entre elas são **chaves estrangeiras**: um item só pode apontar para um pedido e um produto que existam. Constraints como `NOT NULL`, `UNIQUE` e `CHECK (quantidade > 0)` fazem o próprio banco recusar dado ruim, em vez de confiar que toda aplicação vai lembrar de validar. Esse formato, também chamado de modelo transacional (OLTP), é ótimo para **escrever** com segurança.

Agora a diretoria pergunta: "quanto faturamos por categoria, mês a mês?". No modelo normalizado, responder exige juntar `itens_pedido`, `pedidos` e `produtos` e ainda extrair o mês da data, toda vez, para toda pergunta. Para **ler** e analisar, o formato mais usado é o **dimensional**, no desenho chamado **esquema estrela**. No centro fica a **tabela fato**, com os eventos que você quer medir (cada venda) e os números que importam (quantidade, valor). Em volta ficam as **dimensões**, que descrevem o contexto desses eventos: quem comprou, o que foi comprado, quando. A consulta vira uma fato ligada a duas ou três dimensões, sempre no mesmo desenho.

A decisão mais importante da estrela é a **granularidade** (grão): o que representa uma linha da fato. Na Lume, o grão é "um item de um pedido". Declare isso em uma frase antes de desenhar qualquer coluna, porque o grão decide o que cabe na tabela. O valor do frete, por exemplo, pertence ao pedido inteiro. Se você o copiar em cada linha de item, ele passa a ser contado várias vezes quando alguém somar a coluna. Regra prática: toda coluna numérica da fato precisa fazer sentido **para cada linha**, no grão declarado. O que pertence a outro grão (o pedido, o cliente) vai para outra tabela.

As dimensões têm duas particularidades. Primeiro, usam **chaves substitutas** (surrogate keys): um número gerado pelo próprio banco, sem significado de negócio. A chave natural, como o e-mail ou o SKU, pode mudar ou ser reaproveitada, e a fato não deve quebrar por isso. A chave natural continua guardada na dimensão, com `UNIQUE`, para localizar a linha na hora de carregar. Segundo, quase toda análise precisa de calendário, e por isso existe uma **dimensão de data** pronta, com ano, mês e dia da semana. Montá-la uma vez evita repetir `EXTRACT` em cada consulta.

Resumindo o raciocínio: normalize quando o objetivo é gravar sem inconsistência e dimensione quando o objetivo é analisar com rapidez e clareza. Nenhum dos dois é "o certo". Um engenheiro de dados costuma manter os dois, com um pipeline levando os dados do primeiro para o segundo, assunto das próximas aulas.

## Exemplo

O código está em PostgreSQL. Primeiro o modelo normalizado, com as constraints que protegem os dados; depois a estrela, preenchida a partir dele.

```sql
-- Modelo transacional: cada fato mora em um único lugar.
CREATE TABLE clientes (
  cliente_id integer PRIMARY KEY,
  nome       text NOT NULL,
  email      text NOT NULL UNIQUE,   -- UNIQUE: dois clientes não dividem o mesmo e-mail
  cidade     text
);
CREATE TABLE produtos (
  sku         text PRIMARY KEY,
  nome        text NOT NULL,
  categoria   text NOT NULL,
  preco_lista numeric(10,2) NOT NULL CHECK (preco_lista > 0)
);
CREATE TABLE pedidos (
  pedido_id   integer PRIMARY KEY,
  cliente_id  integer NOT NULL REFERENCES clientes,   -- chave estrangeira: o cliente precisa existir
  data_pedido date NOT NULL,
  status      text NOT NULL CHECK (status IN ('pendente', 'pago', 'enviado', 'cancelado'))
);
CREATE TABLE itens_pedido (
  pedido_id      integer  NOT NULL REFERENCES pedidos,
  item_seq       smallint NOT NULL,                   -- 1, 2, 3... dentro do pedido
  sku            text     NOT NULL REFERENCES produtos,
  quantidade     integer  NOT NULL CHECK (quantidade > 0),
  preco_unitario numeric(10,2) NOT NULL CHECK (preco_unitario > 0),
  PRIMARY KEY (pedido_id, item_seq)                   -- chave composta: o item é identificado pelo pedido + posição
);

INSERT INTO clientes VALUES
  (1, 'Ana Souza',  'ana@example.com',  'Recife'),
  (2, 'Bruno Lima', 'bruno@example.com', 'Curitiba');
INSERT INTO produtos VALUES
  ('CAN-001', 'Caneca esmaltada',  'casa',   39.90),
  ('FON-010', 'Fone de ouvido',    'eletro', 129.00),
  ('LUM-005', 'Luminária de mesa', 'casa',   89.90);
INSERT INTO pedidos VALUES
  (1001, 1, '2026-01-10', 'pago'),
  (1002, 2, '2026-01-25', 'enviado'),
  (1003, 1, '2026-02-03', 'pago');
INSERT INTO itens_pedido VALUES
  (1001, 1, 'CAN-001', 2, 39.90),
  (1001, 2, 'FON-010', 1, 129.00),
  (1002, 1, 'LUM-005', 1, 89.90),
  (1003, 1, 'CAN-001', 1, 39.90),
  (1003, 2, 'LUM-005', 2, 89.90);

-- Esquema estrela. Grão da fato: UM ITEM DE UM PEDIDO.
CREATE TABLE dim_cliente (
  cliente_sk integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- chave substituta
  cliente_id integer NOT NULL UNIQUE,                           -- chave natural, só para localizar
  nome       text NOT NULL,
  cidade     text
);
CREATE TABLE dim_produto (
  produto_sk integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku        text NOT NULL UNIQUE,
  nome       text NOT NULL,
  categoria  text NOT NULL
);
CREATE TABLE dim_data (
  data_sk integer PRIMARY KEY,         -- 20260110: legível e ordenável
  data    date NOT NULL UNIQUE,
  ano     smallint NOT NULL,
  mes     smallint NOT NULL
);
CREATE TABLE fato_vendas (
  pedido_id   integer  NOT NULL,
  item_seq    smallint NOT NULL,
  cliente_sk  integer  NOT NULL REFERENCES dim_cliente,
  produto_sk  integer  NOT NULL REFERENCES dim_produto,
  data_sk     integer  NOT NULL REFERENCES dim_data,
  quantidade  integer  NOT NULL,
  valor_total numeric(12,2) NOT NULL,   -- quantidade * preco_unitario: faz sentido em CADA linha
  PRIMARY KEY (pedido_id, item_seq)
);

-- Dimensões primeiro, fato depois (a fato referencia as dimensões).
INSERT INTO dim_cliente (cliente_id, nome, cidade) SELECT cliente_id, nome, cidade FROM clientes;
INSERT INTO dim_produto (sku, nome, categoria)     SELECT sku, nome, categoria FROM produtos;
INSERT INTO dim_data
SELECT to_char(d, 'YYYYMMDD')::int, d::date, EXTRACT(year FROM d), EXTRACT(month FROM d)
FROM generate_series('2026-01-01'::date, '2026-12-31'::date, interval '1 day') AS d;

INSERT INTO fato_vendas
SELECT i.pedido_id, i.item_seq, dc.cliente_sk, dp.produto_sk,
       to_char(p.data_pedido, 'YYYYMMDD')::int,
       i.quantidade, i.quantidade * i.preco_unitario
FROM itens_pedido i
JOIN pedidos p       ON p.pedido_id = i.pedido_id
JOIN dim_cliente dc  ON dc.cliente_id = p.cliente_id
JOIN dim_produto dp  ON dp.sku = i.sku;

-- A pergunta da diretoria: faturamento por categoria e mês.
SELECT d.ano, d.mes, p.categoria, SUM(f.valor_total) AS faturamento
FROM fato_vendas f
JOIN dim_data d    ON d.data_sk = f.data_sk
JOIN dim_produto p ON p.produto_sk = f.produto_sk
GROUP BY d.ano, d.mes, p.categoria
ORDER BY d.ano, d.mes, p.categoria;
```

A consulta final retorna `2026 | 1 | casa | 169.70`, `2026 | 1 | eletro | 129.00` e `2026 | 2 | casa | 219.70`. Repare que ela não depende de `pedidos` nem de `itens_pedido`: depois que a estrela existe, qualquer pergunta segue o mesmo desenho (fato + dimensões).

## Armadilhas comuns

- **Misturar granularidades na fato.** Acontece ao copiar o frete (que é do pedido) para cada item. Na soma da coluna, o frete de um pedido com 3 itens é contado 3 vezes e o faturamento sai inflado. Como evitar: declare o grão em uma frase e só deixe na fato o que vale para cada linha desse grão; o frete vai para uma fato de pedidos, no grão "um pedido".
- **Confiar que a aplicação valida e deixar o banco sem constraints.** Acontece porque "o sistema nunca deixaria entrar um preço negativo". Até o dia em que um script de importação deixa, e o dado ruim contamina todos os relatórios. Como evitar: coloque `NOT NULL`, `UNIQUE`, `CHECK` e chaves estrangeiras no banco; elas são a última linha de defesa.
- **Usar a chave natural como chave da dimensão.** Acontece por parecer mais simples (o e-mail já identifica o cliente). Quando o e-mail muda ou é reaproveitado, as ligações da fato quebram ou apontam para a pessoa errada. Como evitar: use uma chave substituta e deixe a natural como `UNIQUE` para localizar a linha.
- **Escolher as colunas antes do grão.** Acontece ao desenhar a tabela "olhando a planilha". O resultado é uma fato em que ninguém sabe o que uma linha significa, e cada relatório conta de um jeito. Como evitar: escreva "uma linha por ___" no topo do desenho e revise cada coluna contra essa frase.

## Explique com suas palavras

Explique por que a Lume mantém um modelo normalizado para gravar os pedidos e um esquema estrela para analisá-los. Diga o que é a granularidade de uma tabela fato e dê um exemplo de coluna que quebraria o grão "um item de um pedido".

## Resumo para a IA

- A normalização guarda cada fato em um único lugar (com chaves primárias e estrangeiras), evitando cópias que ficam inconsistentes quando um dado muda; é o formato adequado para gravar (OLTP).
- Constraints (`NOT NULL`, `UNIQUE`, `CHECK`, chaves estrangeiras) fazem o banco recusar dado inválido, sem depender de cada aplicação validar.
- O esquema estrela serve para analisar: uma tabela fato com os eventos e as medidas numéricas, cercada por dimensões que descrevem o contexto (quem, o quê, quando).
- A granularidade é o que uma linha da fato representa (por exemplo, um item de um pedido) e deve ser declarada antes de escolher as colunas.
- Misturar granularidades, como repetir o frete do pedido em cada item, faz a soma contar o mesmo valor várias vezes e inflar o resultado.
- Dimensões usam chaves substitutas (geradas pelo banco, sem significado de negócio); a chave natural fica como `UNIQUE` para localizar a linha, porque pode mudar ou ser reaproveitada.
- Uma dimensão de data pronta (ano, mês, dia da semana) evita repetir extrações de data em cada consulta.
- Normalizar é para gravar com segurança e dimensionar é para ler e analisar com clareza; um pipeline costuma levar os dados de um modelo ao outro.
