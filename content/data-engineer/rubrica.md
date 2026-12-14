# Rubrica: Data Engineer

Cada critério vale de 0 a 5 (números inteiros). Abaixo está o que significam **0**, **3** e **5** nesta trilha, com sinais que dá para observar no código e no README. Notas 1 e 2 ficam entre 0 e 3, e a nota 4 fica entre 3 e 5. Avalie o que está **visível no repositório**: o código do candidato é lido, nunca executado, então algo que o README afirma mas o código não mostra não conta. O desafio é um ETL que limpa um CSV sujo e o carrega no Postgres de forma idempotente.

## architecture

- **0:** tudo num script só que lê, limpa e grava, misturados; `INSERT` puro, de modo que rodar duas vezes duplica (ou falha); uma única tabela plana, sem chaves; as linhas inválidas são descartadas sem registro; datas e caminhos fixos no meio do código.
- **3:** modelo normalizado em tabelas separadas (clientes, produtos, pedidos, itens) com chaves primárias e estrangeiras; extração, transformação e carga em funções distintas; staging e `INSERT ... ON CONFLICT` numa transação; as linhas rejeitadas vão para uma tabela ou arquivo com o motivo; faltam peças da idempotência (por exemplo, a tabela de rejeitados duplica a cada execução, ou a mesma chave duas vezes no arquivo derruba o upsert) ou o grão não está explícito.
- **5:** além do nível 3, o grão de `itens_pedido` está declarado e as constraints (`NOT NULL`, `UNIQUE`, `CHECK`, `FOREIGN KEY`) estão no banco e não só no código; a transformação é pura e independente do banco, e a carga (staging descartável, promoção por upsert que ignora o que não mudou) roda numa única transação; a idempotência cobre **também** os rejeitados e a chave repetida dentro do arquivo; a data de extração entra como parâmetro; o relatório fecha (lidas = carregadas + rejeitadas); os índices fazem sentido para as consultas esperadas.

## security

Aqui, segurança significa **PII e credenciais**.

- **0:** senha ou URL do banco escrita no código ou commitada (inclusive um `.env` no repositório); SQL montado por concatenação ou f-string com valores; nome, e-mail, telefone ou documento impressos em logs, no relatório ou gravados em claro na tabela de rejeitados; nenhuma preocupação com dados pessoais.
- **3:** credenciais vêm de variável de ambiente, com `.env.example` sem valores e `.env` no `.gitignore`; todas as consultas são parametrizadas; os logs não despejam registros inteiros, mas há descuidos pontuais (por exemplo, a linha crua inteira vai para os rejeitados, ou a mensagem da exceção do banco é impressa).
- **5:** além do nível 3, nenhum dado pessoal aparece em logs, no relatório nem nos rejeitados (só chaves, número de linha, motivo e contagens), e o que precisa ser exibido sai mascarado; apenas o **tipo** do erro é registrado; há minimização, isto é, o candidato guarda só o que a carga precisa e justifica o tratamento do documento e do telefone (só dígitos, mascarado, ou hash, conforme a necessidade); há um teste ou uma checagem demonstrando que o relatório e os rejeitados não carregam dado pessoal; o README fala do usuário do banco com permissão mínima ou de outro limite de acesso.

## codeQuality

- **0:** código difícil de ler (nomes sem sentido, funções enormes, regras repetidas em vários lugares); leitura do CSV com `split(";")` que quebra nos campos com aspas e quebras de linha; erros engolidos (`except: pass`); dinheiro em `float`; valores mágicos espalhados.
- **3:** código legível e dividido em funções com responsabilidade clara; usa um leitor de CSV de verdade; as regras de limpeza ficam em funções; erros tratados nos pontos principais; configuração em constantes ou argumentos; os motivos de rejeição são textos livres, sem padrão.
- **5:** além do nível 3, as regras de limpeza e de validação são **funções puras e determinísticas** (sem relógio, sem banco); os motivos de rejeição formam um conjunto fechado (constantes ou enum) e o relatório conta por motivo; valores monetários em `Decimal` ou `numeric`; tipagem ou schemas nas fronteiras; falhas de conexão ou de arquivo geram mensagem clara e código de saída diferente de zero, sem laço infinito nem erro engolido; sem código morto ou duplicado; comentários que explicam o **porquê** das decisões (como a escolha dia/mês), não o óbvio.

## tests

Considere os testes das regras de limpeza, das checagens de qualidade e da idempotência.

- **0:** não há testes; ou há um script que apenas imprime resultados, sem nenhuma verificação.
- **3:** há testes unitários das funções de limpeza (datas, preços, normalização de texto) e de algumas rejeições, e eles rodam sem depender de dados reais; faltam casos de borda importantes (data impossível, milhar com vírgula, e-mail inválido) ou o teste de idempotência.
- **5:** além do nível 3, os testes cobrem casos de borda reais (`1.299,90`, `R$ 39,90`, `31/02/2026`, data futura em relação à data de extração passada por parâmetro, chave repetida, nulos disfarçados, colunas a mais e a menos, campo com quebra de linha); há um teste de **idempotência** que carrega duas vezes e compara as contagens (inclusive dos rejeitados) usando um banco descartável ou uma transação revertida; há um teste de que o relatório fecha (lidas = carregadas + rejeitadas); as fixtures são pequenas, escritas à mão e determinísticas; se houver checagens de qualidade em SQL, elas também são testadas.

## readme

- **0:** ausente, ou só o título do projeto; não explica como subir o banco nem como rodar o pipeline.
- **3:** explica como subir o Postgres, aplicar o schema, configurar a variável de ambiente, rodar o pipeline e os testes; descreve o modelo e as regras de limpeza e rejeição; mostra o relatório de uma execução; as decisões são listadas, mas sem justificativa.
- **5:** além do nível 3, justifica o modelo e o grão; documenta **as decisões tomadas onde o enunciado deixava espaço** (qual versão vence numa chave repetida, o formato de data ambíguo, o tratamento de dados pessoais); mostra o relatório de **duas execuções seguidas** com os mesmos números (a idempotência demonstrada); explica o que fazer se a carga falhar no meio e como reprocessar; descreve os limites conhecidos (por exemplo, a regra de e-mail é simples, ou exclusões na origem não são detectadas).

## Foco da entrevista

A entrevista parte do **código do candidato** e deve explorar três temas. Use os pontos de decisão que a revisão do código encontrou e adapte as perguntas ao que a pessoa de fato escreveu.

### Modelagem

- Por que essas tabelas e não uma só? Qual é o grão de `itens_pedido` e como você sabe que cada linha respeita esse grão?
- Qual é a chave de cada tabela? Por que natural ou substituta? O que quebra se a mesma chave aparecer duas vezes?
- Quais constraints você colocou no banco e quais deixou só no código? O que o banco impede que o seu código não impediria?
- Se a diretoria pedisse "faturamento por categoria e mês", como você responderia com o seu modelo? E o que mudaria com um esquema estrela?

### Idempotência

- O que acontece se a carga cair no meio e alguém rodar de novo? Mostre no código o que garante que o resultado é o mesmo.
- Onde você usa `ON CONFLICT`, e o que o banco precisa ter para ele funcionar? Por que o `WHERE` do `DO UPDATE` (se houver) é útil?
- A tabela de rejeitados também é idempotente? E a mesma chave aparecendo duas vezes no mesmo arquivo?
- Qual parte do seu código poderia produzir resultados diferentes em dias diferentes (relógio, ordem, sorteio)? Como você a tornou determinística?

### Qualidade de dados

- Como você decidiu o que corrigir e o que rejeitar? Dê um exemplo em que sua decisão poderia ser contestada e como você a documentou.
- Como você saberia que a carga de hoje saiu errada, mesmo sem erro? Que métricas ou checagens você olharia?
- Um arquivo chega vazio, ou com uma coluna renomeada. O que o seu pipeline faz, e o que deveria fazer?
- Onde, no seu código, um dado pessoal poderia vazar (logs, rejeitados, mensagens de erro)? Mostre como você evitou isso.
