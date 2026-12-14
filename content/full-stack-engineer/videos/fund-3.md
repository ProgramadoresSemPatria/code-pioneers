## Sobre o vídeo

Aula 2 do Curso de SQL com MySQL, de Otávio Miranda, sobre relacionamentos entre entidades: um para um, um para muitos e muitos para muitos. Pela descrição, o vídeo também trata de diagrama entidade-relacionamento, notação "pé de galinha" (crow's foot), cardinalidade e obrigatoriedade das relações.

## Relação com a aula

O vídeo apoia a parte de modelagem da aula: como representar um para muitos (chave estrangeira no lado "muitos") e muitos para muitos (tabela intermediária). A aula também escreve consultas com `JOIN` e usa transações.

## Pontos de atenção

- O vídeo usa MySQL. Os conceitos de modelagem são os mesmos em qualquer banco relacional, mas detalhes de sintaxe podem mudar.
- Não guarde uma lista dentro de uma coluna (`"urgente,leitura"`): crie a tabela intermediária, como a aula explica.
- Transações e a escolha entre `INNER JOIN` e `LEFT JOIN` vêm do texto da aula. A confirmar na revisão: se o vídeo chega a tratar deles.
