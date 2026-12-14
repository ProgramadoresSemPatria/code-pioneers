## Sobre o vídeo

Trecho ("corte") de uma aula do canal DataWay sobre como obter saídas estruturadas de um LLM (JSON, YAML, XML), usando Python, a API da OpenAI e a biblioteca Guardrails AI. Pela descrição do vídeo, os trechos principais são:

- 00:24: criando a estrutura;
- 05:39: criando as classes que descrevem a saída;
- 17:32: validando a saída.

## Relação com a aula

O vídeo mostra na prática a segunda metade da aula: descrever a saída esperada com um schema e validar a resposta do modelo antes de usá-la. A aula usa outras ferramentas, mas a ideia é a mesma: a resposta só vira objeto tipado depois de passar pela validação.

## Pontos de atenção

- Uma biblioteca específica não é obrigatória. O que importa é o padrão da aula: schema, validação e retry com limite.
- Schema válido não significa resposta correta, como a aula explica. A validação garante o formato, não a verdade do conteúdo.
- A aula também separa instruções de dados no prompt. A confirmar na revisão: se o vídeo trata disso.
- Nomes de modelos e versões de bibliotecas são de 2024 e podem ter mudado.
