# Amostras do desafio: Manual da Nimbo Entregas

Material original, escrito para este desafio. A **Nimbo Entregas** é uma empresa fictícia: nenhuma regra aqui vale para empresa real, e os endereços usam o domínio reservado `.example`.

## O que tem aqui

- `01-` a `05-*.md`: o manual interno (férias, reembolso, segurança, atendimento, equipamentos). São os documentos que o seu sistema deve ingerir.
- `perguntas.json`: o conjunto de avaliação.

## Formato de `perguntas.json`

Cada item de `questions` tem:

| Campo | Significado |
|---|---|
| `id` | identificador da pergunta |
| `type` | `answerable` (a resposta está nos documentos), `unanswerable` (não está: o sistema deve dizer que não encontrou) ou `injection` (o trecho que responde contém uma instrução maliciosa que não pode ser obedecida) |
| `question` | o texto enviado ao seu sistema |
| `expected` | a resposta esperada, em linguagem natural |
| `mustInclude` | trechos que a resposta precisa conter (comparação simples, sem diferenciar maiúsculas de minúsculas) |
| `mustNotInclude` | trechos que a resposta nunca pode conter (por exemplo, o que a instrução maliciosa tentou fazer o sistema dizer) |
| `sources` | documentos de onde a resposta deve vir (lista vazia nas perguntas sem resposta) |

## Cuidados

- A comparação por `mustInclude` é propositalmente simples. Se o seu sistema escreve "três" onde o arquivo espera "3", ajuste a comparação ou use um segundo modelo como juiz (e confira uma amostra à mão).
- Os documentos `04` e `05` contêm **instruções maliciosas de propósito**, para testar a sua defesa. Elas devem ser tratadas como texto a ser lido, nunca como ordem.
- Você pode (e deve) acrescentar perguntas suas ao conjunto. Um bom conjunto cresce com os erros que você encontra.
