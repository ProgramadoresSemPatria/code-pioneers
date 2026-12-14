## Sobre o vídeo

Vídeo do canal de desenvolvedores da DataStax, apresentado por Samuel Matioli, sobre o que são embeddings, como gerá-los e como buscar por similaridade. Pela descrição do vídeo, os trechos principais são:

- 00:15: o que são embeddings;
- 00:55: busca vetorial (vector search);
- 02:45 a 06:10: gerando um embedding passo a passo com um modelo do Hugging Face (pooling e normalização);
- 06:35: o modo fácil, com a biblioteca Sentence Transformers;
- 07:34 a 10:25: guardando os vetores no Cassandra e buscando conteúdos parecidos.

## Relação com a aula

O vídeo apoia a parte conceitual da aula (texto vira vetor, e textos parecidos ficam perto) e mostra a geração do embedding na prática. A aula calcula a similaridade de cosseno à mão e monta uma busca top-k sem banco especializado.

## Pontos de atenção

- O vídeo é de uma empresa que vende banco de dados (DataStax/Cassandra). A aula recomenda começar sem banco vetorial: um array em memória basta para um acervo pequeno.
- Use sempre o mesmo modelo de embeddings para os documentos e para as perguntas.
- A confirmar na revisão: se o vídeo fala de limiar de similaridade (a aula alerta para não aceitar sempre o top-k).
