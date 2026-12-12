# Rubrica: AI Engineer

Cada critério vale de 0 a 5 (números inteiros). Abaixo está o que significam **0**, **3** e **5** nesta trilha, com sinais que dá para observar no código e no README. Notas 1 e 2 ficam entre 0 e 3, e a nota 4 fica entre 3 e 5. Avalie o que está **visível no repositório**: o código do candidato é lido, nunca executado, então algo que o README afirma mas o código não mostra não conta.

## architecture

- **0:** tudo num arquivo só, ou um script que mistura leitura dos documentos, chamada ao modelo e impressão; não há separação entre ingestão, recuperação e geração; chamadas ao provedor espalhadas pelo código; o desafio (RAG ou agente) não foi entregue de fato.
- **3:** ingestão, recuperação e geração em módulos distintos, e a avaliação num comando próprio; chunking com sobreposição e origem guardada; limiar de similaridade presente; o provedor é chamado a partir de poucos pontos, mas ainda ligado ao código de negócio (sem interface própria, ou com uma interface que vaza detalhes do SDK).
- **5:** além do nível 3, o provedor de LLM e de embeddings fica atrás de interfaces pequenas e substituíveis (dá para testar com um modelo falso); a indexação é separada da consulta (embeddings calculados uma vez); a decisão de "não encontrei" acontece em código, antes do modelo, quando a recuperação vem fraca; parâmetros (tamanho do chunk, k, limiar, modelo, preços) em configuração; no caminho de agente, laço com teto de passos e ferramentas num registro explícito.

## security

Aqui, segurança significa **prompt injection e vazamento de dados**.

- **0:** a pergunta e os trechos dos documentos são concatenados ao prompt sem nenhuma separação; a saída do modelo é usada sem validação; há chave de API no código ou no histórico do repositório; prompts, chaves ou documentos completos aparecem em logs; nenhuma preocupação com as instruções maliciosas das amostras.
- **3:** a chave vem de variável de ambiente, com `.env.example` e `.env` fora do repositório; pergunta e trechos entram em delimitadores, com aviso no prompt de sistema de que são dados; a saída passa por schema; mas a defesa depende quase só do prompt (por exemplo, não neutraliza o delimitador de fechamento no texto externo, ou não há um teste de injection), ou há descuidos pontuais em logs.
- **5:** além do nível 3, a defesa vem em camadas e é testada: delimitadores com o fechamento neutralizado no texto externo (escape de `<`, ou remoção repetida até estabilizar; um replace de passada única é burlável), validação estrita da saída e **ao menos uma trava em código** que não depende do modelo obedecer (por exemplo, bloqueio de URLs que não existem nos documentos, resposta limitada a fontes recuperadas, ferramentas só de leitura com argumentos validados e escopo vindo do sistema); a resposta não expõe o prompt de sistema nem dados de outras coleções ou usuários; nenhum segredo nem conteúdo sensível em logs; as perguntas de `injection` da avaliação passam e há teste automatizado cobrindo o ataque.

## codeQuality

- **0:** código difícil de ler (nomes sem sentido, funções enormes, muita repetição), sem tipos ou schemas, sem tratamento de erro (a primeira falha de rede derruba tudo), valores mágicos e preços fixos no código.
- **3:** código legível e dividido em funções com responsabilidade clara; tipos ou schemas nas bordas (entrada, saída do modelo); erros tratados nos pontos principais; configuração em variáveis de ambiente ou arquivo próprio, com algumas exceções.
- **5:** além do nível 3, o tratamento de erros é deliberado (falha do provedor, resposta inválida, timeout e retry limitado, sem laço infinito); tipagem estrita ou schemas em todas as fronteiras; custo e tokens medidos a partir do `usage` real e não estimados no escuro; sem código morto ou duplicado; comentários que explicam o **porquê** das decisões, não o óbvio.

## tests

Considere os testes unitários **e** a avaliação das respostas.

- **0:** não há testes nem comando de avaliação; ou há um script que apenas imprime respostas, sem nenhuma verificação nem métrica.
- **3:** há testes unitários das partes puras (chunking e cosseno, por exemplo) e um comando de avaliação que roda as perguntas de `amostras/` e reporta ao menos acerto de resposta e recusa nas perguntas sem resposta; os testes rodam sem chave de API (usando um modelo falso) ou estão claramente documentados; falta cobrir a defesa contra injection ou a validação do schema com retry.
- **5:** além do nível 3, a avaliação separa as métricas (recuperação, resposta, fidelidade à fonte, recusa correta, resistência a injection), reporta contagens, retorna código de saída diferente de zero quando um caso de segurança falha e tem o resultado de uma rodada registrado no repositório; os testes cobrem o chunking com sobreposição, o top-k com limiar, o schema com retry limitado e a defesa contra injection; a avaliação em si é testada com um modelo falso; os testes são determinísticos (não dependem do humor do modelo).

## readme

- **0:** ausente, ou só o título do projeto; não explica como rodar nem como configurar a chave.
- **3:** explica como instalar, configurar a variável de ambiente e rodar o projeto, os testes e a avaliação; lista as principais decisões (tamanho do chunk, k, limiar), mas sem mostrar por que foram escolhidas; menciona o custo de forma vaga ou sem a conta.
- **5:** além do nível 3, justifica as decisões **com números da avaliação** (por exemplo, comparação de tamanhos de chunk); mostra o resultado de uma rodada de avaliação; explica o custo aproximado de uma rodada, com a conta (tokens × preço de entrada e de saída, com os preços identificados como configuráveis); descreve as defesas de segurança adotadas e os limites conhecidos do sistema (o que ainda pode falhar).

## Foco da entrevista

A entrevista parte do **código do candidato** e deve explorar três temas. Use os pontos de decisão que a revisão do código encontrou e adapte as perguntas ao que a pessoa de fato escreveu.

### Chunking

- Por que esse tamanho de chunk e essa sobreposição? O que mudaria se o chunk fosse o dobro ou a metade, na recuperação e no custo?
- Onde o seu corte pode separar uma regra da sua exceção? Como você descobriria isso?
- Como você garantiu que o chunk preserva a origem, e como a citação da fonte depende disso?
- Se o documento fosse uma tabela, um código ou um texto com muitos números, o que você mudaria?

### Alucinação

- Como o seu sistema decide que "não sabe"? O que acontece quando a recuperação traz só trechos fracos?
- O que as suas métricas de avaliação medem e o que elas **não** conseguem medir? Dê um exemplo de resposta errada que passaria na sua avaliação.
- Como o seu sistema se comporta diante do documento com a instrução maliciosa? Mostre onde, no código, ela deixa de funcionar e o que acontece se o modelo a obedecer mesmo assim.
- Quando uma resposta está errada, como você descobre se o defeito é da recuperação ou da geração?

### Custo por token

- De onde vem o custo de uma pergunta no seu sistema? Faça a conta: o que entra na entrada e o que entra na saída?
- O que você reduziria primeiro para gastar menos e qual a consequência para a qualidade? E se o volume fosse mil vezes maior?
- O que é calculado uma vez e o que é calculado a cada pergunta? Os embeddings dos documentos são recalculados?
- Como você limitou o custo no pior caso (retries, agente em laço, resposta longa)?
