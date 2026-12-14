# Amostras do desafio: pedidos da Lume Mercado

Dados **100% sintéticos**, gerados para este desafio. A **Lume Mercado** é uma loja fictícia: os nomes são inventados, os e-mails usam os domínios reservados `example.com` e `example.org`, os telefones têm DDD `00` e os documentos começam em `000.000.` e têm dígito verificador inválido, ou seja, nenhum é um CPF válido. Nenhuma pessoa real aparece aqui.

## O que tem aqui

- `pedidos_sujos.csv`: o export semanal de pedidos, **sujo de propósito**. É o arquivo que o seu ETL deve limpar e carregar.
- `produtos.csv`: o catálogo de produtos, já limpo. Use-o como referência (todo item vendido deve apontar para um SKU que existe aqui).

## Formato dos arquivos

- Codificação UTF-8, delimitador `;`, quebra de linha `\n`, com cabeçalho na primeira linha.
- Campos de texto podem vir entre aspas e **conter quebra de linha, `;` e aspas**. Use um leitor de CSV de verdade; `split(";")` não basta.
- **Data de extração: `2026-12-01`.** Uma data posterior a ela é futura. Receba essa data como parâmetro do pipeline, em vez de usar o relógio da máquina.

## Colunas de `pedidos_sujos.csv`

Cada linha é **um item de um pedido**. A chave natural de uma linha é `(pedido_id, item_seq)`.

| Coluna | O que é |
|---|---|
| `pedido_id`, `item_seq` | número do pedido e posição do item dentro dele |
| `data_pedido` | data do pedido |
| `cliente_nome`, `cliente_email`, `cliente_telefone`, `cliente_documento`, `cidade` | dados do cliente (**dados pessoais**, ainda que fictícios: trate-os como se fossem reais) |
| `sku`, `categoria` | produto vendido e sua categoria |
| `quantidade`, `preco_unitario` | quantidade e preço de cada unidade, em reais |
| `status` | `pendente`, `pago`, `enviado` ou `cancelado` |
| `observacao` | texto livre do pedido (geralmente vazio) |

## Colunas de `produtos.csv`

`sku`, `nome`, `categoria`, `preco_lista`.

## Cuidados

- O arquivo tem sujeiras reais de sistemas legados. **Descobrir quais são faz parte do desafio**: olhe os dados antes de escrever as regras.
- Um pedido tem vários itens, e o mesmo cliente aparece em vários pedidos.
- O arquivo é pequeno (alguns milhares de linhas) de propósito: a graça está nas regras, não no volume.
