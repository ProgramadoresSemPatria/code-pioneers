# Desafio prático: Data Engineer

## Contexto

A **Lume Mercado** (loja online fictícia) recebe toda semana um export de pedidos do sistema legado. O arquivo chega **sujo**: datas em formatos diferentes, preços com vírgula, linhas repetidas, produtos que não existem no catálogo, campos vazios. A área de negócio precisa dele limpo e consultável num banco, e a equipe de dados quer poder **rodar a carga de novo sem medo**, porque o job já falhou no meio mais de uma vez.

Os arquivos estão na pasta `amostras/` desta trilha (leia o `LEIA-ME.md` de lá primeiro): `pedidos_sujos.csv` e `produtos.csv`. Os dados são sintéticos, mas contêm **dados pessoais** fictícios, e você deve tratá-los como se fossem reais.

## O que construir

Um **ETL** que lê `pedidos_sujos.csv`, limpa e valida os dados, e os carrega num **Postgres** de forma **idempotente**: o que passa nas regras vai para tabelas bem modeladas, o que não passa vai para uma área de rejeitados com o motivo, e no final sai um relatório simples da execução. Pode ser uma linha de comando; **não é preciso fazer interface web**.

Linguagem livre. As aulas usam **Python** e **PostgreSQL**, e o código dos exemplos serve de ponto de partida.

## Requisitos

### Obrigatórios

1. **Schema de destino.** Um arquivo SQL versionado (por exemplo, `schema.sql`) com, no mínimo, `clientes`, `produtos`, `pedidos`, `itens_pedido` e a tabela de rejeitados. Use tipos adequados (`date`, `numeric`, `integer`, não tudo em `text`) e constraints que defendam o dado: `PRIMARY KEY`, `FOREIGN KEY`, `NOT NULL`, `UNIQUE` e `CHECK`. O grão de `itens_pedido` é "um item de um pedido". O catálogo é carregado de `produtos.csv`.
2. **Leitura correta do CSV.** Use um leitor de CSV (delimitador `;`, UTF-8). Campos com aspas, `;` e quebra de linha dentro devem ser lidos como um campo só.
3. **Regras de limpeza (corrigir e seguir).** Estas sujeiras **não** rejeitam a linha; elas são normalizadas:
   - espaços nas pontas de qualquer campo de texto;
   - `sku` em maiúsculas, e-mail em minúsculas, `categoria` e `status` em minúsculas, nome com a primeira letra de cada palavra maiúscula;
   - datas em `AAAA-MM-DD`, `DD/MM/AAAA` ou `DD-MM-AAAA` (sempre **dia/mês**, nunca mês/dia);
   - preços como `39.90`, `39,90`, `1.299,90` e `R$ 39,90`;
   - `cliente_documento` e `cliente_telefone` guardados só com dígitos;
   - valores vazios ou marcadores como `N/A`, `-` e `NULL` em e-mail, telefone e cidade viram `NULL` (e-mail, telefone e cidade são opcionais).
4. **Regras de validação (rejeitar e registrar).** A linha é rejeitada, com o motivo, quando:
   - não tem o número de colunas do cabeçalho;
   - `pedido_id` ou `item_seq` está vazio ou não é inteiro;
   - `data_pedido` é ilegível, impossível (como `31/02/2026`) ou **posterior à data de extração** (`2026-12-01`, recebida como parâmetro);
   - `quantidade` não é um inteiro maior que zero;
   - `preco_unitario` não é um número maior que zero;
   - o e-mail, quando presente, é inválido;
   - o `sku` não existe em `produtos.csv`;
   - a chave `(pedido_id, item_seq)` já apareceu antes no arquivo (**vale a primeira ocorrência**).

   Se você discordar de alguma regra, ou achar uma sujeira que não está aqui, **decida, implemente e justifique no README**.
5. **Rejeitados sem descarte silencioso.** Cada linha rejeitada vai para uma tabela (ou arquivo) com o número da linha de origem e o motivo. Nenhuma linha some sem deixar rastro.
6. **Carga idempotente.** Rodar o pipeline duas vezes com o mesmo arquivo deixa o banco exatamente igual, inclusive a tabela de rejeitados. Use staging e `INSERT ... ON CONFLICT`, tudo numa transação.
7. **Relatório da execução.** Ao final, imprima as linhas **lidas**, **carregadas** e **rejeitadas** (com a contagem de cada motivo). O total precisa fechar: lidas = carregadas + rejeitadas.
8. **Testes automatizados** das regras de limpeza e validação (funções puras, com casos como `1.299,90`, `31/02/2026` e e-mail inválido). Pelo menos um teste de **idempotência** (carregar duas vezes e comparar as contagens) é muito bem-vindo.

### Segurança (obrigatória)

- **Credenciais.** A conexão com o banco vem de **variável de ambiente** (por exemplo, `DATABASE_URL`). Entregue um `.env.example` sem valores reais, coloque `.env` no `.gitignore` e **nunca** commite uma senha (nem a apague depois: ela continua no histórico do git).
- **Dados pessoais.** Nome, e-mail, telefone e documento **não aparecem em logs, no relatório nem na tabela de rejeitados**: registre apenas chaves e contagens. Quando precisar mostrar um dado pessoal, mascare-o (por exemplo, `a***@example.com`).
- **SQL.** Todos os valores entram nas consultas por **parâmetros**, nunca concatenados no texto do comando.

### Opcionais (só depois dos obrigatórios)

- Carga **incremental** com marca-d'água, simulando um segundo arquivo semanal.
- **Checagens de qualidade** em SQL depois da carga (unicidade, integridade referencial, faixas), com severidade.
- Tabela de **execuções** com métricas (linhas, duração, status).
- Um `docker-compose.yml` que sobe o Postgres.
- Um **contrato de dados** do arquivo, validado no começo da carga (cabeçalho e tipos).

## Como entregar

Um **repositório público no GitHub**, com:

- **README** que explique: como subir o Postgres (por exemplo, com `docker run` ou um `docker-compose.yml`) e aplicar o schema; como configurar a variável de ambiente; como rodar o pipeline, informando a data de extração; como rodar os testes; o **modelo de dados** e por que ele é assim; as regras de limpeza e de rejeição, **incluindo as decisões que você tomou onde o enunciado deixou espaço**; e os limites conhecidos.
- **O relatório de uma execução** colado no README ou num arquivo versionado. O avaliador **lê o seu código, não o executa**; é esse resultado que mostra que a carga funciona, e a mesma execução repetida deve mostrar os mesmos números.
- `schema.sql`, `.env.example` sem valores e os testes.

Mantenha o repositório enxuto: poucos arquivos, nomes claros, sem pastas geradas (`.venv`, `node_modules`) e **sem o CSV completo**. Para os testes, use um arquivo pequeno, escrito por você, com algumas linhas sujas. O avaliador lê um volume limitado de código, e o que está bem organizado e pequeno é lido por inteiro. Quando terminar, envie a URL do repositório na plataforma.

## Como será avaliado

Cada critério recebe uma nota de 0 a 5 a partir do que está visível no código e no README. O que cada nota significa nesta trilha está na rubrica:

- **Arquitetura:** modelagem do destino, separação entre extração, transformação e carga, e idempotência.
- **Segurança:** credenciais e dados pessoais (variáveis de ambiente, nada sensível em logs, mascaramento, consultas parametrizadas).
- **Qualidade de código:** legibilidade, funções puras para as regras, tratamento de erros, configuração fora do código.
- **Testes:** testes das regras de limpeza e das checagens de qualidade, e da idempotência.
- **README:** como rodar, decisões justificadas e o relatório de uma execução.

Depois, a entrevista parte do **seu** código. Espere perguntas sobre **modelagem** (por que essas tabelas e esse grão), **idempotência** (o que acontece se a carga falhar no meio e for repetida) e **qualidade de dados** (como você decidiu o que rejeitar e como saberia que algo saiu errado).
