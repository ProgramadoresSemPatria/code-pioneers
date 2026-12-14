## Sobre o vídeo

Episódio do Dicionário do Programador (Código Fonte TV), de 2019, sobre REST: o estilo de arquitetura que usa o protocolo HTTP para construir APIs. A descrição traz uma correção do próprio canal: REST é a arquitetura, e RESTful é o projeto que segue esse estilo.

## Relação com a aula

O vídeo apoia a parte conceitual da aula: recursos identificados por URL e manipulados pelos métodos HTTP. A aula vai além e ensina a escolher o método, o código de status e o formato de erro certos para cada situação, numa API pequena.

## Pontos de atenção

- Na aula, o caminho da URL é um substantivo (`/tarefas/5`), e o verbo fica no método HTTP. Evite rotas como `/criarTarefa`.
- `401` é "não autenticado" e `403` é "autenticado, mas sem permissão". Não responda `200` com o erro no corpo.
- A confirmar na revisão: se o vídeo trata de códigos de status. Se você quiser rever o protocolo, o episódio "HTTP" da mesma série complementa este.
