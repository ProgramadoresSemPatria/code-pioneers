# Gabarito da amostra: Data Engineer

> Material de correção. **Não é servido ao aluno** (fica fora de `amostras/`). Não copie estes números para o enunciado.

## Como regenerar

```bash
python content/data-engineer/gabarito/gerar_amostra.py
```

O gerador usa a seed fixa `27` e só `random.random()`, então a saída é idêntica a cada execução (confira os hashes abaixo). Tudo é sintético: nomes inventados, e-mails em `example.com`/`example.org`, telefones com DDD `00` e documentos iniciados em `000.000.` com dígito verificador inválido (o gerador falha se algum passar como CPF válido).

- `pedidos_sujos.csv`: SHA-256 `0bd830db1e50f0d94d6b57147c20b318ceefba641f31bbe881eda186211202f3`
- `produtos.csv`: SHA-256 `d2fd896586af4ab71af58a613b3fd9615ed82aa115406a5505aa26aeb36e7f76`

## Formato

Delimitador `;`, UTF-8, quebra de linha `\n`, 14 colunas. Data de extração do desafio: **2026-12-01** (data depois dela é futura). Catálogo: 40 SKUs em `produtos.csv`.

## Regras de referência

Cada linha rejeitada tem **um único** motivo (os defeitos não se sobrepõem). Ordem de avaliação: número de colunas, chave vazia, data, quantidade, preço, e-mail, SKU no catálogo, chave repetida. Normalização antes de validar: `strip` em todos os campos; SKU em maiúsculas; e-mail em minúsculas; datas em `AAAA-MM-DD`, `DD/MM/AAAA` ou `DD-MM-AAAA` (nunca mês/dia); preço com `R$`, ponto de milhar e vírgula decimal; categoria e status em minúsculas; nome em `title()`. Documento, telefone e e-mail ausentes (`''`, `N/A`, `-`, `NULL`) viram `NULL` e **não** rejeitam a linha. Chave repetida: vale a **primeira** ocorrência no arquivo. A regra de e-mail é `[^@\s]+@[^@\s]+\.[^@\s]+`; regras diferentes e justificadas pelo aluno podem mudar essa contagem em alguns casos.

## Linhas rejeitadas por defeito

| Defeito | Linhas |
|---|---:|
| `quantidade_ausente_ou_texto` | 14 |
| `quantidade_negativa` | 9 |
| `quantidade_zero` | 5 |
| `preco_negativo` | 5 |
| `preco_zero` | 2 |
| `preco_nao_numerico` | 3 |
| `data_impossivel_ou_ilegivel` | 12 |
| `data_no_futuro` | 11 |
| `email_invalido` | 18 |
| `sku_orfao` | 15 |
| `chave_vazia` | 6 |
| `colunas_a_mais` | 3 |
| `colunas_a_menos` | 4 |
| **Subtotal** | **107** |

## Duplicatas (também rejeitadas, com motivo `chave repetida`)

| Tipo | Linhas |
|---|---:|
| Exatas (byte a byte iguais à original) | 37 |
| Quase (mesma linha, outra formatação; idênticas depois de limpas) | 21 |
| Conflitantes (mesma chave, `quantidade` diferente) | 8 |
| **Subtotal** | **66** |

## Resultado esperado da carga

| Métrica | Valor |
|---|---:|
| Linhas de dados lidas (sem o cabeçalho) | 1466 |
| Rejeitadas | 173 (107 por defeito + 66 por chave repetida) |
| Itens carregados | 1293 |
| Pedidos distintos carregados | 694 |
| Clientes distintos (por documento) | 235 |

Invariante: `lidas = carregadas + rejeitadas`. Rodar a carga duas vezes não pode alterar nenhum número.

## Sujeiras que devem ser limpas (não rejeitam)

Contadas sobre as 1293 linhas válidas e únicas.

| Sujeira | Linhas |
|---|---:|
| `data_formato_iso` | 710 |
| `data_formato_dd/mm/aaaa` | 386 |
| `data_formato_dd-mm-aaaa` | 197 |
| `preco_ponto_decimal` | 584 |
| `preco_virgula_decimal` | 564 |
| `preco_milhar_e_virgula` | 18 |
| `preco_com_prefixo_rs` | 127 |
| `espacos_extras_em_algum_campo_de_texto` | 517 |
| `categoria_fora_do_padrao` | 174 |
| `status_fora_do_padrao` | 175 |
| `sku_fora_do_padrao` | 64 |
| `nome_com_caixa_diferente` | 77 |
| `email_ausente` | 48 |
| `email_com_maiusculas_ou_espacos` | 118 |
| `telefone_nulo_disfarcado` | 159 |
| `telefone_so_digitos` | 108 |
| `documento_sem_pontuacao` | 97 |
| `cidade_ausente` | 59 |
| `observacao_com_quebra_de_linha` | 30 |
| `observacao_com_aspas` | 30 |
| `observacao_com_ponto_e_virgula` | 29 |
