## Sobre o vídeo

Introdução à modelagem dimensional para data warehouse, do grupo Inovação com dados em nuvem, apresentada por Lourenço Taborda. Pela descrição, o vídeo cobre:

- o modelo estrela (star schema) e o contraponto com o modelo floco de neve (snowflake);
- a definição do processo de negócio;
- a declaração do grão;
- a identificação das dimensões e dos fatos;
- exemplos práticos.

## Relação com a aula

O vídeo apoia a segunda metade da aula: sair do modelo normalizado para o esquema estrela, declarando o grão antes de escolher as colunas. A aula também mostra o modelo normalizado com constraints e a carga da estrela a partir dele, em PostgreSQL.

## Pontos de atenção

- A aula insiste em declarar o grão em uma frase antes de desenhar qualquer coluna. Toda coluna numérica da fato precisa fazer sentido para cada linha.
- As dimensões usam chave substituta; a chave natural fica guardada na dimensão, com `UNIQUE`.
- A confirmar na revisão: se o vídeo fala de chave substituta e de dimensão de data.
