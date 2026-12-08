# Desafio prático: Data Engineer

## Contexto

A área de negócio recebe um CSV sujo toda semana e precisa dele limpo e consultável no banco.

## O que construir

Um ETL que limpa o CSV sujo (em `amostras/`) e carrega no Postgres.

## Requisitos

- Leitura e limpeza do CSV (tipos, nulos, duplicados).
- Modelo de tabelas no Postgres com chaves e índices.
- Carga idempotente: rodar duas vezes não duplica dados.
- Relatório de linhas rejeitadas e o motivo.
- Testes das regras de limpeza.

## Como entregar

Repositório público no GitHub com README (como rodar, decisões e limites). Envie a URL do repositório na plataforma.

## Como será avaliado

Arquitetura, segurança (PII e credenciais), qualidade de código, testes e README (nota de 0 a 5 em cada). A entrevista foca em modelagem, idempotência e qualidade de dados.
