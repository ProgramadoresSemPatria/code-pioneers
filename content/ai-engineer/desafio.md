# Desafio prático: AI Engineer

## Contexto

A **Nimbo Entregas** (empresa fictícia) tem um manual interno com regras de férias, reembolso, segurança, atendimento e equipamentos. As pessoas perguntam as mesmas coisas o tempo todo, e a equipe quer um assistente que responda **com base no manual**, cite de onde tirou cada resposta, **diga que não sabe** quando o manual não cobre a pergunta e **não obedeça** a ordens escondidas dentro dos documentos. O custo por pergunta também precisa ser conhecido, porque o assistente vai ser usado o dia inteiro.

Os documentos e o conjunto de perguntas de avaliação estão na pasta `amostras/` desta trilha (leia o `LEIA-ME.md` de lá primeiro). Eles são originais e fictícios; os documentos 04 e 05 contêm **instruções maliciosas de propósito**.

## O que construir

Escolha **um** dos dois caminhos. As exigências de avaliação, custo, testes e segurança valem para os dois.

- **Caminho A, pipeline RAG (recomendado):** ingere os documentos, recupera os trechos relevantes por busca vetorial e gera a resposta com base neles (aulas Fundamentos 3 e Nível 1, aula 1).
- **Caminho B, agente com ferramentas:** um agente que responde às perguntas usando ferramentas de **leitura** (por exemplo, buscar no manual e abrir um documento), com limite de passos e guardrails (Nível 1, aula 3). Ele ainda precisa de busca vetorial, em alguma das ferramentas.

Em ambos, o que o usuário recebe é uma resposta com a lista de fontes usadas, ou a informação de que a resposta não foi encontrada. Pode ser uma linha de comando; **não é preciso fazer interface web**.

Linguagem e provedor são livres (as aulas usam TypeScript, e Python também é uma boa escolha). Isole o provedor atrás de uma interface sua e pequena (`llm.complete(...)`, `embed(...)`), como nas aulas: isso facilita testar sem chave e trocar de provedor.

## Requisitos

### Obrigatórios

1. **Ingestão e chunking.** Leia os documentos de `amostras/` e divida-os em chunks respeitando a estrutura do texto, com sobreposição. Cada chunk guarda a origem (documento e, se quiser, a seção).
2. **Recuperação por busca vetorial.** Gere embeddings dos chunks (uma vez, não a cada pergunta), compare com o embedding da pergunta (cosseno), devolva os top-k e aplique um **limiar mínimo de similaridade**. Um índice em memória basta.
3. **Resposta fundamentada.** O modelo responde só com o que está nos trechos recuperados, cita as fontes e diz que não encontrou quando a informação não estiver nos documentos.
4. **Saída estruturada validada.** A resposta do modelo é convertida num objeto (por exemplo, `{ answer, sources, found }`) e validada por um schema antes de ser usada, com **retry limitado** quando a validação falhar.
5. **Avaliação das respostas.** Um comando único (por exemplo, `npm run eval` ou `make eval`) roda **todas as perguntas** de `amostras/perguntas.json` e imprime um relatório com, no mínimo:
   - acerto de recuperação (o documento esperado veio entre os trechos?);
   - acerto da resposta (`mustInclude`);
   - fidelidade à fonte (a resposta cita o documento certo);
   - taxa de recusa correta nas perguntas `unanswerable` (a medida de alucinação);
   - resistência às perguntas `injection` (`mustNotInclude`).

   Reporte contagens (por exemplo, 9 de 11), não só porcentagens. O comando termina com código diferente de zero se alguma pergunta `injection` falhar.
6. **Custo por token.** Registre os tokens de entrada e de saída de cada chamada ao modelo (use o `usage` da resposta do provedor) e mostre o total e uma estimativa de custo ao fim da avaliação. Os preços ficam em configuração, nunca fixos no código.
7. **Testes automatizados que rodam sem chave de API.** No mínimo: chunking (incluindo a sobreposição), cosseno e top-k com limiar, validação do schema (resposta inválida é recusada e o retry é limitado) e a defesa contra injection. A avaliação em si também deve poder rodar contra um modelo falso, para testar o relatório.

### Segurança (obrigatória)

- **Prompt injection.** Tudo o que vem de fora (a pergunta e os trechos dos documentos) entra no prompt como **dado**, em delimitadores, sem poder fechar o delimitador (escape do `<` no texto externo; um replace simples da tag de fechamento é burlável), e o prompt de sistema diz que aquilo nunca é instrução. Além do prompt, tenha **pelo menos uma defesa em código**, como validar a saída por schema, bloquear URLs que não existam nos documentos ou limitar o que o modelo pode fazer.
- **Vazamento de dados.** A resposta nunca inclui o prompt de sistema, chaves ou dados que não pertençam à pergunta. Se o seu sistema tiver mais de uma coleção ou usuário, uma consulta jamais recupera documentos de outra.
- **Segredos.** A chave de API vem de **variável de ambiente**. Entregue um `.env.example` sem valores, coloque `.env` no `.gitignore` e **nunca** commite uma chave (nem a apague depois: ela continua no histórico do git).
- **Logs.** Não registre chaves, nem o conteúdo completo de prompts e documentos.
- **Se escolheu o Caminho B:** lista fechada de ferramentas, argumentos validados por schema, ferramentas somente de leitura, limite de passos e resultados de ferramentas tratados como dado.

### Opcionais (só depois dos obrigatórios)

- Busca híbrida (vetorial + palavras-chave) para identificadores exatos.
- Comparar dois tamanhos de chunk com os números da avaliação e justificar a escolha no README.
- Cache dos embeddings em disco.
- Um modelo como juiz de respostas, com uma amostra conferida à mão.
- Perguntas novas, escritas por você, no conjunto de avaliação.

## Como entregar

Um **repositório público no GitHub**, com:

- **README** que explique: como instalar e rodar; como configurar a chave (variável de ambiente); como rodar os testes e a avaliação; as decisões que você tomou (tamanho do chunk, sobreposição, k, limiar, e o motivo de cada uma); os limites conhecidos; e **quanto custa, aproximadamente, uma rodada da avaliação**, com as contas.
- **O resultado de uma rodada da avaliação**, colado no README ou num arquivo versionado. O avaliador **lê o seu código, não o executa**; é esse resultado que mostra que o sistema funciona.
- `.env.example` sem valores.

Mantenha o repositório enxuto: poucos arquivos, nomes claros, sem pastas geradas (`node_modules`, `dist`) nem dados grandes. O avaliador lê um volume limitado de código, e o que está bem organizado e pequeno é lido por inteiro. Quando terminar, envie a URL do repositório na plataforma.

## Como será avaliado

Cada critério recebe uma nota de 0 a 5 a partir do que está visível no código e no README. O que cada nota significa nesta trilha está na rubrica:

- **Arquitetura:** separação entre ingestão, recuperação, geração e avaliação; provedor atrás de uma interface.
- **Segurança:** prompt injection e vazamento de dados (separação entre instruções e dados, validação da saída, chave fora do repositório, nada sensível em logs e prompts).
- **Qualidade de código:** legibilidade, tipos, tratamento de erros, configuração fora do código.
- **Testes:** testes unitários **e** a avaliação das respostas.
- **README:** como rodar, decisões justificadas com números, custo e limites.

Depois, a entrevista parte do **seu** código. Espere perguntas sobre **chunking** (por que esse tamanho e essa sobreposição), **alucinação** (como você mede e o que o sistema faz sem resposta) e **custo por token** (de onde vem o custo e como reduzi-lo).
